#!/bin/zsh
# Runs the page in an invisible window for about half a minute and checks how it draws. Uses the port of dev/preview.py.
set -e
cd "${0:A:h}/.."; mkdir -p build/test
swiftc -suppress-warnings -swift-version 5 -target "$(uname -m)-apple-macos14.0" tests/page.swift -o build/test/page -framework AppKit -framework WebKit
python3 dev/preview.py >/dev/null & server=$!
trap 'kill $server' EXIT
sleep 1; build/test/page
