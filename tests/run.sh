#!/bin/zsh
# Builds the reader alone and checks it against a made-up home folder.
set -e
cd "${0:A:h}/.."; mkdir -p build/test
cp tests/dump.swift build/test/main.swift
swiftc -swift-version 5 -target "$(uname -m)-apple-macos14.0" native/Engine.swift build/test/main.swift -o build/test/dump
python3 tests/status.py build/test/dump
