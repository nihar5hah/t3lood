#!/bin/sh
# One isolated pair of servers for testing: ./harness/lab.sh NAME orig|blood PORT  |  ./harness/lab.sh NAME down
# Everything lives in $LABS/NAME: home/ (HOME for both), proj/ (a small git repo), orig/ and blood/ (data directories).
. "$(dirname "$0")/where.sh"
L=$W/run/labs/$1
HERE=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$L/home" "$L/orig" "$L/blood" "$L/bin"
# Stand-ins only: the user's own agents and `gh` must never be reachable from a lab.
[ -e "$L/bin/claude" ] || $NODE "$HERE/harness/fake-claude.mjs" install "$1" >/dev/null
[ -e "$L/bin/codex" ] || printf '#!/bin/sh\nexec %s %s/harness/fake-codex.mjs "$@"\n' $NODE "$HERE" > "$L/bin/codex" && chmod +x "$L/bin/codex"
[ -e "$L/bin/node" ] || ln -s $NODE "$L/bin/node"
[ -e "$L/bin/gh" ] || { printf '#!/bin/sh\nexec %s %s/harness/fake-gh.mjs "$@"\n' $NODE "$HERE" > "$L/bin/gh"; chmod +x "$L/bin/gh"; }
[ -e "$L/bin/curl" ] || { printf '#!/bin/sh\nexec %s %s/harness/fake-curl.mjs "$@"\n' $NODE "$HERE" > "$L/bin/curl"; chmod +x "$L/bin/curl"; }
[ -e "$L/bin/ssh" ] || { printf '#!/bin/sh\nfor last; do :; done\nc=${last%%%% *}; r=${last#* }; r=$(printf %%s "$r" | tr -d "\047"); exec git ${c#git-} "%s/remotes/${r#/}"\n' "$L" > "$L/bin/ssh"; chmod +x "$L/bin/ssh"; }
for x in glab opencode cursor-agent; do [ -e "$L/bin/$x" ] || { printf '#!/bin/sh\necho "$0: not signed in" >&2\nexit 1\n' > "$L/bin/$x"; chmod +x "$L/bin/$x"; }; done
# Both servers read PATH from a login shell, where macOS puts /usr/bin (the real ssh and curl) before the lab's bin: the stand-ins go first again.
printf 'export PATH="%s/bin:$PATH"\n' "$L" > "$L/home/.zprofile"
if [ ! -d "$L/proj" ]; then
  mkdir -p "$L/proj/src" && cd "$L/proj" && git init -q -b main . && printf '# Lab\n' > README.md && printf 'export const a = 1;\n' > src/a.ts &&
  git -c user.name=lab -c user.email=lab@example.invalid add -A && git -c user.name=lab -c user.email=lab@example.invalid commit -qm first
  printf '[user]\n\tname = lab\n\temail = lab@example.invalid\n' >> "$L/home/.gitconfig"
fi
# Git is told by name as well, so that a fetch never leaves this machine.
git config -f "$L/home/.gitconfig" core.sshCommand "$L/bin/ssh"
cd "$L/proj"
# The lab's internet: see net.mjs.
case $2 in orig|blood) [ -f "$L/net.pid" ] && kill -0 $(cat "$L/net.pid") 2>/dev/null || { rm -f "$L"/net.*.port; nohup $NODE "$HERE/harness/net.mjs" "$L" > "$L/net.log" 2>&1 & echo $! > "$L/net.pid"; for i in 1 2 3 4 5 6 7 8 9 10; do [ -s "$L/net.blood.port" ] && break; sleep 0.2; done; } ;; esac
case $2 in orig|blood) [ -f "$L/$2.pid" ] && kill -0 $(cat "$L/$2.pid") 2>/dev/null && { echo "$1 already runs $2"; exit 1; } ;; esac
# LAB_ENV="NAME=value ..." (or T3_LAB_ENV, T3CODE_FEATURE_FLAGS, or the file $L/env) adds to what both servers see.
RUN="env -i HOME=$L/home USER=lab SHELL=/bin/zsh PATH=$L/bin:/usr/bin:/bin:/usr/sbin:/sbin LANG=en_US.UTF-8 TMPDIR=/tmp XDG_CACHE_HOME=$L/cache PWD=$L/proj T3CODE_TELEMETRY_ENABLED=false T3CODE_OTEL_SDK_DISABLED=true GIT_SSH=$L/bin/ssh GIT_SSH_COMMAND=$L/bin/ssh T3CODE_MCP_WEBHOOK_ALLOWED_HOSTS=127.0.0.1 ${T3CODE_FEATURE_FLAGS:+T3CODE_FEATURE_FLAGS=$T3CODE_FEATURE_FLAGS} $LAB_ENV $T3_LAB_ENV $(cat "$L/env" 2>/dev/null)"
# LAB_SB adds rules of its own (fuzz.mjs). Else lab.sb, except for this Mac's Chrome (preview-chrome.sh keeps it off the network): it makes its own sandbox and cannot inside another.
SB="$(cat $HERE/harness/lab.sb)(allow process-exec (with no-sandbox) (literal \"$CHROME_APP\"))$LAB_SB"
case $2 in
  # Gives the lab's repository the remote git@github.com:acme/widgets.git; bin/ssh serves every host's OWNER/NAME.git from $L/remotes.
  remote) [ -d "$L/remotes" ] || { git init -q --bare -b main "$L/remotes/acme/widgets.git"; git remote add origin git@github.com:acme/widgets.git; PATH=$L/bin:$PATH HOME=$L/home git push -q -u origin main; } ;;
  orig) nohup /usr/bin/sandbox-exec -p "$SB" $RUN T3_LAB_NET=$(cat $L/net.orig.port) NODE_OPTIONS="--import=$HERE/harness/net-hook.mjs --import=$HERE/harness/cursor-hook.mjs --import=$HERE/harness/policy-hook.mjs" $NODE $W/ref/app/apps/server/dist/bin.mjs serve --port $3 --host 127.0.0.1 --base-dir $L/orig > $L/orig.log 2>&1 & echo $! > $L/orig.pid; echo $3 > $L/orig.port ;;
  # T3_APP=DIR runs what build.sh put there, which finds its own web client.
  # LAB_KEEPER=1: under the process that starts it again after a fault (src/cli_again.blood); without, blood.pid is the server itself.
  blood) nohup /usr/bin/sandbox-exec -p "$SB" $RUN T3_LAB_NET=$(cat $L/net.blood.port) T3CODE_CURSOR_WORKER=$HERE/harness/fake-cursor.mjs T3CODE_KEEPER=${LAB_KEEPER:-0} ${T3_APP:-$HERE/build}/t3b serve --port $3 --base-dir $L/blood $([ -n "$T3_APP" ] || echo --client $W/ref/app/apps/server/dist/client) > $L/blood.log 2>&1 & echo $! > $L/blood.pid; echo $3 > $L/blood.port ;;
  pair-orig) $RUN $NODE $W/ref/app/apps/server/dist/bin.mjs auth pairing create --base-dir $L/orig --json ;;
  pair-blood) $RUN $HERE/build/t3b auth pairing create --base-dir $L/blood --json | sed -n 's/.*"credential": "\(.*\)".*/token=\1/p' ;;
  stop) kill $(cat $L/$3.pid) 2>/dev/null; rm -f $L/$3.pid ;;
  down) for s in orig blood net; do [ -f $L/$s.pid ] && kill $(cat $L/$s.pid) 2>/dev/null; rm -f $L/$s.pid; done ;;
esac
exit 0
