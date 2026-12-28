# Working on Slate

A Mac app that shows Claude Code and OpenAI Codex threads as a wall of glass tiles. Swift and AppKit outside, plain HTML, CSS and JavaScript inside a `WKWebView`. No dependencies and no build tools beyond `swiftc`; keep it that way.

## Map

| File | Job |
| --- | --- |
| `native/Engine.swift` | Reads Claude's files and turns them into cards |
| `native/Codex.swift` | Does the same for Codex's files |
| `native/main.swift` | Window, menus, global shortcut, file watching, messages to and from the page |
| `web/attention.js` | Priority, time windows, briefing and watch outcomes |
| `web/desk.js` | Briefing, projects, reminders, preferences and draft handoff |
| `web/app.js` | Layout, springs, input, the opened view, Done |
| `web/glass.js` | WebGL: the three scenes, the frosted copy, and the panes that bend it |
| `dev/preview.py` | The interface in a browser with invented threads |
| `tests/status.py` | A fake home folder with one thread per situation |
| `tests/page.swift` | Runs the page in a real WebKit window: drawing speed, and losing the graphics process |
| `packaging/package.sh` | Makes the release zip, the Homebrew package and its formula |

`Engine.snapshot()` returns an array of cards. `main.swift` sends it to `slate.data()` in the page whenever it changes. The page posts back `open`, `copy`, `prefs`, `badge`, `haptic`, `drag`, `zoomWindow` and `ready`.

## Where the data comes from

None of these formats are documented, so expect them to change.

| What | Where |
| --- | --- |
| Desktop threads: title, last turn, last looked at, end-of-turn summary | `~/Library/Application Support/Claude/claude-code-sessions/*/*/local_*.json` |
| Messages | `~/.claude/projects/*/<session id>.jsonl` |
| Which agents are running now | `~/.claude/sessions/<pid>.json`, trusted only while that process is alive |
| Approvals waiting on the person | `~/Library/Logs/Claude/main.log`: "Emitted tool permission request" with no matching "Received permission response" |

For Codex, all under `~/.codex`:

| What | Where |
| --- | --- |
| Threads: title, folder, first message, archived | `state_<n>.sqlite`, table `threads` |
| Messages, turns and questions of recent threads | `sessions/**/rollout-*.jsonl` |
| The same for older ones, whose files are compressed to `.zst` | `thread_history_1.sqlite` |
| Threads finished but not opened since | `.codex-global-state.sqlite`, key `electron-thread-read-state-v1` |

Things that are easy to get wrong:

- Many records of type `user` were not typed by the person: tool results, reminders, messages from other agents, compaction summaries. `Transcript.user` and `Words.typed` filter them.
- A message sent while Claude is working is stored as an attachment (`queued_command`), not as a `user` record.
- `lastActivityAt` changes when the desktop app relaunches, so a thread's age comes from its messages and turns.
- `entrypoint` tells sessions typed by hand (`cli`, `claude-vscode`) from scripted ones (`sdk-cli`).
- Codex's databases must be opened as `Database` does it. A plain read-only open fails or leaves side files in Codex's folder.
- `rollout_path` keeps its old name after the file is compressed, so a missing file is normal.
- Codex writes no end to a turn whose process died, and does not record approval requests at all.
- Transcripts can be hundreds of megabytes. They are read once and then only from where the last read stopped.

## Rules

- The first and last message are the point of a tile. Nothing should push them out.
- Read only. Slate never writes to Claude's or Codex's files, and never opens `auth.json`. Done is stored in Slate's own preferences.
- No network. The page's content policy blocks it; leave that in place.
- Text from threads goes in with `textContent`, never as HTML.
- Never put real threads in screenshots, tests or issues. Use `dev/preview.py`.

## Focus

`leads()` in `attention.js` returns up to three threads in display order for Now. Requests and failures through the end of the next local weekday take precedence over reviews. The rest of Now uses `current()`, with a three-weekday window for ordinary threads. Other filters and searches are never split. In the code, `focus` is the opened thread and `lead` is this section. Run `node tests/focus.js` to check the time boundaries.

## The glass

Text is DOM, glass is WebGL, and both move from the same springs in one `requestAnimationFrame`. If you change a tile's transform in `app.js`, make the same change in the `PANE_V` shader or the words will drift off the glass. Scenes are drawn in strips across frames and averaged over time, which is what keeps the wall at the display's full frame rate. Check that white text still has a contrast of at least 4.5 over the brightest part of each scene.

Drawing the scene is what heats the Mac, so `rate()` in `app.js` decides how often to draw. Anything that moves tiles must call `stir()`; new text must not. `main.swift` tells the page through `slate.pace()` whether it is in front, visible, or should save power. Don't add endless CSS animations: they keep the display busy whatever `rate()` says.

macOS can kill WebKit's graphics process at any time. `lose()` and `build()` then make a new canvas and a new `Glass`, with the plain `.flat` tiles until that works.

## Before you finish

Run `./tests/run.sh` and `./tests/page.sh`, then `./install.sh`, and look at the app. For a release, change `VERSION`, commit, and push a tag such as `v1.0.1`; the workflow builds it, publishes it and updates the Homebrew formula.
