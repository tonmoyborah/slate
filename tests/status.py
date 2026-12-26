"""Builds a fake home folder with one thread per situation and checks what Slate makes of each."""
import datetime, json, os, sqlite3, subprocess, sys, tempfile, time

home = tempfile.mkdtemp(prefix="slate-test-")
RECORDS = home + "/Library/Application Support/Claude/claude-code-sessions/a/b"
PROJECTS, LIVE, LOGS = home + "/.claude/projects/x", home + "/.claude/sessions", home + "/Library/Logs/Claude"
for d in (RECORDS, PROJECTS, LIVE, LOGS): os.makedirs(d)

# Slate only believes a Codex turn is running if a process called codex was there when it began.
codex_bin = home + "/codex"; subprocess.run(["cc", "-x", "c", "-", "-o", codex_bin], input="#include <unistd.h>\nint main(){sleep(60);}", text=True, check=True)
running = subprocess.Popen([codex_bin]); time.sleep(.3)

now, alive, dead = time.time(), os.getpid(), 999999
ms = lambda ago: int((now - ago) * 1000)
iso = lambda ago: datetime.datetime.fromtimestamp(now - ago, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
uid = lambda i: "%08d-0000-0000-0000-000000000000" % i
log, want = [], {}

def human(text, ago, entry="claude-desktop", **more):
    return dict(dict(type="user", message={"role": "user", "content": text}, timestamp=iso(ago), origin={"kind": "human"},
                     promptSource="sdk", entrypoint=entry, cwd="/x/it's here"), **more)
def claude(ago): return dict(type="assistant", message={"content": [{"type": "text", "text": 'says "type":"user"'}]}, timestamp=iso(ago))
def write(i, rows):
    with open(f"{PROJECTS}/{uid(i)}.jsonl", "w") as f:
        for r in rows: f.write(json.dumps(r, separators=(",", ":")) + "\n")
def process(i, status, pid, host=None):
    d = dict(pid=pid, sessionId=uid(i), status=status, startedAt=ms(8000), promptedAt=ms(600), statusUpdatedAt=ms(600), kind="interactive", cwd="/x/repo")
    if host: d["hostSessionId"] = host
    json.dump(d, open(f"{LIVE}/{i}.json", "w"))
def thread(i, title, rows, expect, live=None, **record):
    lid = "local_" + uid(i)
    base = dict(sessionId=lid, cliSessionId=uid(i), title=title, isArchived=False, createdAt=ms(9000), cwd="/x/repo",
                lastActivityAt=ms(500), lastTurnEdgeAt=ms(700), lastFocusedAt=ms(650))
    json.dump(dict(base, **record), open(f"{RECORDS}/{lid}.json", "w"))
    write(i, rows); want[title] = expect
    if live: process(i, *live, host=lid)
    return lid
def stamp(ago): return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(now - ago))
def asks(n, lid, tool, ago): log.append(f"{stamp(ago)} [info] Emitted tool permission request {uid(n)} for {tool} in session {lid}")
def answered(n, ago): log.append(f"{stamp(ago)} [info] Received permission response for {uid(n)}: once (tool: Bash)")

two = [human("a", 5000), human("b", 600)]; ended = dict(lastTurnEdgeAt=ms(500)); seen = dict(ended, lastFocusedAt=ms(100))
l = thread(1, "approval pending", two, ("needs", "a", "b"), ("busy", alive)); asks(101, l, "Bash", 300)
l = thread(2, "approval answered", two + [claude(200)], ("working", "a", "b"), ("busy", alive)); asks(102, l, "Bash", 300); answered(102, 250)
l = thread(3, "asked, then the app quit", two, ("idle", "a", "b")); asks(103, l, "AskUserQuestion", 300)
thread(4, "agent process died", [human("a", 5000)], ("idle", "a", "a"), ("busy", dead))
queued = dict(type="attachment", attachment=dict(type="queued_command", prompt="sent mid-turn", origin={"kind": "human"}, timestamp=iso(400)), timestamp=iso(400))
thread(5, "message sent mid-turn", [human("a", 5000), queued], ("working", "a", "sent mid-turn"), ("busy", alive))
thread(6, "finished while you were elsewhere", [human("<system-reminder>noise</system-reminder>real first", 5000), human("[Request interrupted by user]", 4000),
       human("from another agent", 900, origin={"kind": "peer"}), human("hidden", 850, isMeta=True)], ("done", "real first", "real first"), **dict(ended, lastFocusedAt=ms(4900)))
