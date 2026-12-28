#!/bin/sh
# TanStack Source's `src` for a lab: $HOME/src-mode says who is signed in (labby and robin unless "out" or "broken"),
# $HOME/src-status what `src auth status` says. Every call is written to $HOME/src-calls.
mode=$(cat "$HOME/src-mode" 2>/dev/null)
echo "$* telemetry=$SRC_NO_TELEMETRY token=$SRC_TOKEN" >> "$HOME/src-calls"
[ "$mode" = broken ] && { echo "src: cannot open the keyring" >&2; exit 3; }
case "$1 $2" in
  "auth token")
    [ "$mode" = out ] && { echo "not logged in to $4" >&2; exit 1; }
    case "$6" in "" | labby) echo source_lab ;; robin) echo source_robin ;; *) echo "no such account" >&2; exit 1 ;; esac ;;
  "auth status") cat "$HOME/src-status"; [ "$mode" = out ] && exit 1; exit 0 ;;
  *) echo "unknown command" >&2; exit 2 ;;
esac
