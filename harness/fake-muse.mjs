// A stand-in for `muse serve`: JSON-RPC lines on stdin and stdout, as the original's fakeMuseHost.ts, its tests and recorded fixtures show them.
// The words of a prompt pick what the agent does. Sessions are JSON files in $FAKE_STATE; FAKE_ACP_LOG=<file> records both directions.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
const argv = process.argv.slice(2), dir = process.env.FAKE_STATE ?? `${process.env.HOME}/.fake-muse`;
if (argv.includes("--version")) { console.log("muse 1.4.6-R2.1"); process.exit(0); }
if (!argv.includes("serve")) { console.error("fake muse only serves"); process.exit(2); }
mkdirSync(dir, { recursive: true });
const probe = argv.includes("--no-session-log"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (d, line) => !probe && process.env.FAKE_ACP_LOG && appendFileSync(process.env.FAKE_ACP_LOG, `${d} ${process.pid} ${line.replace(/Bearer [^"]+/g, "Bearer X")}\n`);
log(">", JSON.stringify({ method: "start", argv, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(T3CODE_THREAD_ID|MUSE_NO_AUTO_UPDATE)$/.test(k)).map(([k]) => [k, "set"])) }));
const out = (o) => { const line = JSON.stringify({ jsonrpc: "2.0", ...o }); log("<", line); process.stdout.write(line + "\n"); };
const effort = ["low", "medium", "high", "xhigh"];
const models = [["muse-spark-1.3", "Muse Spark 1.3", true], ["muse-ember", "muse-ember", false]].map(([modelId, displayLabel, isDefault]) => ({ modelId, displayLabel, providerId: "meta", isDefault, variants: effort, defaultReasoningEffort: "medium", reasoningEffortVariants: effort.map((tier) => ({ tier, description: `${tier} effort` })) }));
const s = { id: "", model: "", items: [], turn: null, steers: [], asks: new Map(), stop: null, queue: [], n: 0, seq: 0 };
const note = (method, params) => out({ method, params: { sessionId: s.id, viewCursor: `v:${s.id}:${++s.seq}`, ...params }, emittedAtMs: Date.now() });
const save = () => writeFileSync(`${dir}/${s.id}.json`, JSON.stringify({ model: s.model, items: s.items }));
const usage = { inputTokens: 100, outputTokens: 20, cachedTokens: 10, cacheReadTokens: 10, cacheWriteTokens: 5, reasoningTokens: 3 };
let requests = 0;

