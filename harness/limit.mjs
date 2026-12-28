// Everything at once that holds a thread of the server, and small requests all the while:
//   node harness/limit.mjs LAB setup                    before the servers start: an agent of a few MB and a Git that takes as long as asked
//   node harness/limit.mjs LAB orig|blood [AGENTS] [SLOW] [TERMINALS] [SOCKETS]
// AGENTS agents at work that never end, TERMINALS shells, SOCKETS clients with their subscriptions; then SLOW Git requests, 40 clones, 150 uploads
// a byte at a time and 150 agents' tools that wait, all in the same moment. A small RPC and a small page must go on being answered,
// and once Git is quick again and the agents are stopped, everything asked has to come to its end.
import { connect, labs } from "./t3.mjs"; import { use, world } from "./runs.mjs"; import { agent } from "./tool.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { randomUUID as uuid } from "node:crypto"; import net from "node:net";
const [lab, which, nAgents = "250", nSlow = "300", nTerms = "60", nSockets = "300"] = process.argv.slice(2), L = `${labs}/${lab}`, SLOW = `${L}/slow`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await f()) return true; return false; };
if (which === "setup") {
  mkdirSync(`${L}/bin`, { recursive: true });
  writeFileSync(`${L}/bin/hanger`, String.raw`#!/usr/bin/perl
use JSON::PP; $| = 1; my %open;
if ("@ARGV" =~ /--version/) { print "hanger 1.0.0\n"; exit }
sub out { print encode_json({ jsonrpc => "2.0", @_ }), "\n" }
while (<STDIN>) {
  my $m = eval { decode_json($_) } or next; my ($id, $how, $p) = @$m{qw(id method params)}; next unless $how;
  if ($how eq "initialize") { out(id => $id, result => { protocolVersion => 1, agentCapabilities => { loadSession => JSON::PP::true }, authMethods => [] }) }
  elsif ($how eq "session/new") { out(id => $id, result => { sessionId => "s$$" }) }
  elsif ($how eq "session/prompt") {
    my $say = join " ", map { $_->{text} // "" } @{ $p->{prompt} };
    out(method => "session/update", params => { sessionId => $p->{sessionId}, update => { sessionUpdate => "agent_message_chunk", content => { type => "text", text => "Working" } } });
    if ($say =~ /\bhang\b/) { $open{ $p->{sessionId} } = $id } else { out(id => $id, result => { stopReason => "end_turn" }) }
  }
  elsif ($how eq "session/cancel") { my $o = delete $open{ $p->{sessionId} }; out(id => $o, result => { stopReason => "cancelled" }) if defined $o }
  elsif (defined $id) { out(id => $id, result => {}) }
}
`); chmodSync(`${L}/bin/hanger`, 0o755);
  // Slow only while $L/slow is there, and only for what reads a whole repository or fetches one.
  writeFileSync(`${L}/bin/git`, `#!/bin/sh\ncase " $* " in *" for-each-ref "*|*" clone "*) i=0; while [ -e "${SLOW}" ] && [ $i -lt 400 ]; do /bin/sleep 0.25; i=$((i+1)); done;; esac\nexec /usr/bin/git "$@"\n`); chmodSync(`${L}/bin/git`, 0o755);
  for (const w of ["orig", "blood"]) {
    const f = `${L}/${w}/userdata/settings.json`; mkdirSync(`${L}/${w}/userdata`, { recursive: true }); const old = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
    writeFileSync(f, JSON.stringify({ ...old, providerInstances: { ...old.providerInstances, hanger: { driver: "acpRegistry", displayName: "Hanger", enabled: true, config: { source: "local", agentId: "", commandPath: `${L}/bin/hanger`, commandArgs: ["acp"] } } } }, null, 2));
  }
  process.exit(0);
}
let bad = 0; const check = (what, ok, more = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${which}: ${what}${more ? ` (${more})` : ""}`); };
rmSync(SLOW, { force: true });
const pid = readFileSync(`${L}/${which}.pid`, "utf8").trim(), threads = () => execFileSync("ps", ["-M", "-p", pid], { encoding: "utf8" }).trim().split("\n").length - 1, memory = () => execFileSync("footprint", ["-p", pid], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).match(/Footprint: ([\d.]+ \w+)/)?.[1];
use({ instanceId: "hanger", model: "default" });
const w = await world(lab, which), s = w.s, http = (path) => fetch(s.base + path, { headers: { cookie: s.cookie, connection: "close" }, signal: AbortSignal.timeout(60000) }).then((r) => r.status, (e) => e.cause?.code ?? e.name);
const tool = await agent(lab, which); await tool.rpc("ping", {});

// The small requests: each kind asked four times a second, whether or not the last one came back.
const seen = {}; let stage = "at rest", probing = true; const eye = await connect(lab, which), asked = new Map();
const probe = (kind, f) => { const t = performance.now(), at = stage, p = f().then((r) => { const ms = performance.now() - t, k = (seen[at] ??= {})[kind] ??= { n: 0, worst: 0, bad: [] }; k.n++; k.worst = Math.max(k.worst, ms); if (r !== true) k.bad.push(r); asked.delete(p); }); asked.set(p, { kind, at, t }); };
const late = (p) => Promise.race([p, sleep(60000).then(() => "no answer in 60 s")]);
const ticking = (async () => { while (probing) {
  probe("RPC", () => late(eye.call("server.getSettings")).then((e) => e._tag === "Success" || JSON.stringify(e).slice(0, 80)));
  probe("page", () => http("/.well-known/t3/environment").then((r) => r === 200 || r));
  await sleep(250);
} })();
// One that still waits counts with the time it has waited.
const report = (at) => { const all = structuredClone(seen[at] ?? {}); for (const x of asked.values()) if (x.at === at) { const k = all[x.kind] ??= { n: 0, worst: 0, bad: [] }; k.worst = Math.max(k.worst, performance.now() - x.t); } const one = (k) => `${k} ${all[k]?.n ?? 0} answered, slowest ${Math.round(all[k]?.worst ?? -1)} ms${all[k]?.bad.length ? `, ${all[k].bad.length} BAD ${JSON.stringify(all[k].bad.slice(0, 2))}` : ""}`; return [Object.values(all).every((k) => !k.bad.length && k.worst < 3000) && all.RPC?.n > 0 && all.page?.n > 0, `${one("RPC")}; ${one("page")}; ${threads()} threads, ${memory()}`]; };
const phase = async (name) => { stage = name; await sleep(600); };
await sleep(2000); console.log(`     at rest: ${report("at rest")[1]}`);

const tally = (ts) => { const all = {}; for (const { s: x } of w.rows(`select json_extract(payload_json,'$.status') s from orchestration_v2_projection_runs where thread_id in (${ts.map(() => "?").join(",")})`, ...ts)) all[x] = (all[x] ?? 0) + 1; return all; };
await phase("agents"); const ts = []; for (let i = 0; i < Number(nAgents); i++) ts.push(await w.thread());
let t0 = Date.now(); await Promise.all(ts.map((t) => w.send(t, "hang")));
{ let last = -1, same = 0; await until(() => { const r = tally(ts).running ?? 0; same = r === last ? same + 1 : 0; last = r; return r === ts.length || (r > 0 && same > 40); }, 240000); }
const living = tally(ts).running ?? 0; check(`${nAgents} threads are given work that never ends`, living > 0 && report("agents")[0], `${living} at work after ${((Date.now() - t0) / 1000).toFixed(1)} s; ${report("agents")[1]}`);

await phase("terminals and sockets"); const terms = [], clients = [];
for (let i = 0; i < Number(nTerms); i++) { const t = { threadId: uuid(), terminalId: "term-1", text: "" }; terms.push(t); s.stream("terminal.attach", { threadId: t.threadId, terminalId: t.terminalId, cwd: `${L}/proj`, cols: 80, rows: 24 }, (v) => { t.text += v.data ?? v.snapshot?.history ?? ""; }); }
for (let i = 0; i < Number(nSockets); i += 20) clients.push(...await Promise.all(Array.from({ length: Math.min(20, Number(nSockets) - i) }, async () => { const c = await connect(lab, which); c.stream("orchestration.subscribeShell", {}, () => { c.got = true; }); c.stream("subscribeServerConfig", {}, () => {}); c.stream("subscribeVcsStatus", { cwd: `${L}/proj` }, () => {}); return c; })));
const up = await until(() => terms.every((t) => t.text) && clients.every((c) => c.got), 90000);
check(`${nTerms} terminals and ${nSockets} sockets`, up && report(stage)[0], `${terms.filter((t) => t.text).length} prompts, ${clients.filter((c) => c.got).length} snapshots; ${report(stage)[1]}`);

await phase("everything"); writeFileSync(SLOW, ""); const done = { git: 0, clone: 0, upload: 0, wait: 0 }, odd = [];
const note = (k, ok, what) => { done[k]++; if (!ok) odd.push(`${k}: ${JSON.stringify(what)?.slice(0, 160)}`); };
const git = Array.from({ length: Number(nSlow) }, (_, i) => clients[i % clients.length].call(i % 2 ? "vcs.listRefs" : "review.getDiffPreview", i % 2 ? { cwd: `${L}/proj`, limit: 1 + i % 200 } : { cwd: `${L}/proj` }).then((e) => note("git", true, e)));
const folders = `${L}/${which}/clones-${Date.now()}`; mkdirSync(folders, { recursive: true });
const cloned = Array.from({ length: 40 }, (_, i) => { const id = uuid(); return s.call("projectClone.start", { projectId: id, title: `c${i}`, createdAt: new Date().toISOString(), remoteUrl: "git@github.com:acme/widgets.git", destinationPath: `${folders}/${i}` }).then((e) => { if (e._tag !== "Success") odd.push(`clone: ${JSON.stringify(e).slice(0, 200)}`); return id; }); });
const { host, port } = new URL(s.base); let trickle = true, links = [];
for (let i = 0; i < 75; i++) links.push(clients[i % clients.length].call("attachments.createUploadUrl", { type: "file", name: `${i}.bin`, mimeType: "application/octet-stream", sizeBytes: 400 }).then((e) => e.value?.relativeUrl));
const send = (path, n) => new Promise((r) => { let got = "", left = n; const c = net.connect(Number(port), "127.0.0.1", async () => { c.write(`POST ${path} HTTP/1.1\r\nHost: ${host}\r\nCookie: ${s.cookie}\r\nContent-Type: application/octet-stream\r\nContent-Length: ${n}\r\nConnection: close\r\n\r\n`); while (left > 0 && !c.destroyed) { const k = trickle ? 1 : left; c.write("x".repeat(k)); left -= k; await sleep(500); } }); c.on("data", (d) => { got += d; }); c.on("error", () => {}); c.on("close", () => r(Number(got.split(" ")[1]) || 0)); });
const uploads = [...Array.from({ length: 75 }, () => send("/api/auth/browser-session", 400)), ...links.map((l) => l.then((p) => send(p, 400)))].map((p) => p.then((r) => note("upload", r > 0, r)));
const busy = ts.filter((t) => w.runs(t).at(-1)?.status === "running"), waits = Array.from({ length: 150 }, (_, i) => tool.tool("t3_thread_wait", { threadId: busy[i % busy.length], timeoutMs: 45000 }).then((r) => note("wait", !r.error, r), (e) => note("wait", false, String(e))));
await sleep(20000); check("small requests go on while all of it hangs", report("everything")[0], report("everything")[1]);
{ let slowest = 0; for (const t of terms.slice(0, 20)) { const mark = `m${uuid().slice(0, 6)}`, from = performance.now(); void s.call("terminal.write", { threadId: t.threadId, terminalId: t.terminalId, data: `echo ${mark}\n` }); await until(() => t.text.includes(mark), 10000); slowest = Math.max(slowest, performance.now() - from); } check("a terminal answers meanwhile", slowest < 5000, `slowest ${Math.round(slowest)} ms`); }
{ const from = Date.now(), alive = busy[0]; await w.cmd("run.interrupt", { threadId: alive, runId: w.runs(alive).at(-1).id }); const ok = await until(() => w.runs(alive).at(-1).status === "interrupted", 20000); check("an agent at work is stopped meanwhile", ok, `${Date.now() - from} ms`); }

await phase("the end"); rmSync(SLOW, { force: true }); trickle = false; t0 = Date.now();
const all = Promise.all([...git, ...uploads, ...waits]).then(() => true);
check("what was asked is answered", await Promise.race([all, sleep(180000).then(() => false)]), `${JSON.stringify(done)} after ${((Date.now() - t0) / 1000).toFixed(1)} s${odd.length ? `; ${odd.length} odd, as ${[...new Set(odd)].slice(0, 3).join(" | ")}` : ""}`);
const ids = await Promise.all(cloned), left = () => ids.filter((x) => { const f = `${folders}/${ids.indexOf(x)}/.git/HEAD`; return !existsSync(f); }).length; check("the clones end", await until(() => left() === 0, 120000), `${left()} left`);
const stopped = new Set(), over = () => tally(ts), quiet = await until(async () => { for (const t of ts) { const r = w.runs(t).at(-1); if (r?.status === "running" && !stopped.has(t)) { stopped.add(t); void w.cmd("run.interrupt", { threadId: t, runId: r.id }); } } return (over().interrupted ?? 0) === ts.length; }, 300000);
check("every agent had its turn and ends when it is stopped", quiet, JSON.stringify(over()));
check("nothing is left to do", await until(() => w.rows("select count(*) n from orchestration_v2_effect_outbox where status in ('pending','running')")[0].n === 0, 900000), "keeping the files of so many runs in one checkout takes minutes");
check("small requests go on to the end", report("the end")[0], report("the end")[1]);
probing = false; await ticking; await Promise.race([Promise.all(asked.keys()), sleep(61000)]);
await Promise.all(terms.map((t) => s.call("terminal.close", { threadId: t.threadId }))); clients.forEach((c) => c.close());
process.exit(bad ? 1 : 0);
