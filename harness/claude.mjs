// Compares the Claude adapter with the original's, event by event, with the fake CLI on both sides.
//   LAB=NAME PORT=NUMBER node harness/claude.mjs ... uses another lab than "claude" and another port than 14830
//   node harness/claude.mjs setup               installs the fake CLI and a copy of the original whose adapter logs its calls and events
//   node harness/claude.mjs record [NAME...]    runs scenarios on that copy and keeps what it logged in run/labs/claude/golden/NAME.jsonl
//   node harness/claude.mjs replay [NAME...]    gives build/claude-lab the same calls and shows where its events differ
//   node harness/claude.mjs build               builds build/claude-lab: the server's code with harness/claude_lab.blood as its entry
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./t3.mjs";
const here = dirname(fileURLToPath(import.meta.url)), W = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1], LAB = process.env.LAB ?? "claude", PORT = process.env.PORT ?? "14830";
const L = `${W}/run/labs/${LAB}`, G = `${L}/golden`, CAPTURE = `${L}/capture.jsonl`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SONNET = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };

// Each step: text sends a message; an object names what to do. `{wait: re}` waits for a logged line.
const one = (text, thread) => ({ thread, steps: [text] });
export const scenarios = {
  ...Object.fromEntries("hello think bash bashfail read search edit write web todo tasks mcp agent retry limit apierror fail maxturns crash notice suggest fallback".split(" ").map((n) => [n, one(n)])),
  two: { steps: ["hello", "bash"] },
  slowtool: { steps: [{ start: "slowtool" }, { wait: /"type":"command_execution"/ }, { stop: 1 }, "hello"] },
  slow: { steps: [{ start: "slow" }, { wait: /"streaming":true/ }, { sleep: 200 }, { stop: 1 }, "hello"] },
  steer: { steps: [{ start: "steer" }, { wait: /"type":"command_execution"/ }, { steer: "and this too" }, { idle: 1 }] },
  approve: { thread: { runtimeMode: "approval-required" }, steps: [{ start: "approve" }, { answer: { decision: "accept" } }, { idle: 1 }] },
  approvesession: { thread: { runtimeMode: "approval-required" }, steps: [{ start: "approve" }, { answer: { decision: "acceptForSession" } }, { idle: 1 }] },
  decline: { thread: { runtimeMode: "approval-required" }, steps: [{ start: "approve" }, { answer: { decision: "decline" } }, { idle: 1 }] },
  cancel: { thread: { runtimeMode: "approval-required" }, steps: [{ start: "approve" }, { answer: { decision: "cancel" } }, { idle: 1 }] },
  asked: { steps: [{ start: "ask" }, { answer: { answers: { "Which one?": "B", "Which extras?": ["X", "Y"] } } }, { idle: 1 }] },
  askstop: { steps: [{ start: "ask" }, { wait: /"type":"runtime_request.updated"/ }, { stop: 1 }] },
  plan: { thread: { interactionMode: "plan" }, steps: ["plan"] },
  edits: { thread: { runtimeMode: "auto-accept-edits" }, steps: ["edit"] },
  opus: { thread: { modelSelection: { instanceId: "claudeAgent", model: "claude-opus-4-6", options: [{ id: "effort", value: "high" }] } }, steps: ["hello"] },
  background: { steps: ["background", { wait: /The background command finished/ }, { idle: 2 }] },
  compact: { steps: ["hello", "/compact", "hello"] },
  rollback: { steps: ["hello", "bash", { rollback: 1 }, "think"] }, rollbackall: { steps: ["hello", { rollback: 0 }, "think"] },
  fork: { steps: ["hello", "bash", { fork: 1, send: "think" }] },
  image: { steps: [{ start: "hello", image: true }, { idle: 1 }] },
  rec_simple: one("replay simple"), rec_web: one("replay web_search"), rec_subagent: one("replay subagent"), rec_usage: one("replay usage_limit"), rec_iserror: one("replay claude_result_is_error"),
  rec_bash: one("replay claude_local_bash_task"), rec_stream: one("replay command_output_streaming"), rec_mcp: one("replay claude_mcp_tool_presentation"), rec_auto: one("replay claude_auto_mode"), rec_nested: one("replay claude_nested_subagent_model"),
  rec_bgwake: { steps: ["replay claude_background_task_wake", { quiet: 3000 }] }, rec_bgafter: { steps: ["replay claude_background_task_after_root", { quiet: 3000 }] },
  rec_bgagent: { steps: ["replay claude_background_subagent_after_root", { quiet: 3000 }] }, rec_monitor: { steps: ["replay claude_background_monitor_wake", { quiet: 3000 }] },
};
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function setup() {
  execFileSync(process.execPath, [join(here, "fake-claude.mjs"), "install", LAB], { stdio: "inherit" });
  if (!existsSync(`${L}/app`)) execFileSync("cp", ["-cR", `${W}/ref/app`, `${L}/app`]);
  const dist = `${L}/app/apps/server/dist`, name = readdirSync(dist).find((f) => /^ClaudeAdapter-.*\.mjs$/.test(f));
  let s = readFileSync(`${W}/ref/app/apps/server/dist/${name}`, "utf8");
  const swap = (a, b) => { if (s.split(a).length !== 2) throw new Error(`the original changed: ${a}`); s = s.replace(a, () => b); };
  swap("return Vr(at,e).pipe(p)},nextTurnLaunches", 'return ke(()=>{__rec("event",M.providerSessionId,e);return Vr(at,e)}).pipe(p)},nextTurnLaunches');
  swap("return{instanceId:e.instanceId,driver:Q,providerSessionId:M.providerSessionId", '__rec("open",M.providerSessionId,M);__rec("result:open",M.providerSessionId,Ne);return __wrap(M,_t,be,{instanceId:e.instanceId,driver:Q,providerSessionId:M.providerSessionId');
  swap("cause:e}))))}},(e,t)=>e.pipe(T(e=>new Fi(", "cause:e}))))})},(e,t)=>e.pipe(T(e=>new Fi(");
  s += `
import{appendFileSync as __app}from"node:fs";
function __rec(op,session,v){try{__app(${JSON.stringify(CAPTURE)},JSON.stringify({t:Date.now(),op,session,v},(k,x)=>typeof x==="function"||(x&&typeof x==="object"&&"~effect/Effect" in x)?undefined:x)+"\\n")}catch(e){console.error("rec",e)}}
function __wrap(M,fm,ok,o){for(const k of Object.keys(o)){const d=Object.getOwnPropertyDescriptor(o,k);if(d.get||typeof o[k]!=="function"||k==="getModelContextWindow"||k==="hasPendingBackgroundWorkForThread"||k==="compactionThreshold")continue;const f=o[k];o[k]=x=>{__rec(k,M.providerSessionId,x);return f(x).pipe(fm(v=>{__rec("result:"+k,M.providerSessionId,v??null);return ok(v)}))}}return o}
`;
  writeFileSync(`${dist}/${name}`, s);
}

