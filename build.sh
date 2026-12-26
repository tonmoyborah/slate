#!/bin/zsh
# Builds build/Slate.app. Add --universal for one app that runs on both Apple silicon and Intel.
set -e
cd "${0:A:h}"
VERSION=$(<VERSION)
APP=build/Slate.app
archs=($(uname -m)); [[ "$1" == --universal ]] && archs=(arm64 x86_64)

rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
parts=(); jobs_=()
for a in $archs; do
  swiftc -O -swift-version 5 -target "$a-apple-macos14.0" native/Engine.swift native/Codex.swift native/main.swift \
    -o "build/Slate-$a" -framework AppKit -framework WebKit -framework Carbon &
  jobs_+=($!); parts+=("build/Slate-$a")
done
for j in $jobs_; do wait $j; done
lipo -create $parts -output "$APP/Contents/MacOS/Slate"; rm $parts
cp -R web "$APP/Contents/Resources/web"
cp native/Slate.icns "$APP/Contents/Resources/"
cat > "$APP/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.slate.wall</string>
<key>CFBundleName</key><string>Slate</string>
<key>CFBundleDisplayName</key><string>Slate</string>
<key>CFBundleExecutable</key><string>Slate</string>
<key>CFBundleIconFile</key><string>Slate</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$VERSION</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
P
codesign --force --sign - "$APP" 2>/dev/null
echo "Built $APP ($VERSION, $archs)"
