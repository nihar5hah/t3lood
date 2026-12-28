# Building Transfusion

This server speaks the original T3 Code server's exact wire protocol and uses its exact database, so
the original web client runs on it unchanged. Parity means: the same request gives the same answer.
The original is the specification. Never guess a shape: read it in the source or record it.

## Where things are

`W` is a folder you choose. Copy `harness/lab.env.example` to `harness/lab.env` and name it there, with your Node.
Put the original's source at the matching tag in `$W/ref/t3code`, and its unpacked release in `$W/ref/app/apps/server`.

| | |
|---|---|
| Original source | `$W/ref/t3code` (`apps/server/src`, `packages/contracts/src`, `packages/shared/src`, `packages/client-runtime/src`, `apps/web/src`) |
| Original, built and runnable | `$W/ref/app` |
| Blood's own source, with tests as examples | `$W/ref/blood` (`std/`, `pkg/`) |
| Blood guides | `~/.blood/default/share/skill/SKILL.md`, `references/{language,traps,errors}.md`, `examples/*.blood`, and `blood guide <topic>` |
| Method list and payload schemas | `packages/contracts/src/rpc.ts` (`WS_METHODS`, `WsRpcGroup`), `orchestrationV2.ts` (`ORCHESTRATION_V2_WS_METHODS`), `environmentHttp.ts` |
| Where the original handles each method | `apps/server/src/ws.ts` (`grep -n "WS_METHODS.vcsPull"`), `apps/server/src/http.ts` |

These are read-only. Large files (`ws.ts`, `Orchestrator.ts`, `ClaudeAdapter.ts`) are thousands of
lines: grep, then read ranges. Pipe long output through `head -c`.

## The shape of the server

A request takes a thread while it is answered, a socket none; 48 shared workers for quick RPC requests, others for those
that wait for a program (`src/server.blood`). A waiting task keeps its thread, and the runtime has 1022 (`threads.c`):
whatever holds threads for long goes through its share (`t3.jobs.share`), or the server stands still for everybody.
`node harness/limit.mjs` tries that. `src/app.blood` checks the
method's scope, then asks each module in turn. A module is one namespace, `t3.<name>`, with:

- `rpc(c, p) -> Reply`: `match c.tag`. `p` is a `std.json.Cursor` on the payload. `.Unknown` for tags
  that are not yours. `.Ok(bytes)` is success with JSON, `.Done` is success without a value,
  `.Fail(bytes)` a tagged error (`t3.rpc.failed(tag, message)`), `.Stream` a stream left open.
- `http(req) -> Option<Response>`: `None` for paths that are not yours. Start with
  `t3.auth.require(req, scope)` unless the original serves the path without a session.
- `background(kind, arg) -> bool`: a job started with `t3.jobs.Jobs.start(kind, arg)`. Prefix kinds with your module's name.
- `start()` once at startup, `tick(now)` once a second (never block in it).

Big modules split into more files. Extra files take their own namespace (`t3.vcs_status`) or share the module's.

Shared services, all in `needs { t3.World }` (put that on any function that touches the outside):

- `t3.store.Store`: `Store.reader()` for queries, `t3.store.tx { db => .. }` for writes (one writer at a
  time: do no slow work inside), `int`, `text`, `json_rows`. SQLite does JSON well: build responses in
  SQL with `json_object`, `json_group_array`, `json_extract` and `json_patch` where that is shorter.
- `t3.json`: writes JSON into `Bytes`. `std.json.Cursor` reads it: `field`, `opt_field`, `str_or`, `as_str`, `next_elem`, `next_field`, `raw`.
- `t3.hub.Hub`: open streams. `t3.rpc.stream(c, topic, first)` opens one; `Hub.publish(topic, seq, value)`
  reaches every subscriber. When live values must not overtake a snapshot: `Hub.hold`, build the
  snapshot, `Hub.release(slot, rid, first, after)`. `Hub.subs(prefix)` lists subscribers when each needs its own encoding.
- `t3.jobs.Jobs`: background jobs, and named mailboxes to talk to them.
- `t3.memory.Memory`: shared in-memory key/value and counters. Use it before inventing a service.
- `t3.child`: long-lived child processes with pipes. For run-and-return commands use `std.sys.Process.run`
  with `std.sys.command(..)`, always with a timeout. `pty` (package) for terminals.
