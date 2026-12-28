#!/bin/sh
# Puts a stand-in for T3 Code's own Chromium where both of a lab's servers look for it, so neither downloads one:
#   harness/preview-chrome.sh LAB
# It starts this Mac's Chrome headless, away from its owner: another home, a profile under /tmp/t3b-LAB, no host but this machine.
. "$(dirname "$0")/where.sh"; L=$W/run/labs/$1; T=/tmp/t3b-$1; V=158.0.8127.88
C=$CHROME_APP
# On Linux: CHROME is the folder of an unpacked chrome-headless-shell-linux-arm64.zip of version $V.
if [ "$(uname)" = Linux ]; then
  for s in orig blood; do d=$L/$s/tools/chrome-headless-shell/linux-arm64/$V; mkdir -p "$d"; cp -R "$CHROME/." "$d/"; done; exit
fi
[ -x "$C" ] || { echo "no Chrome here"; exit 1; }
mkdir -p "$T/home"
for s in orig blood; do
  d=$L/$s/tools/chrome-headless-shell/mac-arm64/$V; mkdir -p "$d" "$T/$s-profiles" "$L/$s/userdata/server-browser"
  [ -e "$L/$s/userdata/server-browser/profiles" ] || ln -s "$T/$s-profiles" "$L/$s/userdata/server-browser/profiles"
  cat > "$d/chrome-headless-shell" <<END
#!/bin/sh
n=\$#; i=0
while [ \$i -lt \$n ]; do
  a=\$1; shift; i=\$((i+1))
  case \$a in
    --user-data-dir=$L/*|--user-data-dir=$T/*) ;;
    --user-data-dir=*) a=--user-data-dir=$T/$s-\$\$ ;;
  esac
  set -- "\$@" "\$a"
done
echo "\$\$ \$*" >> "$T/$s-chrome.log"
export HOME=$T/home CFFIXED_USER_HOME=$T/home
exec "$C" --host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost" --no-proxy-server "\$@"
END
  chmod +x "$d/chrome-headless-shell"
done
