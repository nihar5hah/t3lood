// The scenarios of runs.mjs, and more, for the agents beyond Claude and Codex.
//   node harness/agents.mjs LAB setup                        fakes on the lab's PATH and an instance per agent, before the servers start
//   node harness/agents.mjs LAB orig|blood|diff AGENT NAME...  AGENT is an instance below; NAME a scenario of runs.mjs, or
//                                                            `say:WORDS` for one prompt (more after `|`), answered when it asks, `cut:WORDS` / `down:WORDS`, `steer:WORDS|TEXT`, or `files:WORDS`; `!` first asks for
//                                                            approval, `~` is auto, `^` accepts edits
//   node harness/agents.mjs LAB sum AGENT NAME...            what differs, ignoring order
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { labs } from "./t3.mjs";
import { record, scenarios, use } from "./runs.mjs";
const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [lab, verb, agent, ...names] = process.argv.slice(2), L = `${labs}/${lab}`;
const env = (o) => Object.entries(o).map(([name, value]) => ({ name, value: String(value), sensitive: false }));
const acp = (displayName, o = {}) => ({ driver: "acpRegistry", displayName, enabled: true, config: { source: "local", agentId: "", commandPath: `${L}/bin/fake-acp`, commandArgs: ["acp"] }, environment: env(o) });
const named = (bin, o) => ({ ...acp(bin, o), config: { source: "local", agentId: "", commandPath: `${L}/bin/${bin}`, commandArgs: ["acp"] } });
// Each agent: its instance and the model its turns use.
export const agents = {
  codex: [{ driver: "codex", enabled: true, config: {} }, "gpt-5.4"], // with fake-openai.mjs: the real Codex
  acp: [acp("Fake ACP"), "fake-large"],
  bare: [acp("Bare ACP", { FAKE_ACP_MODES: 0, FAKE_ACP_LOAD: 0, FAKE_ACP_CONFIG: 0 }), "fake-large"],
  forgets: [acp("Forgetful ACP", { FAKE_ACP_FORGETS: 1 }), "fake-large"],
  auth: [acp("Auth ACP", { FAKE_ACP_AUTH: 1 }), "fake-large"],
  opencode: [{ driver: "opencode", enabled: true, config: {}, environment: env({ FAKE_STATE: `/tmp/t3b-${lab}/opencode`, FAKE_LOG: `/tmp/t3b-${lab}/opencode.log` }) }, "openai/gpt-5"],
  // Servers someone else runs, one of each generation; start them first, as in NOTES-PART.md.
  noserver: [{ driver: "opencode", enabled: true, config: {}, environment: env({ FAKE_STATE: `/tmp/t3b-${lab}/noserver`, FAKE_OPENCODE_START: "fail" }) }, "openai/gpt-5"],
  oldserver: [{ driver: "opencode", enabled: true, config: { serverUrl: "http://127.0.0.1:47861", serverPassword: "lab-pw" }, environment: [] }, "openai/gpt-5"],
  newserver: [{ driver: "opencode", enabled: true, config: { serverUrl: "http://127.0.0.1:47862", serverPassword: "lab-pw" }, environment: [] }, "openai/gpt-5"],
  opencode2: [{ driver: "opencode", enabled: true, config: {}, environment: env({ FAKE_STATE: `/tmp/t3b-${lab}/opencode2`, FAKE_OPENCODE_VERSION: "2.3.1", FAKE_LOG: `/tmp/t3b-${lab}/opencode2.log` }) }, "openai/gpt-5"],
  cursor: [{ driver: "cursor", enabled: true, config: {}, environment: env({ CURSOR_API_KEY: "lab-key" }) }, "composer-2.5"],
  pi: [{ driver: "pi", enabled: true, config: {} }, "openai/gpt-5"],
  fx: [{ driver: "fx", enabled: true, config: {}, environment: env({ FAKE_ACP_AS: "fx", FAKE_ACP_LOG: `/tmp/t3b-${lab}/fx.log` }) }, "fake-large"],
  fxconfig: [{ driver: "fx", enabled: true, config: {}, environment: env({ FAKE_ACP_AS: "fx", FAKE_ACP_MODES: 0, FAKE_FX_MODEL: "gone", FAKE_FX_NOSTEER: 1, FAKE_ACP_LOG: `/tmp/t3b-${lab}/fxconfig.log` }) }, "codex:gpt-codex"],
  two: [named("fake-acp", { FAKE_ACP_V: 2, FAKE_ACP_LOG: `/tmp/t3b-${lab}/two.log` }), "fake-large"],
  claudeacp: [named("claude-agent-acp", { FAKE_ACP_AS: "claude", FAKE_ACP_V: 2, FAKE_ACP_MCP: 1, FAKE_ACP_LOG: `/tmp/t3b-${lab}/claudeacp.log` }), "fake-large"],
  ...Object.fromEntries(["copilot", "omp", "droid", "vibe", "agy", "kimi", "opencode-acp", "hermes"].map((n) => [n === "opencode-acp" ? "ocacp" : n, [named({ "opencode-acp": "opencode-v2", hermes: "fake-acp" }[n] ?? n, { FAKE_ACP_AS: n.replace("-acp", ""), FAKE_ACP_LOG: `/tmp/t3b-${lab}/${n === "opencode-acp" ? "ocacp" : n}.log`, KIMI_CODE_HOME: `/tmp/t3b-${lab}/kimi`, FAKE_ACP_ONCE: `/tmp/t3b-${lab}/once` }), "fake-large"]])),
  devin: [{ ...acp("Devin", { FAKE_ACP_AS: "devin", FAKE_ACP_LOG: `/tmp/t3b-${lab}/devin.log` }), config: { source: "registry", agentId: "devin", commandPath: `${L}/bin/fake-acp` } }, "fake-large"],
  antigravity: [{ driver: "antigravity", enabled: true, config: { binaryPath: `${L}/bin/antigravity`, authMethod: "gemini-api-key", apiKey: "lab-key" }, environment: env({ FAKE_ACP_AS: "google", FAKE_ACP_LOG: `/tmp/t3b-${lab}/antigravity.log` }) }, "fake-large"],
  kiro: [{ driver: "kiro", enabled: true, config: {} }, "fake-large"],
  muse: [{ driver: "muse", enabled: true, config: {}, environment: env({ FAKE_STATE: `/tmp/t3b-${lab}/muse`, FAKE_ACP_LOG: `/tmp/t3b-${lab}/muse.log` }) }, "muse-spark-1.3"],
};
const fakes = { ...Object.fromEntries(["claude-agent-acp", "copilot", "omp", "droid", "vibe", "agy", "antigravity", "kimi", "opencode-v2"].map((n) => [n, "fake-acp.mjs"])), "fake-acp": "fake-acp.mjs", "kiro-cli": "fake-acp.mjs", fx: "fake-acp.mjs", opencode: "fake-opencode.mjs", pi: "fake-pi.mjs", muse: "fake-muse.mjs" };