/** One item of a turn, from its start to its end. */
function item(kind, first = {}, o = {}) {
  const it = { itemId: o.id ?? `item-${randomUUID()}`, kind, turnId: o.turn ?? s.turn, revision: 0, status: "inProgress", ...first };
  const put = (method, more = {}) => { Object.assign(it, more); it.revision++; note(method, { item: { ...it } }); };
  put("item/started");
  return { it, put: (more) => put("item/updated", more), delta: (field, delta) => note("item/delta", { itemId: it.itemId, field, delta }), end: (more = {}) => { put("item/completed", { status: "completed", ...more }); s.items.push({ ...it }); } };
}
async function text(t, kind = "agentMessage") {
  const r = kind === "reasoning", i = item(kind, r ? { summary: [""] } : { text: "" });
  for (const w of t.match(/\S+\s*/g) ?? []) { i.delta(r ? "summary.0" : "text", w); await sleep(20); }
  i.end(r ? { summary: [t] } : { text: t });
}
async function tool(name, args, more = {}, o = {}) {
  const i = item("toolCall", { tool: name, callId: `call-${++s.n}`, args: typeof args === "string" ? args : JSON.stringify(args) });
  await sleep(30);
  for (const d of o.deltas ?? []) { i.delta(d[0], d[1]); await sleep(o.ms ?? 30); }
  i.end(more); await sleep(10);
}
const choices = {
  shell: [["allow_once", "Allow once", "approved", "once"], ["prefix", "Always allow here", "approvedPolicyAmendment", "localPersistent"], ["session", "Allow for this session", "approvedForSession", "session"], ["deny", "Deny", "denied", "once"], ["abort", "Reject", "abort", "once"]],
  few: [["allow_once", "Allow once", "approved", "once"], ["abort", "Reject", "abort", "once"]],
};
const approval = (subject, o = {}) => { const approvalId = `approval-${randomUUID()}`; return { approvalId, turnId: s.turn, itemId: approvalId, toolName: "bash", rawArgs: "{}", subject, currentRequirementId: { approvalId, sourceIndex: 0 }, availableChoices: (o.choices ?? choices.shell).map(([choiceId, label, decision, scope]) => ({ choiceId, label, decision, scope })), protectedWrite: false, judgeEscalated: false, ...o.more }; };
/** Asks and waits for the decision, "" when the turn was stopped first. */
async function permit(a) {
  out({ id: ++requests, method: "approval/request", params: { sessionId: s.id, ...a } });
  note("approval/requested", a);
  const said = await new Promise((done) => s.asks.set(a.approvalId, done));
  const c = a.availableChoices.find((x) => x.choiceId === said) ?? { decision: "abort" };
  note("approval/resolved", { approvalId: a.approvalId, itemId: a.itemId, turnId: a.turnId, decision: c.decision, resolvedBy: "user", ...(a.subagentOrigin ? { subagentOrigin: a.subagentOrigin } : {}) });
  return c.decision.startsWith("approved");
}
async function question(questions) {
  const userInputId = `input-${randomUUID()}`;
  note("userInput/requested", { userInputId, turnId: s.turn, questions });
  const said = await new Promise((done) => s.asks.set(userInputId, done));
  note("userInput/settled", { userInputId, turnId: s.turn });
  return said;
}
const agent = (o = {}) => item("subagent", { fallbackText: "Subagent: look", subagentId: `subagent-${++s.n}`, role: "looker", objective: "Look around", controlStatus: "accepted" }, o);

