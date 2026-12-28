#!/bin/sh
# Builds build/voice-compare: the server's code with harness/voice_compare.blood as its entry, for harness/voice-text.mjs.
set -e
cd "$(dirname "$0")/.."
T=/tmp/t3b-voice/compare
mkdir -p "$T"
rsync -a --delete --exclude build --exclude '.blood/store*' ./ "$T/"
cp harness/voice_compare.blood "$T/src/"
sed -i '' 's/entry: "t3.main"/entry: "t3.voice_compare.main"/' "$T/package.blood"
cd "$T"
blood build -o "$OLDPWD/build/voice-compare" 2>&1 | tail -20