if (verb === "setup") {
  mkdirSync(`${L}/bin`, { recursive: true }); mkdirSync(`/tmp/t3b-${lab}`, { recursive: true }); // where the fakes write their logs
  for (const [name, file] of Object.entries(fakes)) { writeFileSync(`${L}/bin/${name}`, `#!/bin/sh\nexec ${process.execPath} ${here}/${file} "$@"\n`); chmodSync(`${L}/bin/${name}`, 0o755); }
  // The list of agents that "devin" is looked up in (harness/net/accounts-acp.mjs).
  if (!existsSync(`${L}/mode.json`)) writeFileSync(`${L}/mode.json`, JSON.stringify({ acpList: { extra: [{ id: "devin", name: "Devin", version: "1.2.3", description: "Devin for the lab", distribution: { npx: { package: "devin@1.2.3", args: ["acp"] } } }] } }));
  for (const w of ["orig", "blood"]) {
    const f = `${L}/${w}/userdata/settings.json`; mkdirSync(dirname(f), { recursive: true });
    const old = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
    writeFileSync(f, JSON.stringify({ ...old, providerInstances: { ...old.providerInstances, ...Object.fromEntries(Object.entries(agents).map(([k, [i]]) => [k, i])) } }, null, 2));
  }
  process.exit(0);
}