const env = () => ({ HOME: `${L}/home`, USER: "lab", SHELL: "/bin/zsh", PATH: `${L}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: "en_US.UTF-8", TMPDIR: "/tmp", PWD: `${L}/proj`, T3CODE_TELEMETRY_ENABLED: "false", T3CODE_OTEL_SDK_DISABLED: "true" });
async function original() {
  const out = openSync(`${L}/orig.log`, "w");
  const child = spawn("/usr/bin/sandbox-exec", ["-f", join(here, "lab.sb"), process.execPath, `${L}/app/apps/server/dist/bin.mjs`, "serve", "--port", PORT, "--host", "127.0.0.1", "--base-dir", `${L}/orig`], { cwd: `${L}/proj`, env: env(), stdio: ["ignore", out, out] });
  closeSync(out); writeFileSync(`${L}/orig.pid`, `${child.pid}\n`); writeFileSync(`${L}/orig.port`, `${PORT}\n`);
  for (let i = 0; i < 200; i++) { try { if (!(await fetch(`http://127.0.0.1:${PORT}/api/auth/session`)).ok) throw 0; await sleep(1500); return child; } catch { await sleep(100); } }
  throw new Error("the original did not start; see orig.log");
}
const lines = (from = 0) => (existsSync(CAPTURE) ? readFileSync(CAPTURE, "utf8").split("\n").filter(Boolean).slice(from).map((l) => JSON.parse(l)) : []);

async function record(names) {
  mkdirSync(G, { recursive: true });
  const child = await original();
  try {
    const s = await connect(LAB, "orig");
    const call = async (tag, p) => { const e = await Promise.race([s.call(tag, p), sleep(20000).then(() => "TIMEOUT")]); if (e._tag !== "Success") console.log("  !", tag, p.type ?? "", JSON.stringify(e).slice(0, 600)); return e; };
    const cmd = (type, body) => call("orchestration.dispatchCommand", { type, commandId: `cmd-${randomUUID()}`, ...body });
    const by = { createdBy: "user", creationSource: "web" }, project = randomUUID();
    const { DatabaseSync } = await import("node:sqlite");
    const rows = (sql, ...a) => { const d = new DatabaseSync(`${L}/orig/userdata/statev2.sqlite`, { readOnly: true }); try { return d.prepare(sql).all(...a); } finally { d.close(); } };
    const projectId = rows("select project_id from projection_projects where workspace_root = ? and deleted_at is null", `${L}/proj`)[0]?.project_id ?? project;
    if (projectId === project) await call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId, title: "proj", workspaceRoot: `${L}/proj` });
    for (const name of names) {
      const sc = scenarios[name]; rmSync(CAPTURE, { force: true });
      execFileSync("git", ["-C", `${L}/proj`, "checkout", "-q", "--", "."]); rmSync(`${L}/proj/made.txt`, { force: true });
      const threadId = randomUUID();
      await cmd("thread.create", { ...by, threadId, projectId, title: "New thread", modelSelection: SONNET, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, ...sc.thread });
      const runs = () => rows("select payload_json p from orchestration_v2_projection_runs where thread_id = ? order by ordinal", threadId).map((r) => JSON.parse(r.p));
      const until = async (what, f, ms = 25000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) { console.log(`  ! ${name}: timed out waiting for ${what}`); return; } await sleep(30); } };
      const idle = (n) => until(`${n} finished runs`, () => { const r = runs(); return r.length >= n && r.every((x) => ["completed", "failed", "interrupted", "cancelled", "rolled_back"].includes(x.status)); }).then(() => sleep(400));
      const send = async (text, o = {}) => {
        let attachments = []; const messageId = randomUUID();
        if (o.image) { const e = await call("assets.persistChatAttachments", { threadId, messageId, attachments: [{ type: "image", name: "dot.png", mimeType: "image/png", sizeBytes: 70, dataUrl: `data:image/png;base64,${PNG}` }] }); attachments = e.value?.attachments ?? e.value ?? []; }
        await cmd("message.dispatch", { ...by, threadId, messageId, text, attachments, dispatchMode: { type: "start_immediately" }, ...o.more });
      };
      let sent = 0;
      for (const step of sc.steps) {
        if (typeof step === "string") { await send(step); await idle(++sent); }
        else if (step.start) { await send(step.start, step); sent++; }
        else if (step.wait) await until(String(step.wait), () => existsSync(CAPTURE) && step.wait.test(readFileSync(CAPTURE, "utf8")));
        else if (step.sleep) await sleep(step.sleep);
        else if (step.quiet) { let n = -1; await until("quiet", async () => { const m = lines().length; if (m === n) return true; n = m; await sleep(step.quiet); }, 60000); }
        else if (step.idle) await idle(step.idle);
        else if (step.stop) { await cmd("run.interrupt", { threadId, runId: runs().at(-1).id }); await idle(sent); }
        else if (step.steer) await send(step.steer, { more: { dispatchMode: { type: "steer_active", targetRunId: runs().at(-1).id }, deliveryIntent: "auto" } });
        else if (step.answer) { const ask = await until("a request", () => rows("select runtime_request_id id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", threadId)[0]); if (ask) await cmd("runtime-request.respond", { threadId, requestId: ask.id, ...step.answer }); }
        else if (step.rollback) { const at = rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? order by ordinal_within_scope", threadId)[step.rollback]; await cmd("checkpoint.rollback", { threadId, restoreFiles: false, scopeId: at.s, checkpointId: at.c }); await sleep(1500); }
        else if (step.fork) { const to = randomUUID(); await cmd("thread.fork", { ...by, sourceThreadId: threadId, targetThreadId: to, sourcePoint: { type: "run", runId: runs()[step.fork - 1].id } }); await sleep(500); await cmd("message.dispatch", { ...by, threadId: to, messageId: randomUUID(), text: step.send, attachments: [], dispatchMode: { type: "start_immediately" } }); await sleep(3000); }
        else if (step.cmd) { await cmd(step.cmd, { threadId, ...step.body }); sent++; }
      }
      const got = lines(); writeFileSync(`${G}/${name}.jsonl`, got.map((x) => JSON.stringify(x) + "\n").join(""));
      console.log(`${name}: ${got.length} lines, ${got.filter((x) => x.op === "event").length} events`);
    }
    s.close();
  } finally { child.kill(); await sleep(500); rmSync(`${L}/orig.pid`, { force: true }); }
}