thread(7, "finished and seen", [human("a", 5000)], ("idle", "a", "a"), **seen)
thread(8, "Claude asked back", [human("a", 5000)], ("needs", "a", "a"), postTurnSummary=dict(status_category="blocked", needs_action="Pick one"), **seen)
thread(9, "hit a limit", [human("/plan ship it", 5000)], ("failed", "/plan ship it", "/plan ship it"), error="5-hour limit", errorAt=ms(500), **seen)
l = thread(10, "question pending", [human("a", 5000), human('<pasted_content id="1">LONG PASTE</pasted_content>\nmy own words', 600)], ("needs", "a", "my own words"), ("busy", alive)); asks(110, l, "AskUserQuestion", 60)
thread(11, "archived", [human("a", 5000, entry="cli")], None, isArchived=True)
for i in (12, 13): thread(i, "daily job", [human('<scheduled-task name="x" file="y">do the job</scheduled-task>', 5000 - i, origin={"kind": "task-notification"})], ("idle", "do the job", None), scheduledTaskId="daily", **seen)

# No desktop record: started in Terminal, or by a script
write(20, [human("typed in terminal", 5000, entry="cli"), dict(type="ai-title", aiTitle="terminal thread")]); want["terminal thread"] = ("idle", "typed in terminal", "typed in terminal")
write(23, [human("odd folder", 5000, entry="cli", cwd="/x/a\x1b[201~\nb"), dict(type="ai-title", aiTitle="odd folder name")]); want["odd folder name"] = ("idle", "odd folder", "odd folder")
write(21, [human("from a script", 5000, entry="sdk-cli"), dict(type="ai-title", aiTitle="script run")]); want["script run"] = None
write(22, [human("live in terminal", 5000, entry="cli"), dict(type="ai-title", aiTitle="live terminal thread")]); process(22, "busy", alive); want["live terminal thread"] = ("working", "live in terminal", "live in terminal")

# Codex: an index of threads, a file for each recent one, and a database for older ones whose files are compressed
CODEX = home + "/.codex"; os.makedirs(CODEX + "/sessions")
db = lambda name: sqlite3.connect(f"{CODEX}/{name}")
index, history, state = db("state_5.sqlite"), db("thread_history_1.sqlite"), db(".codex-global-state.sqlite")
index.execute("PRAGMA journal_mode=WAL")
index.execute("CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT, created_at INTEGER, updated_at INTEGER, source TEXT, cwd TEXT, title TEXT, name TEXT, model TEXT, archived INTEGER, first_user_message TEXT)")
history.execute("CREATE TABLE thread_turns (thread_id, turn_id, rollout_ordinal, status, error_json, started_at INTEGER, completed_at INTEGER, final_agent_item_id)")
history.execute("CREATE TABLE thread_items (thread_id, turn_id, item_id, rollout_ordinal, created_at_ms INTEGER, item_type, item_json)")
state.execute("CREATE TABLE settings (scope TEXT, key TEXT, value TEXT)")
def event(kind, ago, **more): return dict(timestamp=iso(ago), type="event_msg", payload=dict(type=kind, **more))
def says(text, ago): return event("item_completed", ago, item=dict(type="UserMessage", content=[dict(type="text", text=text)]))
def call(kind, ago, **more): return dict(timestamp=iso(ago), type="response_item", payload=dict(type=kind, call_id="c1", **more))
def codex(i, title, rows, expect, source="vscode", archived=0, first="a"):
    path = f"{CODEX}/sessions/rollout-{uid(i)}.jsonl"
    if rows:
        with open(path, "w") as f: f.writelines(json.dumps(r, separators=(",", ":")) + "\n" for r in rows)
    index.execute("INSERT INTO threads VALUES (?,?,?,?,?,?,?,?,?,?,?)", (uid(i), path, int(now - 9000), int(now - 500), source, "/x/it's here", title, None, "m", archived, first)); want[title] = expect
