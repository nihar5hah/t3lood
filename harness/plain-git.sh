#!/bin/sh
# git for a lab whose host is recognised by an https address: harness/hosts.mjs rewrites that address to a folder, and git would
# show the folder. Here the remotes are listed as they are written down; everything else is git's own.
case " $* " in *" remote -v "* | *" remote --verbose "* | *" remote get-url "* | *" ls-remote --get-url "*) export GIT_CONFIG_GLOBAL=/dev/null ;; esac
exec /usr/bin/git "$@"