- `t3.events.commit`: the only way to change orchestration state. To run a client command from the server (one a thread's owner could send, or an internal one), use `t3.commands.dispatch(v)`. `t3.adapter`: how runs talk to agents.
- `t3.core`: `Cfg.get()` (paths, environment), `now_ms`, `iso`, `parse_iso`, `uuid`, `query`.

Threads are the scarce resource: the pool has about 256. Sockets take 2 each (48 at most), RPC takes
32. Keep background jobs few and long-lived ones to 1 or 2 per real thing (a terminal, a session). Never poll in a tight loop.

**A wait must happen inside `std`, or the whole server stops.** The runtime runs one task per
processor and takes a processor back only from waits it knows: channels, mutexes, `Clock.sleep`,
`std.sys.Poll`, `Net`, `Fs`, `Process.run`. A task that waits in a system call of our own (`Libc.poll`,
`Libc.read` on a pipe, `kevent`, `ProcSys.wait` without WNOHANG) keeps its processor; a dozen of
them froze the server. Use `t3.child.ready`, `read`, `write` and `wait`.

**Ending.** On SIGTERM `Jobs.stop()` sends one empty message to every mailbox. A long-lived job must
return on an empty message, or when `Jobs.stopped()`. A stop takes about 3 seconds; if yours never ends, the next start fails.

`Hub` streams: 8 chunks may be on the wire; the client acks once per 4 (every chunk on `terminal:` topics). Only `Hub` counts them.

## Working

Work only in your own copy of the project, on the files you own. Edit a shared file (`app`, `world`,
`main`, `core`, `rpc`, `hub`, `jobs`, `package.blood`) only when you must, keep it to a few added
lines, and list it in your report: changes are merged by hand.

```sh
export PATH="$HOME/.blood/bin:$PATH"        # in every shell call; the directory resets too, so cd first
blood check 2>&1 | head -60                 # about a second; run it constantly
blood test 2>&1 | tail -20
blood build -o build/t3b 2>&1 | tail -5
```

`harness/lab.sh LAB orig PORT` and `harness/lab.sh LAB blood PORT` start one isolated original and one
Blood server on a throwaway git repo (`$W/run/labs/LAB/{home,proj,orig,blood}`); `harness/lab.sh LAB stop blood`
then start again after a build; `harness/lab.sh LAB down` stops both. Use the lab name and ports you were given.

`node harness/t3.mjs LAB diff TAG '{"payload":1}'` calls both servers and prints both answers; also
`LAB orig stream TAG '{}' 2000`, `LAB blood call TAG '{}'`, `LAB blood get /path`. `import { connect }` from it for scripts.
A payload the original cannot decode gets no answer at all there, so a timeout usually means a wrong payload.
Set `T3_CHECK=1` and it also validates every answer, value and error with the original's own schemas
(`harness/valid.mjs`) and prints `REJECTED ...` for what the web client would refuse. Run it on every method you own.

Other tools: `harness/rebuild.sh LAB` (release build, then restarts that lab's Blood server; run with
`SYMBOLS=1` to see function names in `sample PID`), `harness/runs.mjs LAB diff SCENARIO` then
`harness/runs-sum.mjs LAB SCENARIO` (stored events of whole turns, compared), `harness/live.mjs` and
`harness/timeline.mjs` (what a client sees during a turn, and when), `harness/access.mjs`, `front.mjs`, `cli.mjs`, `store-*.mjs`.
**Agent tools.** `src/tools.blood` is the contract: `Caller`, `Answer`, `t3.tools.call`. A module's `tool(who, name, i)` carries
out its own tools; listing, access checks and argument checks are `t3.mcp`'s. `node harness/tool.mjs LAB orig|blood|diff TOOL '{}'`
calls a tool as an agent in a thread, `... orig list NAME` shows its definition.

**The outside world is made up.** Every request a lab server sends beyond this machine goes to `harness/net.mjs` instead (one per
lab, started by `lab.sh`): the original through `harness/net-hook.mjs`, Blood because `t3.web` and `t3.curl` follow `T3_LAB_NET`.
Always send HTTP through `t3.web.ask` or `t3.curl.fetch`; a request made another way escapes the lab (for a WebSocket or anything
else, call `t3.web.route(url)` for the address and pass its second value as the header `x-lab-host`). Add the service you need as
`harness/net/NAME.mjs`; the head of `net.mjs` says how. What each side asked for is in `$W/run/labs/LAB/net.orig.jsonl` and
`net.blood.jsonl`: compare them, and read the original's exact requests and GraphQL queries there.
The one way out is `T3_LAB_OPEN=huggingface.co,*.hf.co` in `LAB_ENV`, for downloads of real files from the hosts it names
(`harness/voice-real.mjs` shows the whole call, with the sandbox opened too).
GitHub is there already (`harness/net/github.mjs`): add your operations in `harness/net/github/PART.mjs`. `bin/gh` is
`harness/fake-gh.mjs` and only hands out the token. `harness/lab.sh LAB remote` (before the servers start) gives the lab's
repository the remote `git@github.com:acme/widgets.git`; `bin/ssh` serves it from `$W/run/labs/LAB/remotes`.
In Blood, talk to GitHub through `t3.forge` (`rest`, `graphql`, `token`).
Restart `net` after editing a site: `kill $(cat $W/run/labs/LAB/net.pid)`, delete `net.*.port` there, and start both servers again.

The real web client runs on a Blood lab server unchanged: `http://127.0.0.1:PORT`.
(`node` is the one `harness/lab.env` names.)

`$W/run/golden/boot.jsonl` is the real web client's recorded startup: every HTTP request and socket message, both directions.

## Rules

- Same field names, same order where it is free, same error `_tag`s, same defaults, same limits. An absent optional field stays absent; `null` only where the original sends `null`.
- The least code that is right. No layers, options or abstractions nobody uses. Reuse what is here first. Short doc comments that say what the code cannot.
- One test file per module for logic that can break (parsing, state machines, ordering). Tests use temporary directories under `/tmp/t3b-<module>-*` and clean up.
- Validate everything a client sends that reaches the file system, a command line or SQL. Bind SQL values. Never build a shell string from input; pass argument lists. Keep paths inside their root exactly where the original does.
- Mark a deliberate shortcut with `// ponytail: <what is limited>, <when to lift it>`.
- Never print or store secrets. Never touch `~/.t3`, the user's `~/.claude*`, `~/.codex*`, or any server you did not start. Never use a real account, open a real pull request, or send anything off this machine. Fake the CLI or the HTTP service instead.
- No git commits, no pushes. Stop every process you start, by its pid. Never `pkill` or `killall` by name: other agents and the user run the same programs.
- Labs only reach stand-ins: `$W/run/labs/LAB/bin` is first on PATH and Homebrew is not on it. Never run a real installer, download a tool or a model, or start a real `claude`, `codex`, `gh` or `cloudflared`. Made-up hosts end in `.invalid` or are `127.0.0.1`. Use only your own lab and your own ports; the original server must not reach the network with your data either.
- Scratch files go in a folder with your lab's name (`/tmp/t3b-LAB/`), and you delete only that folder.
- Report honestly: what matches the original (and how you checked), what differs, what is missing.

## Blood, learned the hard way

- `let` is mutable; there is no `let mut`. Comments are `//` and `///` only. There are no imports: write `std.sync.Channel`. `Vec`, `Option`, `Result`, `Mutex`, `Shared`, `Atomic` resolve bare.
- `fn f(x: T) -> U needs { S } fails { E }`. `?` propagates, `??` supplies a default (`?? return x` works). `x catch { E { .. } => v }`; put a block in `try { .. } catch { .. }` to catch inside an expression.
- `try call()` gives `Result<T, E>` for exactly one failure type. For several: `let x: Option<T> = try call()`.
- Parameters are read borrows. Returning or storing one needs `.clone()` (never `.to_owned()`). So does a slice of a local that leaves the function. `Clone` is automatic: do not derive it.
- `let x: Option<str> = if ..` : annotate when branches are `Option.None`.
- Iterate and mutate by index when a closure complains that a `mut` argument is "not a place"; `retain` with a closure on a nested field is refused.
- A `fork { .. }` in a loop cannot borrow the loop's variables: send them through a `Channel` first (see `src/jobs.blood`).
- Linear values (`Fd`, `Channel`, `Task`) must be consumed on every path: `defer std.sync.Channel.release(move c)`. A `?` between creating and consuming one is refused; catch into a `Result`, consume, then `?`.
- In a layer, `defer` must call one plain, non-generic function; wrap generic calls. The same goes for generic constructors in `let` steps.
- `f(p, bump(mut p))` with a struct silently reads stale values: use two statements. Narrowing (`300.to_u8()`) truncates silently. Integer overflow traps.
- String helpers: `find`, `find_from`, `rfind`, `contains`, `starts_with`, `trim`, `std.text.split(s, sep)`, `std.text.parse_u64`, `std.text.from_utf8_lossy`, `std.text.ascii_lower_str`. `s.len` is bytes, `s.byte(i)`, `s[a..b]`. Slicing inside a UTF-8 character traps.
- `std.bytes.Bytes`: `new`, `push_str`, `push_bytes`, `push_byte`, `push_i64`, `push_hex`, `view_of()`, `len()`, `clear`, `consume`; `std.bytes.Bytes.into_str_lossy(move b)`.
- `std.sys.Clock.sleep(std.time.millis(10))`, `std.time.seconds(1)`.
- Look up signatures with `blood map --sig 'std.json.*'` or grep `pub fn` in `$W/ref/blood/std`. Read the `*_tests.blood` beside a file for usage. Compiler messages carry a hint; it is usually right.
- `std.Map` is not safe with hostile keys; `std.SecureMap` is.
