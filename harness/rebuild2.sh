#!/bin/sh
# Builds the server and restarts it in both labs of a pair: harness/rebuild2.sh
cd "$(dirname "$0")/.." && harness/rebuild.sh peers && harness/lab.sh peers2 stop blood && sleep 1 && harness/lab.sh peers2 blood 14961 && sleep 1
