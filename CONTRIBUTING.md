# Contributing to Slate

Bug reports, fixes and small features are welcome. For anything bigger, open an issue first so nobody builds something that won't be merged.

Found a security hole? Report it privately under [Security](https://github.com/tonmoyborah/slate/security/advisories/new), not in an issue or a pull request.

## Set up

You need macOS 14 or later, Python 3 and Apple's command line tools (`xcode-select --install`). There is nothing else to install.

```bash
git clone https://github.com/<you>/slate    # your fork
cd slate
./dev/preview.py    # the interface in a browser, with invented threads
./install.sh        # builds the app and installs it
```

The preview needs only Python and a browser, so you can work on `web/` without a Mac.

## Make a change

1. Read [CLAUDE.md](CLAUDE.md). It explains how the code fits together, where the data comes from and what is easy to get wrong.
2. Work on a branch, and keep each pull request to one change.
3. Run the checks:

   ```bash
   ./tests/run.sh     # statuses and message picking
   ./tests/page.sh    # drawing speed and recovery, in a window for half a minute
   ```

4. Run `./install.sh` and look at the app.
5. Open a pull request. Say what changed, why, and what you tested. Add a screenshot if it changes how Slate looks.

If you couldn't run something, for example because you don't have a Mac, say so in the pull request.

## Rules that don't bend

- No dependencies, and no build tools beyond `swiftc`.
- No network requests.
- Never write to Claude's or Codex's files, and never open their sign-in files.
- Text from threads goes in with `textContent`, never as HTML.
- Never put real threads in screenshots, tests or issues. Use `./dev/preview.py`.

By contributing, you agree that your work is released under the [MIT licence](LICENSE).