/** One prompt after another; what the agent asks is answered. */
const say = (words) => async (w) => {
  const [mode, text] = words.startsWith("!") ? ["approval-required", words.slice(1)] : words.startsWith("~") ? ["auto", words.slice(1)] : words.startsWith("^") ? ["auto-accept-edits", words.slice(1)] : ["full-access", words], t = await w.thread({ runtimeMode: mode });
  let done = false, n = 0;
  const pending = () => w.rows("select runtime_request_id id, payload_json p from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0];
  const answers = (async () => { while (!done) { const a = pending(); if (a) {
    const kind = JSON.parse(a.p).kind, item = w.rows("select payload_json p from orchestration_v2_projection_turn_items where thread_id = ? and json_extract(payload_json,'$.requestId') = ?", t, a.id).map((r) => JSON.parse(r.p))[0];
    if (kind === "user_input") await w.cmd("runtime-request.respond", { threadId: t, requestId: a.id, answers: Object.fromEntries((item?.questions ?? []).map((q) => [q.id, q.options?.length ? (q.multiSelect ? [q.options[0].value ?? q.options[0].label] : q.options[0].value ?? q.options[0].label) : "5"])) });
    else await w.cmd("runtime-request.respond", { threadId: t, requestId: a.id, decision: process.env.DECISION ?? "accept" });
  } await sleep(150); } })();
  for (const x of text.split("|")) { await w.send(t, x); await w.idle(t, ++n); }
  await sleep(Number(process.env.AFTER ?? 0)); done = true; await answers;
};
/** One prompt, interrupted (`cut:`) or stopped (`down:`) while it is at work, then another. */
const cut = (words, command) => async (w) => { const t = await w.thread(); await w.send(t, words); await w.running(t); await sleep(900); await w.cmd(command, command === "run.interrupt" ? { threadId: t, runId: w.runs(t)[0].id } : { threadId: t }); await w.idle(t); await sleep(300); await w.send(t, "next"); await w.idle(t, 2); };
/** One prompt, another put into it while it is at work, then a stop: `steer:WORDS|TEXT`. */
const steer = (words) => async (w) => { const [first, text] = words.split("|"), t = await w.thread(); await w.send(t, first); await w.running(t); await sleep(600); const r = w.runs(t)[0].id; await w.send(t, text, { dispatchMode: { type: "steer_active", targetRunId: r } }); await sleep(600); await w.cmd("run.interrupt", { threadId: t, runId: r }); await w.idle(t); };
/** One prompt with an image, a recording, a note, a document and a file of no known kind. */
const pcm = Buffer.alloc(64, 7), wav = Buffer.concat([Buffer.from("RIFF"), Buffer.from([100, 0, 0, 0]), Buffer.from("WAVEfmt "), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]), Buffer.from("data"), Buffer.from([64, 0, 0, 0]), pcm]);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const kept = [["image", "dot.png", "image/png", Buffer.from(PNG, "base64")], ["file", "said.wav", "audio/wav", wav], ["file", "note.txt", "text/plain", Buffer.from("A note.\n")], ["file", "wide.txt", "text/plain", Buffer.from("\ufeffWide", "utf16le")], ["file", "paper.pdf", "application/pdf", Buffer.from("%PDF-1.4\n%%EOF\n")], ["file", "odd.bin", "application/octet-stream", Buffer.from([0, 1, 2])]];
const files = (text) => async (w) => {
  const threadId = await w.thread(), messageId = randomUUID();
  const attachments = [], port = readFileSync(`${L}/${w.which}.port`, "utf8").trim();
  for (const [type, name, mimeType, b] of kept) {
    const o = { type, name, mimeType, sizeBytes: b.length }, e = await w.s.call("attachments.createUploadUrl", o), { attachmentId, relativeUrl } = (e.exit ?? e).value;
    const r = await fetch(`http://127.0.0.1:${port}${relativeUrl}`, { method: "POST", headers: { "content-type": mimeType }, body: b }); if (!r.ok) throw Error(`upload ${name}: ${r.status}`);
    attachments.push({ ...o, id: attachmentId });
  }
  await w.send(threadId, text, { messageId, attachments }); await w.idle(threadId);
};
/** With background compaction on: a copy is compacted beside the thread, taken when the next message would not fit or for a bare /compact, and rewound and forked across. */
scenarios.ahead = async (w) => {
  await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: true } });
  try {
    const store = `/tmp/t3b-${lab}/${agent}`, native = (t) => JSON.parse(w.rows("select payload_json p from orchestration_v2_projection_provider_threads where json_extract(payload_json,'$.appThreadId') = ?", t)[0].p).nativeThreadRef?.nativeId;
    const show = (t) => { const f = `${store}/${native(t)}.json`; if (existsSync(f)) for (const m of JSON.parse(readFileSync(f, "utf8")).messages) w.log.push(`  ${m.info.role}${m.info.summary ? " summary" : ""}: ${m.parts.map((p) => `${p.type}${p.synthetic ? " synthetic" : ""}${p.metadata ? ` from ${p.metadata.t3CompactedFrom?.count}` : ""} ${p.text ?? ""}`).join(" / ")}`); };
    const all = () => (existsSync(store) ? readdirSync(store).filter((f) => f.endsWith(".json")).length : 0);
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); const a = native(t); await w.send(t, "fill 120000"); await w.idle(t, 2); await sleep(2500);
    await w.send(t, "hello again"); await w.idle(t, 3); w.log.push(`the same session: ${native(t) === a}`); show(t);
    const f = randomUUID(), by = { createdBy: "user", creationSource: "web" }, r = w.runs(t);
    await w.cmd("thread.fork", { ...by, sourceThreadId: t, targetThreadId: f, sourcePoint: { type: "run", runId: r[0].id } }); await w.send(f, "on the fork"); await w.idle(f); show(f);
    const c = w.checkpoints(t); if (c.length > 1) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[1].s, checkpointId: c[1].c, restoreFiles: false }); await sleep(2500); await w.send(t, "after"); await w.idle(t); await sleep(1500); show(t);
    const u = await w.thread(); await w.send(u, "hello"); await w.idle(u); await w.send(u, "fill 120000"); await w.idle(u, 2); await sleep(2500); await w.send(u, "/compact"); await w.idle(u, 3); await w.send(u, "hello"); await w.idle(u, 4); show(u);
    const v = await w.thread(); await w.send(v, "hello"); await w.idle(v); await w.send(v, "fill 120000"); await w.idle(v, 2); await sleep(2500); const n = all(); await w.cmd("thread.archive", { threadId: v }); await sleep(1500); w.log.push(`copies left out: ${n - all()}`);
  } finally { await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: false } }); }
};
/** An agent marks its background command as awaited: `waits`, for agents that say where T3's tools are. */
scenarios.waits = async (w) => {
  const at = `${L}/agent.${readFileSync(`${L}/${w.which}.port`, "utf8").trim()}.json`, t = await w.thread(), { t3tool } = await import("./t3-tool.mjs");
  const tasks = () => JSON.parse(w.rows("select payload_json p from orchestration_v2_projection_provider_threads where json_extract(payload_json,'$.appThreadId') = ?", t)[0]?.p ?? "{}").pendingBackgroundTasks ?? [];
  await w.send(t, agent === "opencode2" ? "shell long" : "background slow"); await w.until("the command", () => tasks().length > 0); const id = tasks()[0].taskId;
  for (const o of [{}, { needsUserAction: true }, { waiting: false }, { taskIds: ["nope"] }, { taskIds: ["nope"], waiting: false }]) { const r = await t3tool(JSON.parse(readFileSync(at, "utf8")), "t3_background_wait", { taskIds: [id, "nope"], ...o }); await sleep(100); w.log.push(`${JSON.stringify(o)} ${JSON.stringify(r)} ${JSON.stringify(tasks())}`); }
  await sleep(3500); await w.idle(t); await w.cmd("thread.stop", { threadId: t }); await sleep(500);
};
/** A message while the agent's account is being signed in. */
scenarios.signing = async (w) => {
  const change = (o) => w.s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { instanceId: "cursor_web", ...o } }); await change({ operation: "upsert", instance: { driver: "cursor", enabled: true, config: {}, environment: [] } }); await sleep(3000);
  const t = await w.thread({ modelSelection: { instanceId: "cursor_web", model: "composer-2.5" } }), r = (await w.s.call("provider.auth.start", { instanceId: "cursor_web" })).value; w.log.push(`start ${r?.phase}`); await sleep(500); await w.send(t, "hello"); await w.idle(t);
  await w.s.call("provider.auth.cancel", { instanceId: "cursor_web", flowId: r?.flowId }); await sleep(1500); await w.send(t, "hello again"); await w.idle(t, 2); await change({ operation: "remove" });
};
/** A turn that was cut short is taken up again without a message. */
scenarios.goon = async (w) => {
  const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "slow"); await w.running(t); await sleep(1200); await w.cmd("thread.stop", { threadId: t }); await sleep(2500);
  await w.cmd("message.dispatch", { createdBy: "user", creationSource: "web", threadId: t, messageId: randomUUID(), text: "", attachments: [], manualContinuationOfRunId: w.runs(t).at(-1).id, dispatchMode: { type: "start_immediately" } }); await w.idle(t); await sleep(1500);
};
/** An agent refuses the turn that carries another agent's conversation, and gets the next message: `untold`. */
scenarios.untold = async (w) => {
  const claude = { modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" } }, own = { modelSelection: { instanceId: agent, model: agents[agent][1] } }, t = await w.thread(claude);
  await w.send(t, agent === "codex" ? "no memory" : "hello", claude); await w.idle(t); await w.send(t, "refuse please", own); await w.idle(t, 2); await w.send(t, "hello again", own); await w.idle(t, 3);
  for (const h of w.rows("select payload_json p from orchestration_v2_projection_context_handoffs where thread_id = ? order by rowid", t).map((r) => JSON.parse(r.p))) w.log.push(`${h.strategy} ${h.status} ${h.delivery?.status ?? "untold"}`);
};
/** The server ends while Cursor is asked whether it kept a stopped turn, or while a Codex is told the history: neither counts as answered.
 *  With `cursor` for Blood only: the original waits for ever for a Cursor that does not answer. */
scenarios.halted = async (w) => {
  const codex = agent === "codex", hold = `${L}/hold`, t = await w.thread(codex ? { modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" } } : {});
  await w.send(t, codex ? "hello" : "slow one"); if (!codex) { await w.running(t); await sleep(800); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); } await w.idle(t);
  writeFileSync(hold, codex ? "thread/inject_items" : "runCheckpointed");
  try { await w.send(t, "second one", { modelSelection: { instanceId: agent, model: agents[agent][1] } }); await sleep(3000); } finally { rmSync(hold); }
  await w.restart("TERM"); await sleep(2000);
  const home = w.rows("select status s from orchestration_v2_projection_provider_threads where thread_id = ? order by rowid desc", t)[0].s, dropped = w.rows("select count(*) n from orchestration_v2_projection_provider_turns where thread_id = ? and json_extract(payload_json,'$.promptDropped')", t)[0].n;
  const told = w.rows("select json_extract(payload_json,'$.delivery.status') s from orchestration_v2_projection_context_handoffs where thread_id = ?", t).map((r) => r.s).join(), run = w.runs(t).at(-1), is = `${home} dropped=${dropped} told=${told} ${run.status} held=${run.queueHeld === true}`;
  w.log.push(is); if (is !== `idle dropped=0 told=${codex ? "pending" : ""} queued held=true`) throw new Error(is);
};
/** Pi keeps its session: the copy's summary goes to T3's extension there, used at its own compaction or a bare /compact, and taken back when the thread is archived. */
scenarios.packed = async (w) => {
  await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: true } });
  const log = `${L}/home/.fake-pi/log.jsonl`, from = existsSync(log) ? readFileSync(log, "utf8").length : 0;
  try {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "fill 130000"); await w.idle(t, 2); await sleep(2500); await w.send(t, "tidy"); await w.idle(t, 3);
    await w.send(t, "fill 140000"); await w.idle(t, 4); await sleep(2500); await w.send(t, "/compact"); await w.idle(t, 5); await w.send(t, "hello"); await w.idle(t, 6);
    const v = await w.thread(); await w.send(v, "fill 130000"); await w.idle(v); await sleep(2500); await w.cmd("thread.archive", { threadId: v }); await sleep(1500);
    const u = await w.thread(); await w.send(u, "fill 130000"); await w.idle(u); await sleep(2500); await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: false } }); await sleep(1000); await w.send(u, "tidy"); await w.idle(u, 2);
  } finally { await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: false } }); }
  for (const l of readFileSync(log, "utf8").slice(from).trim().split("\n")) { const q = JSON.parse(l); if (q.start) w.log.push(`  start ${q.start.filter((x) => x.startsWith("--")).join(" ")}`); else if (q.type === "compact" || /^\/t3-/.test(q.message ?? "")) w.log.push(`  ${q.type} ${q.customInstructions ?? ""}${(q.message ?? "").replace(/(compaction) (\S{9,})$/, (_, a, b) => `${a} ${Object.entries(JSON.parse(Buffer.from(b, "base64"))).map(([k, x]) => `${k}${/Id|File/.test(k) ? "" : `=${x}`}`).join(" ")}`)}`); }
};
const file = (n, w) => `${L}/${agent}-${n.replace(/[^\w-]+/g, "_").slice(0, 60)}.${w}.txt`;
/** Process ids and ports the fakes put in their names. */
const steady = (l) => l.replace(/fake-acp-[a-z0-9]{2,}-/g, "fake-acp-P-").replace(/_fake[a-z0-9]+x(?=\d{4})/g, "_fakeP").replace(/msg_[0-9a-f]{12}[0-9A-Za-z]{28}/g, "msg_T3").replace(/"pid":\d+/g, '"pid":0')
  .replace(/provider-thread%(25)*3A[0-9a-f]{16,}/g, "provider-thread%3AX").replace(/run-attempt%(25)*3A[0-9a-f]{16,}/g, "run-attempt%3AX").replace(/provider-turn:[0-9a-f]{16,}/g, "provider-turn:X");
