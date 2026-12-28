#!/bin/sh
# Makes a copy of T3 Code's own desktop app (macOS) that runs this server: ./desktop.sh APP OUT
# APP is a downloaded "T3 Code (Nightly).app" of this server's version, OUT the app to make, such as "Transfusion.app".
# ./build.sh has to be run first: the server comes from build/t3b-app, or from the folder T3B names. T3B=none keeps the
# app's own server, to compare with. The copy has a name, data (~/.t3-blood) and browser profile apart from the
# real app's, takes no links, does not update itself and sends no usage data, so both can run at once. See docs/notes/desktop.md.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$1; OUT=$2; T3B=${T3B:-$HERE/build/t3b-app}
NAME="Transfusion"; ID=dev.transfusion.desktop
[ -f "$APP/Contents/Resources/app.asar" ] && [ -n "$OUT" ] || { echo "usage: ./desktop.sh APP OUT" >&2; exit 1; }
[ "$T3B" = none ] || [ -x "$T3B/t3b" ] || { echo "no server in $T3B: run ./build.sh first" >&2; exit 1; }
[ ! -e "$OUT" ] || { echo "$OUT is there already" >&2; exit 1; }
codesign --verify --deep --strict "$APP" || { echo "$APP is not as it was released" >&2; exit 1; }
OLD=$(plutil -extract CFBundleName raw "$APP/Contents/Info.plist")
NEW=$(dirname "$OUT")/.$(basename "$OUT").$$; trap 'rm -rf "$NEW"' EXIT
cp -Rc "$APP" "$NEW" 2>/dev/null || { rm -rf "$NEW"; cp -R "$APP" "$NEW"; }
# macOS refuses a program that was downloaded and is signed for this Mac only.
xattr -dr com.apple.quarantine "$NEW"
C=$NEW/Contents; R=$C/Resources; P=$C/Info.plist
[ "$T3B" = none ] || cp -R "$T3B" "$R/t3b"

# Its own name. Electron finds its helpers by the app's.
name() { mv "$1/Contents/MacOS/$OLD$2" "$1/Contents/MacOS/$NAME$2"; for k in CFBundleExecutable CFBundleName CFBundleDisplayName; do plutil -replace $k -string "$NAME$2" "$1/Contents/Info.plist"; done; }
for kind in "" " (GPU)" " (Plugin)" " (Renderer)"; do
  H="$C/Frameworks/$NAME Helper$kind.app"; mv "$C/Frameworks/$OLD Helper$kind.app" "$H"; name "$H" " Helper$kind"
  plutil -replace CFBundleIdentifier -string "$ID.helper$(printf %s "$kind" | tr -d ' ()' | sed 's/^./.&/')" "$H/Contents/Info.plist"
done
name "$NEW" ""; plutil -replace CFBundleIdentifier -string $ID "$P"
# No links, web pages or updates: those stay with the real app.
for k in CFBundleURLTypes CFBundleDocumentTypes; do plutil -remove $k "$P"; done
rm -f "$R/app-update.yml" "$C/embedded.provisionprofile"
for e in T3CODE_DISABLE_AUTO_UPDATE=1 T3CODE_TELEMETRY_ENABLED=false T3CODE_OTEL_SDK_DISABLED=true; do plutil -replace "LSEnvironment.${e%%=*}" -string "${e#*=}" "$P"; done

# The app's own code: each change is as long as what it replaces, so that nothing in the archive moves.
/usr/bin/python3 -I - "$R/app.asar" "$P" "$T3B" <<'PY'
import hashlib, json, plistlib, struct, sys
asar, plist, t3b = sys.argv[1:]
data = bytearray(open(asar, "rb").read())
size, length = struct.unpack("<I", data[4:8])[0], struct.unpack("<I", data[12:16])[0]
head = data[16:16 + length].decode(); files = json.loads(head)
def change(path, pairs):
    global head
    at = files
    for part in path.split("/"): at = at["files"][part]
    start, n, sums = 8 + size + int(at["offset"]), at["size"], at["integrity"]
    text = bytes(data[start:start + n])
    for old, new in pairs:
        old = old.encode() if old else text; new = new.encode()
        if text.count(old) != 1 or len(new) > len(old): sys.exit(f"desktop.sh does not know this version of the app: {path}: {old[:60]}")
        text = text.replace(old, new + b" " * (len(old) - len(new)))
    data[start:start + n] = text
    block = sums["blockSize"]
    new = [hashlib.sha256(text).hexdigest()] + [hashlib.sha256(text[i:i + block]).hexdigest() for i in range(0, n, block)]
    for a, b in zip([sums["hash"]] + sums["blocks"], new): head = head.replace(a, b)
MAIN = "apps/desktop/dist-electron/main.cjs"
change(MAIN, [
    # Its own data, also when it is started from a shell.
    ('input.joinPath(input.homeDirectory, ".t3")', 'input.homeDirectory + "/.t3-blood"'),
    # Its own browser profile, which is also what allows only one app at a time.
    ('current: "t3code-v2"', 'current: "t3code-bl"'), ('legacy: "T3 Code (Alpha)"', 'legacy: "T3 Code (Blood)"'),
    # Takes t3code:// links even from an app that does not list them.
    ("electron.app.setAsDefaultProtocolClient(options.renderer.scheme);", ""),
    # Links `t3` into ~/.local/bin.
    ("if (!environment.isPackaged || (yield* exists(firstLaunchMarker))) return;", "return;"),
])
if t3b != "none":
    change(MAIN, [('''executablePath: process.execPath,
		args: [
			...environment.isPackaged ? ["--require", environment.compileCachePath] : [],
			environment.backendEntryPath,
''', '''executablePath: process.resourcesPath + "/t3b/t3b",
		args: [
''')])
    # What the app's `t3` command runs.
    change("apps/server/dist/bin.mjs", [("", '''const t3b = decodeURIComponent(new URL("../../../../t3b/t3b", import.meta.url).pathname);
delete process.env.ELECTRON_RUN_AS_NODE;
process.execve(t3b, [t3b, ...process.argv.slice(2)], process.env);
''')])
data[16:16 + length] = head.encode()
open(asar, "wb").write(data)
info = plistlib.load(open(plist, "rb"))
info["ElectronAsarIntegrity"]["Resources/app.asar"]["hash"] = hashlib.sha256(head.encode()).hexdigest()
plistlib.dump(info, open(plist, "wb"))
PY

# Signed for this Mac only, with the rights that need no developer account. Frameworks and the server keep their signatures.
rights() { codesign -d --entitlements - --xml "$1" 2>/dev/null > "$NEW.rights"; for k in com.apple.application-identifier com.apple.developer.associated-domains com.apple.developer.team-identifier keychain-access-groups; do plutil -remove "$(echo $k | sed 's/\./\\./g')" "$NEW.rights" >/dev/null 2>&1 || true; done; }
trap 'rm -rf "$NEW" "$NEW.rights"' EXIT
for part in "$C/Frameworks/$NAME Helper"*.app "$NEW"; do rights "$part"; codesign -f -s - --entitlements "$NEW.rights" "$part" 2>/dev/null; done
codesign --verify --deep --strict "$NEW"
mv "$NEW" "$OUT"
echo "made $OUT"
