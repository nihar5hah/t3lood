#!/bin/sh
# The Blood server with this Mac's real agents, in a scratch project:  ./harness/real.sh up|down     then: node harness/real.mjs
# Its own data folder; it and the agents may write only there, in /tmp and in the agents' own folders, so nothing reaches ~/.t3, ~/.local or the shell files.
. "$(dirname "$0")/where.sh"; L=$W/run/labs/real; HERE=$(cd "$(dirname "$0")/.." && pwd); PORT=14920
[ "$1" = down ] && { [ -f "$L/blood.pid" ] && kill "$(cat "$L/blood.pid")"; rm -f "$L/blood.pid"; exit; }
C=${CLAUDE_CONFIG_DIR:-$HOME/.claude}
SB="(version 1)(allow default)(deny file-write*)(allow file-write* (subpath \"$L\") (subpath \"/private/tmp\") (subpath \"/private/var/folders\") (subpath \"/dev\") (subpath \"$C\") (subpath \"$HOME/.codex\"))"
cd "$L/proj" || exit; nohup env -i HOME="$HOME" USER="$USER" SHELL=/bin/zsh PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8 CLAUDE_CONFIG_DIR="$C" DISABLE_AUTOUPDATER=1 \
  T3CODE_TELEMETRY_ENABLED=false T3CODE_OTEL_SDK_DISABLED=true BLOOD_THREADS=1024 T3CODE_KEEPER=0 /usr/bin/sandbox-exec -p "$SB" "$HERE/build/t3b" serve --port $PORT --base-dir "$L/blood" --client $W/ref/app/apps/server/dist/client > "$L/blood.log" 2>&1 &
echo $! > "$L/blood.pid"; echo $PORT > "$L/blood.port"
