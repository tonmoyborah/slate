# Slate

Every Claude Code and OpenAI Codex thread on one wall. Each tile shows your first message and your last one, so you remember what a thread was about without opening it.

![Slate showing sixteen threads as glass tiles over a black hole](docs/wall.jpg)

- **Live status.** Tiles that need you come first, then the ones still working, then finished ones you haven't seen.
- **Focus on up to three threads.** Threads stay eligible through the end of the next weekday, so Friday requests get all of Monday. Requests come first, then stopped runs. Once those are clear, Focus shows recent finishes for review. Successful scheduled runs stay out. Open a thread and choose **Skip Focus 1h** to leave it on the wall while you handle something else. New activity can bring it back sooner.
- **Older work moves aside.** After three full weekdays without activity, threads leave Now and stop counting toward the Dock badge. Find them in Earlier, Scheduled or search. Needs you still lists outstanding requests of any age. Running agents stay in Now, and finished scheduled runs leave Now after one day.
- **Everything in one place.** Threads from the Claude and Codex desktop apps, plus sessions you started in Terminal or an editor. A small spark marks Claude's threads and a small `>_` marks Codex's. Repeat runs of a scheduled task share one tile.
- **Clear tiles as you go.** Mark a tile done and it leaves the wall until that thread moves again.
- **Private.** Slate reads files already on your Mac. It never changes them and makes no network requests. [Check for yourself](#security).
- **Easy on your Mac.** It draws at full speed only while something moves, slows down when idle, and stops when you can't see it.

Slate is unofficial and is not made or endorsed by Anthropic or OpenAI.

## Plan your day

Select **Briefing** for decisions, stopped runs, progress and completion summaries since 6 PM yesterday in your local time. **Projects** groups open threads by their full working folder. Expand a group to open any thread, including older ones.

- **Preferences** lets you disable or reset personalization. Opening a thread boosts it and related work within the same priority level by up to six hours. Influence halves each week. Slate uses up to 100 recent visits from the past four weeks, stored locally as thread IDs and times.
- **Actions** lets you draft a reply or redirect, copy it and open the agent. Paste and send there. Review permissions in the agent too. For a stopped terminal session, copy the resume command first. Drafts stay in memory.
- **Watch** brings a thread back to your attention when it or a selected running dependency finishes, stops or needs input. The toolbar switches to **Reminders** until you dismiss the updates. Watches survive a restart and use the latest observed status. Slate cannot verify whether the underlying work succeeded.

## Install

You need macOS 14 or later, on Apple silicon or Intel, and Claude Code, Codex or both.

Paste this into Terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/tonmoyborah/slate/main/install.sh | zsh
```

It downloads the latest release, puts Slate in your own `~/Applications` folder and opens it. It never asks for your password. You can [read the script](install.sh) first. Run the same line again to update.

To remove Slate and its settings:

```bash
curl -fsSL https://raw.githubusercontent.com/tonmoyborah/slate/main/uninstall.sh | zsh
```

<details>
<summary>Other ways to install</summary>

**Homebrew**

```bash
brew tap tonmoyborah/slate https://github.com/tonmoyborah/slate
brew install tonmoyborah/slate/slate
slate
```

**From source**

```bash
git clone https://github.com/tonmoyborah/slate
cd slate
./install.sh
```

This builds Slate on your Mac. It takes about a minute and needs Apple's free command line tools (`xcode-select --install`). To update, run `git pull` and `./install.sh` again.

**Download**

[Releases](https://github.com/tonmoyborah/slate/releases) has the app as a zip. It isn't notarized by Apple, so macOS blocks it the first time you open it. To allow it, go to System Settings, then Privacy & Security, and choose Open Anyway.

</details>

## Use

| To | Do this |
| --- | --- |
| Show or hide Slate from any app | Control-Option-Space |
| Read a thread's messages in full | Click its tile, or select it and press Space |
| Open the thread in Claude or Codex | Return, or Command-click the tile |
| Mark a tile done | Click its tick, or press Delete. Command-Z undoes it |
| Find a thread | Start typing |
| Jump to a tile | Type its number |
| Make tiles bigger or smaller | Pinch, or Command-plus and Command-minus |
| Change the background | Command-1, 2 or 3 |

Sessions from Terminal can't be opened with a click, so their tile copies the command that resumes them.

Control-Option-Space also switches keyboard language on some Macs. If yours does, pick another shortcut under Slate, then Show or Hide Slate With.

![One thread opened, with both messages in full](docs/open.jpg)

## What it can't do

- It doesn't show regular claude.ai or ChatGPT chats, or cloud sessions, because those aren't stored on your Mac.
- For Claude, "Finished" is an estimate: Claude stopped more than three minutes after your last message, and you hadn't looked at the thread since.
- For Terminal sessions it can only tell working from not working.
- Codex doesn't record when it is waiting for you to approve a command, so that thread shows as working. Direct questions do show as needing you.
- It relies on files that Claude and Codex write for their own use. An update to either could change them and break something here. If a status looks wrong, please open an issue.

## Work on it

```bash
./dev/preview.py    # the interface in a browser, with invented threads
./tests/run.sh      # checks statuses and message picking
./tests/page.sh     # checks drawing speed and recovery, in a window for half a minute
./build.sh          # builds build/Slate.app
```

[CLAUDE.md](CLAUDE.md) explains how the code fits together. There are no dependencies. To send a change, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Slate can read your Claude Code and Codex conversations, so it's fair to ask what it does with them.

- It makes no network requests, has no accounts or analytics, and uses no third-party code.
- It never writes to Claude's or Codex's files, never opens their sign-in files, and never runs commands. It can copy a resume command for you to paste yourself.
- The installer never asks for your password.

Claude Opus 5.6 reviewed the full code for security holes, leaked secrets and hidden behaviour before 1.0.0 was released, and reviewed the changes again for 1.0.1. That is an AI review, not an independent audit, and no review catches everything. Please test it yourself:

```bash
git clone https://github.com/tonmoyborah/slate && cd slate
grep -nE 'URLSession|NWConnection|Process\(|NSTask|system\(' native/*.swift   # networking or running commands: prints nothing
./install.sh                                                                  # build it from the code you just read
lsof -a -i -p $(pgrep -x Slate)                                               # open network connections: prints nothing
```

You can also ask your own AI agent to review it, or watch it with a firewall such as Little Snitch or LuLu.

Found a hole? Report it privately under [Security](https://github.com/tonmoyborah/slate/security/advisories/new), not in a public issue. Never paste real threads into an issue.

## Licence

[MIT](LICENSE)
