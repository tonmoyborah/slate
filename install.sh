#!/bin/zsh
# Puts Slate in ~/Applications. Run from a copy of the source, it builds Slate on this Mac.
# Run on its own (curl ... | zsh), it downloads the latest release instead.
# Set SLATE_DEST to install somewhere else.
set -e
here="${0:A:h}"
fail() { print -u2 "$1"; exit 1 }

# Everything is in a function so that a download cut off halfway runs nothing.
main() {
  [[ $(uname) == Darwin ]] || fail "Slate is a Mac app."
  (( $(sw_vers -productVersion | cut -d. -f1) >= 14 )) || fail "Slate needs macOS 14 or later."

  local dest="${SLATE_DEST:-$HOME/Applications}" id new
  local app="$dest/Slate.app"
  # Other apps are called Slate too. Never replace one that is not ours.
  if [[ -e "$app" ]]; then
    id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist" 2>/dev/null || true)
    [[ "$id" == local.slate.wall ]] || fail "There is a different app at $app. Set SLATE_DEST to another folder and run this again."
  fi

  if [[ -f "$here/native/main.swift" ]]; then
    xcode-select -p >/dev/null 2>&1 || fail "Building Slate needs Apple's free command line tools.
Install them with:  xcode-select --install
Then run ./install.sh again."
    "$here/build.sh"; new="$here/build/Slate.app"
  else
    tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
    echo "Downloading Slate..."
    curl -fsSL --proto '=https' -o "$tmp/Slate.zip" https://github.com/tonmoyborah/slate/releases/latest/download/Slate.zip || fail "The download failed. Check your connection and try again."
    ditto -x -k "$tmp/Slate.zip" "$tmp"; new="$tmp/Slate.app"
    codesign --verify --strict "$new" || fail "The download is damaged. Try again."
  fi

  pkill -f "$app/Contents/MacOS/Slate" 2>/dev/null && sleep 1 || true
  mkdir -p "$dest"; rm -rf "$app"; ditto "$new" "$app"
  echo "Installed $app"
  [[ -n "$SLATE_NO_OPEN" ]] || open "$app"
}
main
