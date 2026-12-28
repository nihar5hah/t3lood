// Runs the comparison BENCH.md describes and writes every number it took to run/labs/bench/results.json.
//   node harness/bench.mjs seed                 1,000 threads and one thread with 2,000 items, made by the original
//   node harness/bench.mjs run [ROUNDS] [IDLE]  rounds of both servers, one at a time (default 5 rounds, 60 s idle)
//   node harness/bench.mjs show                 medians and ranges
// LAB=NAME PORT=N choose the lab (bench) and the port of its original server (14898); Blood takes the next one.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, labs, session } from "./t3.mjs";
const here = dirname(fileURLToPath(import.meta.url)), LAB = process.env.LAB ?? "bench", L = `${labs}/${LAB}`, seed = `${L}/seed.sqlite`, port = Number(process.env.PORT ?? 14898), ports = { orig: port, blood: port + 1 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => performance.timeOrigin + performance.now();
const pick = (xs, p) => { const s = xs.toSorted((a, b) => a - b), n = s.length; return p === 0.5 && n % 2 === 0 ? (s[n / 2 - 1] + s[n / 2]) / 2 : s[Math.min(n - 1, Math.floor(n * p))]; };
const lab = (...a) => execFileSync("sh", [join(here, "lab.sh"), LAB, ...a], { stdio: "ignore", env: { ...process.env, LAB_ENV: quiet ? "T3CODE_TRACE_MIN_LEVEL=None" : "" } });
// "quiet" is the original with its own trace log turned off, which the shipped one keeps on.
let quiet = false;
const pid = (w) => Number(readFileSync(`${L}/${w}.pid`, "utf8"));
const sel = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, by = { createdBy: "user", creationSource: "web" };
// What the web client asks for when it opens a thread.
const web = Object.fromEntries(["requestCompletionMarker", "acceptBoundedSnapshot", "acceptDeferredWork", "acceptDeferredTurns", "acceptCompactTurnItems", "acceptDedupedBodies", "acceptCompactIds", "acceptTextDeltas", "acceptCompactItemBodies", "acceptPrunedOffWindowMessages", "acceptHistoryGap"].map((k) => [k, true]));

// Milliseconds from the server's log being made (its last step before the server itself) to the first answer.
async function start(w) {
  rmSync(`${L}/${w}.log`, { force: true }); lab(w, String(ports[w]));
  for (;;) { try { if ((await fetch(`http://127.0.0.1:${ports[w]}/.well-known/t3/environment`)).status === 200) break; } catch {} await sleep(1); }
  return now() - statSync(`${L}/${w}.log`).birthtimeMs;
}
async function stop(w) { const p = pid(w); lab("stop", w); for (let i = 0; i < 1500; i++) { try { process.kill(p, 0); } catch { return; } await sleep(20); } throw new Error(`${w} did not stop`); }
// Both servers begin each round with the same database.
function fresh(w) { for (const x of ["", "-wal", "-shm"]) rmSync(`${L}/${w}/userdata/statev2.sqlite${x}`, { force: true }); mkdirSync(`${L}/${w}/userdata`, { recursive: true }); copyFileSync(seed, `${L}/${w}/userdata/statev2.sqlite`); }
// Linux's `ps` counts whole seconds only; /proc has hundredths.
const cpu = (w) => { if (process.platform === "linux") { const f = readFileSync(`/proc/${pid(w)}/stat`, "utf8").split(") ")[1].split(" "); return (Number(f[11]) + Number(f[12])) / 100; } const t = execFileSync("ps", ["-o", "cputime=", "-p", String(pid(w))], { encoding: "utf8" }).trim().split(":").map(Number); return t.reduce((a, x) => a * 60 + x, 0); };
function memory(w) { const m = spawnSync("footprint", ["-p", String(pid(w))], { encoding: "utf8" }).stdout.match(/Footprint: ([\d.]+) (KB|MB|GB)/); return Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]]; }
async function first(s, tag, payload, last) {
  const t = now(); let bytes = 0, h; const count = (e) => (bytes += e.data.length); s.ws.addEventListener("message", count);
  await new Promise((ok) => (h = s.stream(tag, payload, (v) => { if (last(v)) ok(); }))); const ms = now() - t; s.ws.removeEventListener("message", count); h.stop(); await h.done; return { ms, bytes };
}
async function turn(w, s, project) {
  const threadId = randomUUID(), pieces = [], got = []; let done, text = {}; const finished = new Promise((r) => (done = r));
  await s.call("orchestration.dispatchCommand", { type: "thread.create", commandId: randomUUID(), ...by, threadId, projectId: project, title: "Flood", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null });
  // A piece has arrived when its time shows up in anything the thread sends for the first time.
  let most = 0, n = 0; const begin = now(), before = cpu(w);
  const h = s.stream("orchestration.subscribeThread", { threadId, ...web }, (v) => {
    n++; const at = now(); for (const m of JSON.stringify(v).matchAll(/(\d{13}\.\d\d)/g)) { const t = Number(m[1]); if (t > most) { most = t; got.push(at - t); } }
    if (v.event?.type?.startsWith("run.") && ["completed", "failed"].includes(v.event.payload?.status)) done(v.event.payload.status);
  });
  await s.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: randomUUID(), ...by, threadId, messageId: randomUUID(), text: "flood 2000", attachments: [], dispatchMode: { type: "start_immediately" } });
  const status = await Promise.race([finished, sleep(60000).then(() => "TIMEOUT")]), ms = now() - begin; await sleep(500); h.stop();
  return { status, ms, pieces: got.length, values: n, p50: pick(got, 0.5), p99: pick(got, 0.99), cpu: cpu(w) - before };
}
async function round(name, idle) {
  const w = name === "quiet" ? "orig" : name, r = { which: name }; quiet = name === "quiet"; fresh(w); r.start = await start(w);
  const { base, cookie } = await session(LAB, w), s = await connect(LAB, w); let project, big;
  s.stream("orchestration.subscribeShell", {}, (v) => { if (v.snapshot) { project ??= v.snapshot.projects[0].id; big ??= v.snapshot.threads.find((t) => t.title === "Big").id; } });
  await sleep(2000); const c = cpu(w); await sleep(idle * 1000); r.idleCpu = cpu(w) - c; r.memoryIdle = memory(w);
  // Static files: the largest script of the client, as a browser asks for it.
  const files = execFileSync("sh", ["-c", `cd "${labs}/../../ref/app/apps/server/dist/client/assets" && ls -S *.js | head -1`], { encoding: "utf8" }).trim();
  const ab = spawnSync("ab", ["-q", "-k", "-c", "32", "-t", "10", "-n", "1000000", "-H", "Accept-Encoding: gzip, deflate, br, zstd", `${base}/assets/${files}`], { encoding: "utf8" }).stdout;
  r.static = Number(ab.match(/Requests per second:\s+([\d.]+)/)[1]); r.staticFailed = Number(ab.match(/Failed requests:\s+(\d+)/)[1]); r.staticBytes = Number(ab.match(/Document Length:\s+(\d+)/)[1]);
  const one = []; for (let i = 0; i < 2000; i++) { const t = now(); const e = await s.call("server.getSettings"); one.push(now() - t); if (e._tag !== "Success") throw new Error(JSON.stringify(e)); if (!i) r.settingsBytes = JSON.stringify(e.value).length; }
  r.smallP50 = pick(one, 0.5); r.smallP99 = pick(one, 0.99);
  const many = await Promise.all(Array.from({ length: 32 }, () => connect(LAB, w))), each = [], t = now();
  await Promise.all(many.map((m) => Promise.all(Array.from({ length: 200 }, async () => { const t = now(); await m.call("server.getSettings"); each.push(now() - t); }))));
  r.manyRate = 6400 / ((now() - t) / 1000); r.manyP99 = pick(each, 0.99); many.forEach((m) => m.close());
  r.list = []; r.open = []; r.openWeb = [];
  for (let i = 0; i < 2; i++) {
    r.list.push(await first(s, "orchestration.subscribeShell", {}, (v) => v.snapshot));
    r.open.push(await first(s, "orchestration.subscribeThread", { threadId: big }, (v) => v.snapshot || v.kind === "snapshot"));
    r.openWeb.push(await first(s, "orchestration.subscribeThread", { threadId: big, ...web }, (v) => v.snapshot || v.kind === "snapshot"));
  }
  r.turn = await turn(w, s, project);
  await sleep(idle * 500); r.memoryAfter = memory(w); s.close(); await stop(w); return r;
}
const verb = process.argv[2], out = `${L}/results.json`;
if (verb === "seed") {
  await start("orig"); const s = await connect(LAB, "orig"), project = randomUUID(), thread = async (title) => { const threadId = randomUUID(); const e = await s.call("orchestration.dispatchCommand", { type: "thread.create", commandId: randomUUID(), ...by, threadId, projectId: project, title, modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null }); if (e._tag !== "Success") throw new Error(JSON.stringify(e)); return threadId; };
  await s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: project, title: "proj", workspaceRoot: `${L}/proj` });
  for (let i = 0; i < 999; i++) await thread(`Thread ${i}`);
  const big = await thread("Big"); let done; const over = new Promise((r) => (done = r));
  s.stream("orchestration.subscribeThread", { threadId: big, ...web }, (v) => { if (v.event?.type?.startsWith("run.") && ["completed", "failed"].includes(v.event.payload?.status)) done(v.event.payload.status); });
  await s.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: randomUUID(), ...by, threadId: big, messageId: randomUUID(), text: "many 1000", attachments: [], dispatchMode: { type: "start_immediately" } });
  console.log("big thread:", await over); await sleep(3000); s.close(); await stop("orig");
  rmSync(seed, { force: true }); execFileSync("sqlite3", [`${L}/orig/userdata/statev2.sqlite`, `vacuum into '${seed}'`]); console.log("seed", statSync(seed).size);
} else if (verb === "run") {
  const rounds = Number(process.argv[3] ?? 5), idle = Number(process.argv[4] ?? 60), all = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];
  for (let i = 0; i < rounds; i++) for (const name of i % 2 ? ["blood", "quiet", "orig"] : ["orig", "quiet", "blood"]) {
    const r = await round(name, idle), w = name === "quiet" ? "orig" : name; r.starts = [r.start]; { fresh(w); r.starts.push(await start(w)); await stop(w); }
    all.push(r); writeFileSync(out, JSON.stringify(all, null, 1)); console.log(JSON.stringify(r));
  }
} else if (verb === "show") {
  const all = JSON.parse(readFileSync(out, "utf8")), get = { "start ms": (r) => r.starts, "memory idle MB": (r) => r.memoryIdle, "memory after MB": (r) => r.memoryAfter, "idle CPU s": (r) => r.idleCpu, "static req/s": (r) => r.static, "small p50 ms": (r) => r.smallP50, "small p99 ms": (r) => r.smallP99, "32 sockets calls/s": (r) => r.manyRate, "32 sockets p99 ms": (r) => r.manyP99, "thread list ms": (r) => r.list.map((x) => x.ms), "thread list bytes": (r) => r.list.map((x) => x.bytes), "open thread ms": (r) => r.open.map((x) => x.ms), "open thread bytes": (r) => r.open.map((x) => x.bytes), "open (web) ms": (r) => r.openWeb.map((x) => x.ms), "open (web) bytes": (r) => r.openWeb.map((x) => x.bytes), "turn ms": (r) => r.turn.ms, "turn piece p50 ms": (r) => r.turn.p50, "turn piece p99 ms": (r) => r.turn.p99, "turn CPU s": (r) => r.turn.cpu };
  for (const [k, f] of Object.entries(get)) console.log(k.padEnd(22), ...["orig", "quiet", "blood"].map((w) => { const x = all.filter((r) => r.which === w).flatMap(f); if (!x.length) return ''; return `${w} ${pick(x, 0.5)?.toFixed(2)} (${Math.min(...x).toFixed(2)}–${Math.max(...x).toFixed(2)}, n=${x.length})`.padEnd(50); }));
}
process.exit(0);