async function play(words, mode) {
  const has = (w) => new RegExp(`(^|\\W)${w}(\\W|$)`).test(words), turn = s.turn;
  if (has("think")) await text("Weighing the options.", "reasoning");
  if (has("tool")) {
    let go = true;
    if (mode === "promptUnmatched") go = await permit(approval({ kind: "shell", command: "echo hi" }));
    if (go) await tool("bash", { command: "echo hi", description: "Say hi" }, { visibleOutput: "hi\n", exitCode: 0 }, { deltas: [["visibleOutput", "h"], ["output", "i\n"]] });
    else await tool("bash", { command: "echo hi" }, { status: "failed", failureReason: "Refused" });
  }
  if (has("bare")) { const i = item("toolCall", { tool: "bash", args: '{"command":"make","description":"Build"}' }); await sleep(30); i.it.tool = i.it.args = undefined; i.end({ visibleOutput: "built" }); }
  if (has("badcmd")) await tool("exec_command", { cmd: "false" }, { status: "failed", failureReason: "exit 2", visibleOutput: "no such thing", exitCode: 2 });
  if (has("shell")) { const i = item("userShell", { commandText: "ls" }); i.end({ visibleOutput: "a\nb" }); }
  if (has("edit")) {
    if (existsSync("src/a.ts")) writeFileSync("src/a.ts", "export const a = 2;\n");
    await tool("edit", { file_path: "src/a.ts", old_string: "export const a = 1;", new_string: "export const a = 2;" }, { visibleOutput: "Edited" });
    writeFileSync("note.txt", "note\n");
    await tool("write", { path: "note.txt", content: "note\n" }, { visibleOutput: "Wrote" });
    await tool("apply_patch", { filePath: "x.txt", patch: "@@ -1 +1 @@" }, { status: "failed" });
    await tool("edit", {}, { visibleOutput: "No path" });
  }
  if (has("web")) {
    await tool("web_search", { query: "blood" }, { visibleOutput: JSON.stringify({ results: [{ url: "https://a.invalid", title: "A", snippet: "about" }, { title: " " }] }) });
    await tool("web_fetch", { url: "https://a.invalid/x", urls: ["https://b.invalid/y?z=1", "nope"] }, { visibleOutput: "A page" });
    await tool("browse", "{", { status: "cancelled" });
  }
  if (has("other")) { await tool("lookup", { id: 1 }, { visibleOutput: "one" }); await tool("lookup", "not json", { text: "plain" }); await tool("lookup", { id: 2 }, { status: "odd" }); await tool("write_todos", {}, { status: "failed", failureReason: "bad list" }); }
  if (has("todo")) {
    await tool("write_todos", {}, {});
    note("session/todoListChanged", { items: [{ text: " First ", status: "inProgress" }, { text: "Second", status: "pending" }, { text: "Dropped", status: "cancelled" }] }); await sleep(40);
    note("session/todoListChanged", { items: [{ text: "First", status: "completed" }, { text: "Second", status: "completed" }] });
  }
  if (has("usage")) {
    note("session/contextUsage", { usedTokens: 1200, windowTokens: 200000, pressure: "normal" });
    for (let i = 0; i < 2; i++) note("session/tokenUsage", { turnId: turn, modelId: s.model, usage, promptTokens: 100, totalTokens: 120 });
  }
  if (has("plan")) out({ method: "usage/changed", params: { observedAtMs: Date.UTC(2099, 0, 1), tier: "Pro", window: { usedPercent: 40, windowDurationMins: 300, resetsAtMs: Date.UTC(2099, 0, 2) }, weekly: { usedPercent: 100, resetsAtMs: Date.UTC(2099, 0, 5) } } });
  if (has("retry")) for (let attempt = 1; attempt < 3; attempt++) { note("turn/modelRetryScheduled", { turnId: turn, attempt, nextAttempt: attempt + 1, maxAttempts: 4, errorKind: "overloaded", ...(attempt === 1 ? { httpStatus: 529 } : { reason: "Busy" }), retryDelayMs: 1500 * attempt, sourceRange: { first: { id: `r${attempt}` } } }); await sleep(60); }
  if (has("odd")) { note("session/contextUsage", { usedTokens: "many" }); note("session/branchChanged", { branch: "main" }); note("item/delta", { itemId: "none", delta: "x" }); }
  if (has("gap")) { note("view/gap", {}); return; }
  if (has("garbled")) { note("item/started", { item: { kind: "agentMessage" } }); return; }
  if (has("question") || has("ask")) {
    const a = await question([
      { id: "q1", header: "Way", question: "Which way?", options: [{ label: "Left", description: "Go left" }, { label: "Right" }], selection: { mode: "single" } },
      { id: "q2", header: "", question: "Which ones?", options: [{ label: "One" }, { label: "Two" }], selection: { mode: "multiple", minSelections: 1, maxSelections: 2 } },
    ]);
    if (s.turn !== turn || a === undefined) return; await text(`You said ${JSON.stringify(a)}.`);
  }
  if (has("approve") || has("files")) {
    await permit(approval({ kind: "fileAccess", access: "read", path: "/etc/hosts" }, { choices: choices.few }));
    await permit(approval({ kind: "fileAccess", access: "write", path: "a.txt" }));
    await permit(approval({ kind: "network", host: "a.invalid" }));
    await permit(approval({ kind: "mcp" }, { more: { toolName: "lookup" } }));
  }
  if (has("agent")) {
    const i = agent({ id: `agent-${randomUUID()}` }); await sleep(40); i.put({ childSessionId: `child-${i.it.itemId}`, controlStatus: "running" }); await sleep(60);
    if (has("later")) setTimeout(async () => { i.end({ controlStatus: "resultReady", result: { summary: "Looked", text: "Looked around." } }); if (!has("silent")) await report("The agent is back."); }, 900);
    else if (has("broken")) i.end({ status: "failed", failureReason: "It fell" });
    else { i.put({ controlStatus: "resultReady", result: { summary: "Looked" } }); await sleep(30); i.end({ result: { summary: "Looked", text: "Looked around." } }); }
  }
  if (has("workflow")) {
    await tool("workflow", {}, {});
    const kid = (childId, o) => ({ childId, attempt: 1, status: "scheduled", ...o }), i = item("workflow", { fallbackText: "Workflow: made", workflowRunId: "w", entryId: "ping-pong", children: [] });
    i.put({ children: [kid("k1", { label: "ping" }), kid("k2")] }); await sleep(40); i.put({ children: [kid("k1", { label: "ping", status: "running" }), kid("k2")] });
    const over = () => i.end({ finalSummary: "Both done", children: [kid("k1", { label: "ping", status: "terminal", terminal: "completed" }), kid("k2", { status: "terminal", terminal: "failed", failureReason: "No" })] });
    if (has("hangs")) { /* until the turn ends */ } else if (has("later")) setTimeout(async () => { over(); await report("The workflow is over."); }, 900); else { await sleep(40); over(); }
  }
  if (has("inner")) { const a = approval({ kind: "shell", command: "date" }, { choices: choices.few, more: { subagentOrigin: { subagentId: "subagent-1" } } }); if (await permit(a)) await text("The child went on."); }
  if (has("crash")) { console.error("fake muse lost its mind"); process.exit(3); }
  if (has("drop")) { try { (await import("node:fs")).closeSync(1); } catch { /* closed */ } process.stdout.end(); return; }
  if (has("fail")) return { terminal: "failed", error: { message: "The model gave up" } };
  if (has("reasoned")) return { terminal: "failed", reason: "maxTurns" };
  if (has("quota")) return { terminal: "failed", error: { message: "Out of quota", quota: { resetsAtMs: Date.UTC(2099, 0, 3) } } };
  if (has("limit")) return { terminal: "failed", error: { message: "HTTP 429: usage limit, resets at 2099-01-04T00:00:00Z" } };
  if (has("cancelled")) return { terminal: "cancelled" };
  if (has("slow") || has("hang")) {
    const i = item("agentMessage", { text: "" });
    for (let k = 0; k < (has("hang") ? 400 : 60) && s.turn === turn; k++) { i.delta("text", `${k} `); await sleep(100); if (s.steers.length) break; }
    if (s.turn !== turn) return; i.end({ text: "Took a while." });
    for (const t of s.steers.splice(0)) await text(`Steered: ${t}`);
    return {};
  }
  if (has("late")) setTimeout(() => void report("A report from later."), 700);
  if (has("lateask")) setTimeout(() => void report("inner"), 700);
  await text(has("think") ? "Thought it through." : `Reply to: ${words}`);
  return has("usage") ? { usage: { ...usage, inputTokens: 200 } } : {};
}
/** A turn Muse begins by itself. */
async function report(words) {
  const turnId = `report-${randomUUID()}`, was = s.turn;
  s.turn = turnId; note("turn/started", { turnId }); await sleep(30);
  await text(words); note("turn/completed", { turnId, terminal: "completed" }); s.turn = was; save();
}
async function run(turnId, words, mode) {
  s.turn = turnId; s.steers = [];
  note("session/statusChanged", { status: "running" }); note("turn/started", { turnId, commandId: turnId });
  const u = item("userMessage", { text: words }); u.end(); const r = item("reminderChild", { fallbackText: "Reminder" }); r.end();
  const end = await play(words, mode); if (!end || s.turn !== turnId) return;
  s.turn = null; note("turn/completed", { turnId, terminal: "completed", ...end }); save();
}