// The bench needs its own entry, so it is built from a copy of the project.
function build() {
  const P = dirname(here), T = `/tmp/t3b-${LAB}-src`;
  mkdirSync(T, { recursive: true });
  execFileSync("rsync", ["-a", "--delete", "--exclude", "/build", "--exclude", "/.blood/store-main", `${P}/`, `${T}/`]);
  writeFileSync(`${T}/src/claude_lab.blood`, readFileSync(join(here, "claude_lab.blood")));
  writeFileSync(`${T}/package.blood`, readFileSync(`${T}/package.blood`, "utf8").replace('entry: "t3.main"', 'entry: "t3.claude.main"'));
  execFileSync("blood", ["build", "-o", `${P}/build/claude-lab`], { cwd: T, stdio: "inherit" });
  rmSync(T, { recursive: true });
}

// Values that differ between runs, in order of appearance.
const RANDOM = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:msg|toolu|srvtoolu)_[0-9A-Za-z]{12,}|thread:subagent:[0-9a-f]{16}|(?<![0-9a-z])[0-9a-z][0-9a-f]{16}(?![0-9a-z])|(?<![0-9a-z])b[0-9a-f]{8}(?![0-9a-z])/g;
// Events of Blood's own, for what the original's adapter does through other services.
const OWN = ["continuation.requested", "usage_limits.updated"];
const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z|(?<=five_hour%3A|five_hour:)\d{10}/g;
const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
// A text update that a later one replaces says nothing: how often they come depends on timing.
const running = (x) => x.op === "event" && (x.v.message?.streaming || x.v.turnItem?.streaming || (x.v.node?.status === "running" && x.v.node.kind === "assistant_message"));
function plain(xs) {
  const seen = new Map();
  let usage = "";
  return xs.filter((x) => x.op === "event" && !OWN.includes(x.v.type) && !running(x)).filter((x) => {
    if (!x.v.providerTurn?.tokenUsage) return true;
    // Usage that says the same again: the original repeats it when a result names a context window it had not seen since the server started.
    const u = JSON.stringify(sorted({ ...x.v.providerTurn.tokenUsage, updatedAt: 0, turn: x.v.providerTurn.id })), same = u === usage; usage = u; return !same;
  }).map((x) => {
    const s = JSON.stringify(sorted({ op: x.op, v: x.v })).replace(TIME, "TIME").replace(RANDOM, (id) => { if (!seen.has(id)) seen.set(id, `#${seen.size}`); return seen.get(id); });
    return JSON.parse(s.replace(/"durationMs":\d+/g, '"durationMs":0'));
  });
}
function differ(a, b, at = "") {
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differ(a[k], b[k], `${at}.${k}`));
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [`${at}: ${short(a)} => ${short(b)}`];
}
const short = (v) => { const s = JSON.stringify(v) ?? "absent"; return s.length > 260 ? `${s.slice(0, 260)}...` : s; };
const label = (x) => x.op === "event" ? `${x.v.type}${x.v.turnItem ? `(${x.v.turnItem.type} ${x.v.turnItem.status})` : x.v.node ? `(${x.v.node.kind} ${x.v.node.status})` : x.v.providerTurn ? `(${x.v.providerTurn.status}${x.v.threadId ? " usage" : ""})` : ""}` : x.op;

