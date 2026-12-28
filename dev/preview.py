#!/usr/bin/env python3
"""Shows the interface in a browser with invented threads, for working on the design without your own data.
   Run it, then open http://127.0.0.1:4517"""
import functools, http.server, json, os, time

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")
M, H, D = 60, 3600, 86400
# title, status, minutes-ago style ages for first and last message, first, last, extras
THREADS = [
    ("Checkout retries", "needs", 3 * H, 6 * M, "Payments that time out get charged twice. Find out why and propose a fix before touching anything.", "Yes, go with idempotency keys. Run the migration on staging first.", dict(note="Wants to run a command", folder="storefront", count=9)),
    ("Launch page copy", "needs", 1 * D, 2 * H, "Draft three directions for the launch page headline. Plain words, no hype.", "Second one is closest. Make it shorter and lose the exclamation mark.", dict(note="Which of the two shorter versions should I use?", folder="site", count=6)),
    ("Search is slow on big accounts", "working", 5 * H, 4 * M, "Search takes 8 seconds for accounts with more than 50k items. Profile it and tell me where the time goes.", "Add the index and rerun the same benchmark so we can compare.", dict(folder="api", count=12)),
    ("Move tests to the new runner", "working", 2 * D, 22 * M, "We have 900 tests on the old runner. Move them over in batches, one PR per folder.", "Next folder. Skip the snapshot ones, I will look at those myself.", dict(folder="api", count=31)),
    ("Tidy up the photo importer", "working", 3 * H, 9 * M, "The importer drops photos taken in portrait. Find out where the rotation is lost.", "Keep the original file untouched and write a copy.", dict(app="codex", folder="photos", count=5)),
    ("Compare the two parsers", "done", 8 * H, 1.5 * H, "Compare the old and new parser on the sample files and tell me where they differ.", "Only list differences that change the output.", dict(app="codex", folder="parser", count=3, detail="Three differences change the output, all in how empty lines are handled.")),
    ("Morning metrics", "done", 9 * D, 1 * H, "Every weekday at 9, pull signups, activation and churn, and post a short summary.", None, dict(task="metrics", auto=True, runs=6, detail="Signups up 4% on last week, churn flat, activation steady at 61%.")),
    ("Onboarding emails", "done", 6 * H, 50 * M, "Rewrite the five onboarding emails so each one asks for a single thing.", "Good. Do the same for the win-back email and show me all six together.", dict(folder="lifecycle", count=8)),
    ("Dark mode contrast pass", "idle", 1 * D, 5 * H, "Check every screen in dark mode for text that fails contrast and list the worst ten.", "Fix the top five. Leave the charts for now.", dict(folder="web", count=7, pr="482")),
    ("Interview notes to themes", "idle", 2 * D, 20 * H, "Here are notes from 14 customer interviews. Group what they said into themes, with quotes.", "Drop the pricing theme, only two people mentioned it.", dict(count=5)),
    ("Rename the billing service", "idle", 3 * D, 1 * D, "Rename billing-svc to invoicing everywhere, including the deploy config.", "Merge it.", dict(folder="platform", count=4, pr="1207")),
    ("Flaky login test", "idle", 2 * D, 1.4 * D, "The login test fails about one run in ten on CI. Work out why.", "That makes sense. Use the fake clock and run it 200 times to be sure.", dict(folder="web", count=11)),
    ("Quarterly planning doc", "idle", 4 * D, 2 * D, "Turn my rough bullets into a planning doc the team can comment on.", "Move the risks up to the top, people never scroll that far.", dict(count=14)),
    ("Tidy the design tokens", "idle", 2.2 * D, 2.2 * D, "We have 63 greys. Propose a scale of nine and map every old one onto it.", None, dict(folder="web", count=1)),
    ("Import from spreadsheets", "idle", 6 * D, 3 * D, "People paste messy spreadsheets into the importer. Handle merged cells and odd date formats.", "Also accept day-first dates. Ask when a column could be either.", dict(folder="api", count=17)),
    ("Terminal colours script", "idle", 4 * D, 3.9 * D, "Write a tiny script that prints every terminal colour with its number.", "Nice. Add the background colours too.", dict(folder="dotfiles", count=2, terminal=True)),
    ("Release notes 4.2", "idle", 5 * D, 4.8 * D, "Write release notes for 4.2 from the merged PRs. Group by what changes for the user.", "Cut it to the five things people will notice.", dict(count=3)),
    ("Map tiles offline", "idle", 7 * D, 6 * D, "Can we cache map tiles so the app still works on a train?", "Cap the cache at 200 MB and clear the oldest first.", dict(folder="mobile", count=9)),
    ("Refund policy rewrite", "idle", 40 * D, 33 * D, "Rewrite the refund policy so a tired person can understand it.", "Perfect, publish it.", dict(count=6)),
]

def cards():
    now = time.time(); at = lambda ago: int((now - ago) * 1000); out = []
    for i, (title, status, first, last, a, b, more) in enumerate(THREADS):
        more = dict(more); runs = more.pop("runs", 0); auto = more.pop("auto", False); term = more.get("terminal")
        c = dict(id=f"demo-{i}", title=title, status=status, since=at(last), note="", count=1, active=at(last), created=at(first), model="", folder="",
                 detail="", recap="", link="" if term else f"codex://threads/{i}" if more.get("app") else f"claude://claude.ai/epitaxy/local_demo-{i}", first=dict(text=a, at=at(first)), last=dict(text=b, at=at(last)) if b else (None if auto else dict(text=a, at=at(first))))
        c.update(more)
        if c["folder"]: c["project"] = "/demo/" + c["folder"]
        if auto: c.update(auto=True, runs=[dict(id=f"run-{n}", status="idle", at=at(last + n * D), text=c["detail"], link=c["link"]) for n in range(runs)])
        if term: c["resume"] = f"claude --resume demo-{i}"
        if not c["last"]: del c["last"]
        out.append(c)
    return out

class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] != "/cards.json": return super().do_GET()
        body = json.dumps(cards()).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def end_headers(self): self.send_header("Cache-Control", "no-store"); super().end_headers()
    def log_message(self, *a): pass

if __name__ == "__main__":
    print("Slate preview: http://127.0.0.1:4517")
    http.server.ThreadingHTTPServer(("127.0.0.1", 4517), functools.partial(Handler, directory=WEB)).serve_forever()
