# How the two servers are compared

Written 2026-12-23, before any comparison was run. Changes after the first run are listed at the end.

Both servers run on the same Mac, one at a time, with the same web client files, the same project
folder, an equal copy of the same database, a fake `claude` that prints the same lines at the same
pace, and telemetry off. Nothing else heavy runs. The order alternates (A B, B A, ...) so drift hits both.

| Measure | How | Repeats |
|---|---|---|
| Start | process start to the first 200 from `/.well-known/t3/environment` | 10 |
| Memory | physical footprint (`footprint -p`) 60 s after start, and 30 s after the load below | 5 |
| CPU while idle | CPU seconds used over 60 s with one web client connected | 5 |
| Static files | the client's largest script, 32 connections, 10 s | 5 |
| Small request | `server.getSettings`, one at a time, 2,000 calls: p50, p99 | 5 |
| Many clients | `server.getSettings`, 32 sockets, 200 calls each: calls per second, p99 | 5 |
| Thread list | `orchestration.subscribeShell` to the end of the snapshot, 1,000 threads | 10 |
| Open a thread | `orchestration.subscribeThread` to the end of the snapshot, 2,000 items | 10 |
| A turn | send a message; 2,000 text pieces 1 ms apart: time to finished, delay of each piece p50 and p99, CPU seconds | 5 |
| Size | installed bytes of the server, without the web client | 1 |

Reported: the median and the range of the repeats, for both. A measure where the Blood server answers
with less than the original does (a missing field, a skipped step) is reported as not comparable, not as a win.

## Changes

2026-12-23, after trying the script but before any run that counts:
- The original is measured twice: as shipped, and with `T3CODE_TRACE_MIN_LEVEL=None` ("quiet"), so its trace log cannot be mistaken for the language.
- The text of the measured turn has a paragraph break every ten pieces, because both servers send text on by the paragraph.
- Opening a thread is measured with the plain request and with the options the web client sends.
- Memory 30 s after the load, and the 60 s of idling, are taken with one client connected and the thread list open.
- The database is the same 33 MB file for every run: 1,000 threads, one of them with 1,000 commands and 1,000 messages.

2026-12-27, before the counted run (build f8a60add, 5 rounds, 60 s idle):
- The earlier two rounds were trials of an older build; they are kept apart in results-trial.json and not counted.
- An iOS simulator of another session runs on the Mac (about 2 of 12 cores). The load of everything else is written down every 10 s; a round in
  which the Mac was less than half idle while nothing was measured hard (the idle minute) is thrown away whole, for all servers, and run again.

2026-12-27, after the counted run: rounds 1 and 2 were thrown away by the rule above (idle minutes at 50 % and 49 %; another session was building).
They are kept in results-noisy.json. Two new rounds took their place.

2026-12-28, before the counted run of the merged build (023fcbfb: desktop app, Linux, voice, phone and keep-awake changes): the same method and the
same rule for noisy rounds. The numbers of f8a60add are kept in results-f8a60add.json.

2026-12-28, later: the final build is 8189b54a (fast worktree checkout, off by default, and a wait in `src/effects.blood` that now hears the stop).
The counted run was repeated on it with the same method, 5 rounds, none thrown away; the load was looked at now and then (2 to 3 of 12), not every 10 s.
The numbers of 023fcbfb are kept in results-023fcbfb.json, those of the final build on Linux in linux-8189b54a.txt. `node harness/worktrees.mjs LAB REPOSITORY` measures the checkouts; its "off" times swing by a factor of three.

2026-12-28, last: the final build is 674238d9 (scopes on Linux, older databases, extra certificates, Claude's resets). The counted run was repeated on the Mac with the same method,
5 rounds, 60 s idle. The numbers of 8189b54a are kept in results-8189b54a.json. On Linux it was not repeated.
After three whole rounds of it a clean-up of mine took the lab down in the fourth. That round was thrown away and rounds 4 and 5 were run anew right after.