start, end = lambda ago: event("task_started", ago), lambda ago: event("task_complete", ago, last_agent_message="all done")
talk = [start(5001), says("a", 5000), end(4000)]
codex(40, "codex working", talk + [start(0), says("# Files mentioned by the user:\n## x.png\n\n## My request for Codex:\nb", 0)], ("working", "a", "b"))
codex(41, "codex asks", talk + [start(0), says("b", 0), call("function_call", 0, name="request_user_input")], ("needs", "a", "b"))
codex(42, "codex question answered", talk + [start(0), says("b", 0), call("function_call", 0, name="request_user_input"), call("function_call_output", 0)], ("working", "a", "b"))
codex(43, "codex unread", talk, ("done", "a", "a")); codex(44, "codex seen", talk, ("idle", "a", "a"))
codex(45, "codex died mid-turn", [start(9e7), says("a", 9e7 - 1)], ("idle", "a", "a"))
codex(46, "codex failed", [start(601), event("user_message", 600, message="a"), says("a", 600), event("error", 550, message="Usage limit"), end(500)], ("failed", "a", "a"))
codex(47, "codex compressed", None, ("idle", "old first", "old last"))
codex(48, "codex archived", talk, None, archived=1); codex(49, "codex helper", talk, None, source='{"subagent":"review"}')
codex(50, "codex terminal", talk, ("idle", "a", "a"), source="cli")
for n, text in enumerate(["old first", "old last"]):
    history.execute("INSERT INTO thread_items VALUES (?,?,?,?,?,?,?)", (uid(47), "t", str(n), n, ms(5000 - n * 1000), "userMessage", json.dumps(dict(content=[dict(type="text", text=text)]))))
history.execute("INSERT INTO thread_items VALUES (?,?,?,?,?,?,?)", (uid(47), "t", "z", 9, ms(3000), "agentMessage", json.dumps(dict(text="old answer"))))
history.execute("INSERT INTO thread_turns VALUES (?,?,?,?,?,?,?,?)", (uid(47), "t", 0, "completed", None, int(now - 5000), int(now - 3000), "z"))
state.execute("INSERT INTO settings VALUES ('global', 'electron-thread-read-state-v1', ?)", (json.dumps(dict(version=1, unreadByIdentity=dict(me=dict(local=[uid(43)])))),))
for d in (index, history, state): d.commit()
history.close(); state.close()      # the index stays open, as it is while Codex runs
def files(): return {f: (os.stat(f"{CODEX}/{f}").st_mtime_ns, os.stat(f"{CODEX}/{f}").st_size) for f in sorted(os.listdir(CODEX))}
before = files()
open(LOGS + "/main.log", "w").write("\n".join(log) + "\n")

run = subprocess.run([os.path.abspath(sys.argv[1])], env={**os.environ, "CFFIXED_USER_HOME": home}, capture_output=True, text=True); running.kill(); after = files()
cards = json.loads(run.stdout); got = {c["title"]: c for c in cards}; bad = 0
def check(name, ok, detail=""):
    global bad; bad += not ok; print("ok  " if ok else "FAIL", name, "" if ok else detail)
for title, expect in want.items():
    c = got.get(title); have = c and (c["status"], (c.get("first") or {}).get("text"), (c.get("last") or {}).get("text"))
    check(title if expect else title + " is hidden", have == expect, f"got {have}, wanted {expect}")
check("runs of one task share a card", len(got["daily job"].get("runs", [])) == 2 and len(cards) == len(got))
check("resume command is safely quoted", got["terminal thread"].get("resume") == f"cd '/x/it'\\''s here' && claude --resume {uid(20)}", got["terminal thread"].get("resume"))
check("control characters never reach the resume command", got["odd folder name"].get("resume") == f"claude --resume {uid(23)}", got["odd folder name"].get("resume"))
check("a live terminal thread offers no resume", "resume" not in got["live terminal thread"])
check("codex resume command", got["codex terminal"].get("resume") == f"cd '/x/it'\\''s here' && codex resume {uid(50)}", got["codex terminal"].get("resume"))
check("codex link", got["codex seen"]["link"] == f"codex://threads/{uid(44)}", got["codex seen"]["link"])
check("codex answer from history", got["codex compressed"]["recap"] == "old answer", got["codex compressed"]["recap"])
check("nothing in Codex's folder was touched", before == after, f"{before} {after}")
print(f"{bad} failed" if bad else "all passed"); sys.exit(bool(bad))
