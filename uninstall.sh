#!/bin/zsh
# Removes Slate and its settings. Your Claude threads are not touched.
set -e
app="${SLATE_DEST:-$HOME/Applications}/Slate.app"
[[ -e "$app" ]] || { echo "Slate is not at $app"; exit 1 }
id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist" 2>/dev/null || true)
[[ "$id" == local.slate.wall ]] || { echo "$app is a different app, so it was left alone."; exit 1 }
pkill -f "$app/Contents/MacOS/Slate" 2>/dev/null && sleep 1 || true
rm -rf "$app"; defaults delete local.slate.wall 2>/dev/null || true
echo "Removed $app"
