#!/bin/sh
# Builds the server and restarts a lab's copy of it: ./harness/rebuild.sh LAB
cd "$(dirname "$0")/.." && $HOME/.blood/bin/blood build --release ${SYMBOLS:+--symbols} -o build/t3b || exit 1
# Without this right macOS runs JavaScriptCore without its compiler: speech is encoded and formulas are read ten times slower.
[ "$(uname)" = Darwin ] && codesign -s - -f --entitlements harness/voice/jit.plist build/t3b 2>/dev/null
. harness/where.sh; P=$(cat $W/run/labs/$1/blood.port)
OLD=$(cat $W/run/labs/$1/blood.pid); harness/lab.sh $1 stop blood; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 $OLD 2>/dev/null || break; sleep 1; done; kill -0 $OLD 2>/dev/null && { echo "the old server did not stop: $OLD"; exit 1; }; harness/lab.sh $1 blood $P; sleep 1
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:$P/.well-known/t3/environment
