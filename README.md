# Slate

Every Claude Code thread on one wall. Each tile shows your first message and your last one, so you remember what a thread was about without opening it.

![Slate showing sixteen threads as glass tiles over a black hole](docs/wall.jpg)

- **Live status.** Tiles that need you come first, then the ones still working, then finished ones you haven't seen.
- **Everything in one place.** Threads from the Claude desktop app, plus sessions you started in Terminal or VS Code. Repeat runs of a scheduled task share one tile.
- **Clear tiles as you go.** Mark a tile done and it leaves the wall until that thread moves again.
- **Private.** Slate reads files already on your Mac. It never changes them and makes no network requests.

Slate is unofficial and is not made or endorsed by Anthropic.

## Install

You need macOS 14 or later, on Apple silicon or Intel, and Claude Code.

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
| Open the thread in Claude | Return, or Command-click the tile |
| Mark a tile done | Click its tick, or press Delete. Command-Z undoes it |
| Find a thread | Start typing |
| Jump to a tile | Type its number |
| Make tiles bigger or smaller | Pinch, or Command-plus and Command-minus |
| Change the background | Command-1, 2 or 3 |

Sessions from Terminal can't be opened with a click, so their tile copies the command that resumes them.

Control-Option-Space also switches keyboard language on some Macs. If yours does, pick another shortcut under Slate, then Show or Hide Slate With.

![One thread opened, with both messages in full](docs/open.jpg)

## What it can't do

- It doesn't show regular claude.ai chats or cloud sessions, because those aren't stored on your Mac.
- "Finished" is an estimate: Claude stopped more than three minutes after your last message, and you hadn't looked at the thread since.
- For Terminal sessions it can only tell working from not working.
- It relies on files that Claude writes for its own use. A Claude update could change them and break something here. If a status looks wrong, please open an issue.

## Work on it

```bash
./dev/preview.py    # the interface in a browser, with invented threads
./tests/run.sh      # checks statuses and message picking
./build.sh          # builds build/Slate.app
```

[CLAUDE.md](CLAUDE.md) explains how the code fits together. There are no dependencies.

## Security

Slate can read your Claude Code conversations, so please treat a hole in it seriously. Report one privately under [Security](https://github.com/tonmoyborah/slate/security/advisories/new), not in a public issue. Never paste real threads into an issue.

## Licence

[MIT](LICENSE)