createInterface({ input: process.stdin }).on("line", async (line) => {
  log(">", line); const { id, method, params: p = {} } = JSON.parse(line); if (method === undefined || id === undefined) return;
  const ok = (result = {}) => out({ id, result: { ...(p.commandId ? { commandId: p.commandId, status: "accepted" } : {}), ...result } });
  const no = (message, kind = "invalidRequest", code = -32602) => out({ id, error: { code, message, data: { kind } } });
  const session = () => ({ session: { sessionId: s.id, modelId: s.model, activeTurnId: null, status: "idle" } });
  switch (method) {
    case "initialize": return ok({ serverInfo: { name: "muse", version: "1.4.6" }, museHome: dir, schema: { version: 1, fingerprint: "sha256:fake" }, grantedCapabilities: p.capabilities?.requestedCapabilities ?? [] });
    case "model/list": return ok({ providerId: "meta", models });
    case "session/start": s.id = p.sessionId; s.model = p.modelId ?? models[0].modelId; s.mode = p.approvalMode; save(); note("session/started", session()); return ok(session());
    case "session/resume": {
      if (!existsSync(`${dir}/${p.sessionId}.json`)) return no("no such session", "sessionNotFound", -32004);
      s.id = p.sessionId; Object.assign(s, JSON.parse(readFileSync(`${dir}/${s.id}.json`, "utf8"))); return ok({ ...session(), history: { items: null, noneReason: "excluded" } });
    }
    case "session/setApprovalMode": s.mode = p.mode; return ok();
    case "session/setModel": if (p.model.modelId === "gone") return no("model gone is not available"); s.model = p.model.modelId; return ok();
    case "session/read": return ok({ ...session(), history: { items: s.items } });
    case "session/compact": {
      if (!s.items.some((i) => i.kind === "agentMessage")) return ok({ status: "noop", reason: "Nothing to compact." });
      ok(); const i = item("compaction", { trigger: "manual" }, { turn: p.commandId }); s.stop = () => i.end({ status: "cancelled" }); await sleep(s.items.some((x) => /hold/.test(x.text ?? "")) ? 60000 : 150); i.end({ outcome: "compacted", text: "What was said." }); return;
    }
    case "turn/start": {
      const words = p.displayText.split("\nUser message:\n").at(-1); // not what a handoff says
      if (/late refuse/.test(words)) await sleep(400);
      if (/refuse/.test(words)) return no("the turn was refused");
      if (/overloaded/.test(words) && !s.busy) { s.busy = true; return out({ id, error: { code: -32001, message: "overloaded", data: { kind: "overloaded" } } }); }
      if (/foreign/.test(words)) return ok({ turnId: "someone-else" });
      ok({ turnId: p.commandId, startedNewTurn: true, disposition: "started" }); return void run(p.commandId, words, s.mode);
    }
    case "turn/steer": if (p.expectedTurnId !== s.turn) return no("the turn is over", "turnNotActive"); s.steers.push(p.input.map((x) => x.text ?? x.type).join(" ")); return ok({ turnId: s.turn });
    case "turn/interrupt": { ok({ turnId: p.turnId }); if (s.turn !== p.turnId) return; s.turn = null; await sleep(20); note("turn/completed", { turnId: p.turnId, terminal: "cancelled", reason: "interrupted" }); for (const done of s.asks.values()) done(undefined); s.asks.clear(); return save(); }
    case "approval/decide": ok({ approvalId: p.approvalId, terminal: true }); s.asks.get(p.approvalId)?.(p.choiceId); return void s.asks.delete(p.approvalId);
    case "userInput/answer": ok(); s.asks.get(p.userInputId)?.(p.answers); return void s.asks.delete(p.userInputId);
    default: return no(`method not found: ${method}`, "methodNotFound", -32601);
  }
}).on("close", () => { if (!probe) note("session/closed", { reason: "hostShutdown" }); process.exit(0); });
