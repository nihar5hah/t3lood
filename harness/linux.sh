#!/bin/sh
# Makes a throwaway Linux machine fit for the labs: sudo sh harness/linux.sh USER      (never on a machine you work on)
# USER, who runs them, gets no network but this machine's own: that is what lab.sb does on a Mac. The Mac's tools the scripts
# call become small stand-ins. Build and fetch packages before. The scripts expect the folders of lab.sh's W at the same paths.
set -e
nft -f - <<N
table inet lab {}
delete table inet lab
table inet lab {
  chain out { type filter hook output priority 0; oif lo accept; ct state established,related accept; meta skuid $(id -u "$1") reject; }
}
N
mkdir -p /private; [ -e /private/tmp ] || ln -s /tmp /private/tmp
cat > /usr/bin/sandbox-exec <<'S'
#!/bin/sh
# Only drops the profile.
while [ $# -gt 0 ]; do case $1 in -p|-f|-n|-D) shift 2 ;; *) break ;; esac; done
exec "$@"
S
cat > /usr/local/bin/footprint <<'S'
#!/bin/sh
# What only this process holds and has written, or has in swap.
awk '/^(Private_Dirty|SwapPss):/ { n += $2 } END { print "Footprint: " n " KB" }' /proc/$2/smaps_rollup
S
cat > /usr/local/bin/ps <<'S'
#!/bin/sh
# -M lists threads, and cputime= has hundredths.
case "$1 $2" in
  -M*) shift; [ "$1" = -p ] && shift; exec /usr/bin/ps -L -p "$1" ;;
  "-o cputime=") awk '{ sub(/.*\) /, ""); print "0:" ($12 + $13) / 100 }' /proc/$4/stat ;;
  *) exec /usr/bin/ps "$@" ;;
esac
S
chmod +x /usr/bin/sandbox-exec /usr/local/bin/footprint /usr/local/bin/ps
