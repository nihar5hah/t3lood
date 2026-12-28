#!/bin/sh
# The original's own command line against one lab server: harness/t3cli.sh NAME orig|blood workflow list
. "$(dirname "$0")/where.sh"
L=$W/run/labs/$1; which=$2; shift 2
exec env -i HOME=$L/home USER=lab SHELL=/bin/zsh PATH=$L/bin:/usr/bin:/bin:/usr/sbin:/sbin TMPDIR=/tmp T3CODE_TELEMETRY_ENABLED=false T3CODE_OTEL_SDK_DISABLED=true $NODE $W/ref/app/apps/server/dist/bin.mjs "$@" --base-dir $L/$which