async function replay(names) {
  rmSync(`${L}/play`, { recursive: true, force: true }); mkdirSync(`${L}/play/userdata`, { recursive: true });
  cpSync(`${L}/orig/userdata/attachments`, `${L}/play/userdata/attachments`, { recursive: true });
  let bad = 0;
  for (const name of names) {
    const golden = readFileSync(`${G}/${name}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    execFileSync("git", ["-C", `${L}/proj`, "checkout", "-q", "--", "."]); rmSync(`${L}/proj/made.txt`, { force: true });
    const child = spawn(join(here, "../build/claude-lab"), [`${L}/play`], { cwd: `${L}/proj`, env: env(), stdio: ["pipe", "pipe", "inherit"] });
    const got = []; createInterface({ input: child.stdout }).on("line", (l) => got.push(JSON.parse(l)));
    const ended = new Promise((r) => child.on("close", r)), ids = new Map();
    // Pairs the ids of both sides by where they appear, so later calls name Blood's own.
    const pair = (a, b) => { if (typeof a === "string" && typeof b === "string") { const x = a.match(RANDOM) ?? [], y = b.match(RANDOM) ?? []; if (x.length === y.length) x.forEach((id, i) => ids.set(id, y[i])); } else if (a && b && typeof a === "object" && typeof b === "object") for (const k of Object.keys(a)) pair(a[k], b[k]); };
    const wait = async (session, upto) => {
      const want = golden.slice(0, upto).filter((x) => x.session === session && !/^[a-zA-Z]+$/.test(x.op) | x.op === "event" && !running(x));
      const kinds = {}; for (const x of want) if (!x.v?.providerTurn?.tokenUsage) kinds[label(x)] = (kinds[label(x)] ?? 0) + 1;
      for (let i = 0; i < 160; i++) {
        const have = {}; for (const x of got) if (x.session === session && !running(x)) have[label(x)] = (have[label(x)] ?? 0) + 1;
        if (Object.entries(kinds).every(([k, n]) => (have[k] ?? 0) >= n)) break;
        await sleep(25);
      }
      // A call made while text was streaming waits for the same text.
      const last = golden.slice(0, upto).findLast((x) => x.session === session && x.op === "event"), text = last && running(last) && (last.v.turnItem ?? last.v.message)?.text;
      for (let i = 0; text && i < 2000 && !got.some((x) => (x.v?.turnItem ?? x.v?.message)?.text === text); i++) await sleep(2);
      if (text) await sleep(Math.min(golden[upto].t - last.t, 200) - 10);
      const mine = got.filter((x) => x.session === session && !running(x)), n = {};
      for (const x of want) { const k = label(x); n[k] = (n[k] ?? 0) + 1; const y = mine.filter((z) => label(z) === k)[n[k] - 1]; if (y) pair(x.v, y.v); }
    };
    for (const [i, x] of golden.entries()) {
      if (x.op === "event" || x.op.startsWith("result:")) continue;
      await wait(x.session, i);
      // The server starts a turn for Claude's own work a moment after it was asked to: what Claude says meanwhile is part of the case.
      if (x.op === "startTurn" && x.v.message?.creationSource === "provider") await sleep(Math.min(x.t - golden[i - 1].t, 3000));
      const input = JSON.parse(JSON.stringify(x.v).replace(RANDOM, (id) => ids.get(id) ?? id));
      if (x.op === "open") input.mcpSession = { endpoint: "http://127.0.0.1:14830/mcp", authorizationHeader: "Bearer lab", capabilities: ["preview"], tools: { servers: [], disabledSkills: [], disabledAgentMcpServers: [] } };
      child.stdin.write(JSON.stringify({ op: x.op === "respondToRuntimeRequest" ? "respond" : x.op, session: x.session, input }) + "\n");
      if (golden[i + 1]?.op !== "event" || x.op === "interruptTurn") await sleep(20);
      // macOS can hold a fresh binary for many seconds before it runs.
      for (let i = 0; !got.length && i < 4800; i++) await sleep(25);
    }
    for (const session of new Set(golden.map((x) => x.session))) await wait(session, golden.length);
    await sleep(300);
    writeFileSync(`${L}/play/${name}.jsonl`, got.map((x) => JSON.stringify(x) + "\n").join(""));
    const all = got.splice(0); child.stdin.end(); await ended; got.splice(0, got.length, ...all);
    const problems = [];
    for (const session of new Set(golden.map((x) => x.session))) {
      // When a call returns, among the events, is up to timing: results are compared on their own.
      const of = (xs) => xs.filter((x) => x.session === session && /^(result|fail):/.test(x.op)).map((x) => ({ op: x.op.replace(/:respond$/, ":respondToRuntimeRequest"), v: x.v }));
      const ra = of(golden), rb = of(got);
      ra.forEach((x, i) => { const [m, n] = [x, rb[i]].map((y) => y && JSON.parse(JSON.stringify(sorted(y)).replace(TIME, "TIME").replace(RANDOM, "#"))); for (const d of differ(m, n)) {
        // The original adds this one outside the adapter: what both servers store is the same.
        if (x.op !== "result:open" || !d.startsWith(".v.startupPhase: absent")) problems.push(`call ${x.op} ${d}`);
      } });
      // The original reports usage and tool permissions from two fibers, so their order is up to timing too.
      const all_a = plain(golden.filter((x) => x.session === session)), all_b = plain(got.filter((x) => x.session === session)), usage = (x) => !!x.v.providerTurn?.tokenUsage;
      for (const [a, b] of [[all_a.filter(usage), all_b.filter(usage)], [all_a.filter((x) => !usage(x)), all_b.filter((x) => !usage(x))]]) for (let i = 0, j = 0; i < a.length || j < b.length; ) {
        const la = a[i] && label(a[i]), lb = b[j] && label(b[j]);
        if (la === lb) { for (const d of differ(a[i].v, b[j].v)) problems.push(`${la} ${d}`); i++; j++; }
        else if (la && !b.slice(j, j + 12).some((x) => label(x) === la)) { problems.push(`missing ${la} ${short(a[i].v)}`); i++; }
        else if (lb && !a.slice(i, i + 12).some((x) => label(x) === lb)) { problems.push(`extra ${lb} ${short(b[j].v)}`); j++; }
        else { const da = b.slice(j).findIndex((x) => label(x) === la), db = a.slice(i).findIndex((x) => label(x) === lb); if (da <= db) { problems.push(`extra ${lb} ${short(b[j].v)}`); j++; } else { problems.push(`missing ${la} ${short(a[i].v)}`); i++; } }
      }
    }
    if (problems.length) bad++;
    console.log(problems.length ? `${name}: ${problems.length} differences\n${problems.slice(0, 40).map((x) => `    ${x}`).join("\n")}` : `${name}: same`);
  }
  console.log(bad ? `${bad} of ${names.length} differ` : `all ${names.length} the same`);
}

const [verb, ...rest] = process.argv.slice(2), names = rest.length ? rest : Object.keys(scenarios);
if (verb === "setup") setup();
if (verb === "record") await record(names);
if (verb === "record" || verb === "setup") process.exit(0);
if (verb === "build") build();
if (verb === "replay") { await replay(names); process.exit(0); }
