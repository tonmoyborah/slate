"""Builds a fake home folder with one thread per situation and checks what Slate makes of each."""
import datetime, json, os, subprocess, sys, tempfile, time

home = tempfile.mkdtemp(prefix="slate-test-")
RECORDS = home + "/Library/Application Support/Claude/claude-code-sessions/a/b"
PROJECTS, LIVE, LOGS = home + "/.claude/projects/x", home + "/.claude/sessions", home + "/Library/Logs/Claude"
for d in (RECORDS, PROJECTS, LIVE, LOGS): os.makedirs(d)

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
open(LOGS + "/main.log", "w").write("\n".join(log) + "\n")

run = subprocess.run([os.path.abspath(sys.argv[1])], env={**os.environ, "CFFIXED_USER_HOME": home}, capture_output=True, text=True)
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
print(f"{bad} failed" if bad else "all passed"); sys.exit(bool(bad))