/** The numbers in the fakes' ids go on from scenario to scenario in a shared session, so they are counted anew. */
const counted = (text) => { const seen = [...new Set(text.match(/_fakeP\d{4}/g) ?? [])].sort(); return text.replace(/_fakeP\d{4}/g, (v) => `_fake${seen.indexOf(v) + 1}`); };
if (verb === "sum") { execFileSync(process.execPath, [join(here, "runs-sum.mjs"), lab, ...names.map((n) => file(n, "X").slice(L.length + 1, -6))], { stdio: "inherit" }); process.exit(0); }
use({ instanceId: agent, model: agents[agent][1] });
for (const n of names) {
  if (n.startsWith("say:")) scenarios[n] = say(n.slice(4));
  if (n.startsWith("files:")) scenarios[n] = files(n.slice(6));
  if (n.startsWith("steer:")) scenarios[n] = steer(n.slice(6));
  if (n.startsWith("cut:")) scenarios[n] = cut(n.slice(4), "run.interrupt");
  if (n.startsWith("down:")) scenarios[n] = cut(n.slice(5), "thread.stop");
  for (const w of verb === "diff" ? ["orig", "blood"] : [verb]) { const lines = counted((await record(lab, w, n)).map(steady).join("\n")).split("\n"); writeFileSync(file(n, w), lines.join("\n") + "\n"); console.log(`${n} ${w}: ${lines.length} lines in ${file(n, w)}`); }
  if (verb === "diff") execFileSync(process.execPath, [fileURLToPath(import.meta.url), lab, "sum", agent, n], { stdio: "inherit" });
}
process.exit(0);
