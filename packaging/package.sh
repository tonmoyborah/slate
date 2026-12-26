#!/bin/zsh
# Makes everything a release needs in build/release: the zip, the Homebrew package and the formula.
#   packaging/package.sh owner/repo [base url of the release files]
set -e
cd "${0:A:h}/.."
repo="${1:?Usage: packaging/package.sh owner/repo}"; version=$(<VERSION); out=build/release
base="${2:-https://github.com/$repo/releases/download/v$version}"
./build.sh --universal
rm -rf $out build/keg; mkdir -p $out build/keg/slate/$version/bin
ditto -c -k --keepParent build/Slate.app $out/Slate.zip

keg=build/keg/slate/$version
ditto build/Slate.app $keg/Slate.app; cp LICENSE README.md $keg/
cat > $keg/bin/slate <<'S'
#!/bin/bash
exec open "$(dirname "$(readlink -f "$0")")/../Slate.app"
S
chmod 755 $keg/bin/slate
bottle=$out/slate-$version.all.bottle.tar.gz
COPYFILE_DISABLE=1 tar -czf $bottle -C build/keg slate; rm -rf build/keg
sum() { shasum -a 256 "$1" | cut -d' ' -f1 }
sed -e "s|@REPO@|$repo|g" -e "s|@BASE@|$base|g" -e "s|@VERSION@|$version|" -e "s|@ZIP_SHA@|$(sum $out/Slate.zip)|" -e "s|@BOTTLE_SHA@|$(sum $bottle)|" packaging/slate.rb.in > $out/slate.rb
echo "Ready in $out"
