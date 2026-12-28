// A stand-in for `pi --mode rpc`: JSON lines on stdin and stdout, as the original's rpc.ts, fakePi.testkit.ts and recorded fixtures show them.
// The words of a prompt pick what the agent does. Sessions are JSONL files in $HOME/.fake-pi.
import { closeSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
const argv = process.argv.slice(2), after = (f) => { const i = argv.indexOf(f); return i < 0 ? undefined : argv[i + 1]; };
if (argv.includes("--version")) { console.log("1.0.0"); process.exit(0); }
if (after("--mode") !== "rpc") { console.error("fake pi only speaks rpc"); process.exit(2); }
const dir = `${process.env.HOME}/.fake-pi`, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), cwd = process.cwd();
mkdirSync(dir, { recursive: true });
const log = (o) => appendFileSync(`${dir}/log.jsonl`, JSON.stringify({ pid: process.pid, ...o }) + "\n");
const T3 = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^T3/.test(k)).map(([k, v]) => [k, /TOKEN/.test(k) ? "(set)" : v]));
log({ start: argv, env: T3 });
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const models = [["openai", "gpt-5", 200000], ["anthropic", "claude-sonnet", 1000000], ["openrouter", "deep/seek", 64000]].map(([provider, id, contextWindow]) => ({ type: "chat", provider, id, name: `${provider} ${id}`, reasoning: true, input: ["text"], contextWindow, maxTokens: 1000 }));
const s = { file: "", entries: [], model: models[0], thinking: "medium", streaming: false, compacting: false, cancelled: false, steers: [], asks: new Map(), tier: "" };
const fresh = () => `${dir}/0001_${randomUUID()}.jsonl`, now = () => new Date().toISOString();
const write = () => { if (!argv.includes("--no-session")) writeFileSync(s.file, [{ type: "session", version: 3, id: randomUUID(), timestamp: now(), cwd }, ...s.entries].map((e) => JSON.stringify(e)).join("\n") + "\n"); };
const load = (file) => readFileSync(file, "utf8").trim().split("\n").slice(1).map((l) => JSON.parse(l));
const add = (e) => { const x = { ...e, id: randomUUID(), parentId: s.entries.at(-1)?.id ?? null, timestamp: now() }; s.entries.push(x); write(); return x; };
const begin = () => { s.file = fresh(); s.entries = []; add({ type: "model_change", provider: s.model.provider, modelId: s.model.id }); };
if (after("--fork")) { s.entries = load(after("--fork")); s.file = fresh(); write(); } else if (after("--session")) { s.file = after("--session"); s.entries = existsSync(s.file) ? load(s.file) : []; } else begin();
const state = () => ({ model: s.model, thinkingLevel: s.thinking, isStreaming: s.streaming, isCompacting: s.compacting, steeringMode: "one-at-a-time", followUpMode: "one-at-a-time", sessionFile: s.file, sessionId: "00000000-0000-4000-8000-000000000002", autoCompactionEnabled: true, messageCount: s.entries.length, pendingMessageCount: s.steers.length });
const usage = { input: 100, output: 20, cacheRead: 10, cacheWrite: 5, totalTokens: 135 };
/** What T3's extension would say of where Pi compacts, once asked. */
const point = (cleared) => { if (s.reports) ui("setStatus", { statusKey: "t3-compaction-point", statusText: JSON.stringify({ model: `${s.model.provider}/${s.model.id}`, tokens: s.model.contextWindow - 16384, cleared: cleared || undefined }) }); };
const ui = (method, o) => out({ type: "extension_ui_request", method, ...o });
const ask = (method, o) => new Promise((done) => { const id = randomUUID(); s.asks.set(id, done); ui(method, { id, ...o }); });
const update = (e, u = usage) => out({ type: "message_update", usage: u, assistantMessageEvent: e });
let calls = 0, async_ = 0;
const text = (t) => ({ content: [{ type: "text", text: t }] });

async function message(parts, o = {}) {
  out({ type: "message_start", message: { role: "assistant", content: [] } });
  for (const [i, [kind, t]] of parts.entries()) {
    update({ type: `${kind}_start`, contentIndex: i }); for (const w of t.match(/\S+\s*/g) ?? []) { update({ type: `${kind}_delta`, contentIndex: i, delta: w }); await sleep(20); }
    update({ type: `${kind}_end`, contentIndex: i, content: t });
  }
  out({ type: "message_end", message: { role: "assistant", content: parts.map(([k, t]) => ({ type: k, [k]: t })), provider: s.model.provider, model: s.model.id, usage, stopReason: "stop", ...o } });
}
async function tool(name, args, result, o = {}) {
  const id = o.id ?? `call-${randomUUID()}-${++calls}`;
  out({ type: "tool_execution_start", toolCallId: id, toolName: name, args, ...o.more }); await sleep(30);
  for (const p of o.partial ?? []) { out({ type: "tool_execution_update", toolCallId: id, toolName: name, args, partialResult: p }); await sleep(30); }
  if (!o.left) { await sleep(20); out({ type: "tool_execution_end", toolCallId: id, toolName: name, result, isError: o.error === true, ...o.more }); await sleep(10); }
  return id;
}
async function compaction(reason, o = {}) {
  s.compacting = true; out({ type: "compaction_start", reason }); await sleep(o.ms ?? 100); s.compacting = false;
  const ready = !o.asked && s.prepared?.sessionFile === s.file && s.entries.some((e) => e.id === s.prepared.leafId) ? s.prepared : undefined; if (!s.cancelled && !o.error) s.prepared = undefined;
  const result = ready ? { summary: ready.summary, firstKeptEntryId: ready.firstKeptEntryId, tokensBefore: 120000, estimatedTokensAfter: ready.estimatedTokensAfter } : { summary: argv.includes("--no-tools") ? "What the copy said." : "What was said.", firstKeptEntryId: s.entries[0]?.id, tokensBefore: 1200, estimatedTokensAfter: 300 };
  out({ type: "compaction_end", reason, aborted: s.cancelled, willRetry: false, ...(s.cancelled ? {} : o.error ? { errorMessage: `Compaction failed: ${o.error}` } : { result }), ...o.more });
  return result;
}
/** What the question tool of the rpiv extension shows. */
const rpiv = { questions: [{ question: "Which way?", header: "Way", options: [{ label: "Left", description: "Go left", preview: "<-" }, { label: "Right", description: "Go right" }] }] };

async function play(words) {
  const has = (w) => new RegExp(`(^|\\W)${w}(\\W|$)`).test(words);
  if (has("status")) { ui("setStatus", { statusKey: "lab", statusText: "\u001b[1mBusy\u001b[0m now" }); await sleep(30); ui("setStatus", { statusKey: "lab", statusText: "Done" }); ui("setStatus", { statusKey: "two", statusText: "x" }); ui("setStatus", { statusKey: "two" }); }
  if (has("notice")) { ui("notify", { message: "Mind the gap", notifyType: "warning" }); ui("notify", { message: "Fine" }); out({ type: "message_end", message: { role: "custom", customType: "summary", content: "A custom message", display: true } }); out({ type: "message_end", message: { role: "custom", content: "hidden", display: false } }); }
  if (has("trouble")) out({ type: "extension_error", extensionPath: "/x/extensions/lint/index.ts", event: "tool_call", error: "It threw" });
  if (has("think")) await message([["thinking", "Weighing the options."], ["text", "Thought it through."]]);
  if (has("tool")) {
    let go = true;
    if (process.env.T3_PI_RUNTIME_MODE === "approval-required") go = (await ask("confirm", { title: "Allow bash?", message: "echo hi" })).confirmed === true;
    if (go) await tool("bash", { command: "echo hi", description: "Say hi" }, { ...text("hi\n"), details: { exitCode: 0 } }, { partial: [text("h"), text("hi\n")] });
    else await tool("bash", { command: "echo hi" }, text("Refused"), { error: true });
  }
  if (has("stream")) await tool("bash", { command: "make" }, { ...text("two\nthré\n"), structuredContent: { exit_code: 0 } }, { partial: [text("one\n"), { ...text("one\ntwo\n") }, { ...text("two\nthré\n"), details: { truncation: { totalBytes: 14 } } }] });
  if (has("badcmd")) await tool("bash", { command: "false" }, { ...text("no such thing"), details: { exitCode: 2 } }, { error: true });
  if (has("edit")) {
    writeFileSync(`${cwd}/src/a.ts`, "export const a = 2;\n");
    await tool("edit", { path: "@src/a.ts" }, { ...text("Edited"), details: { patch: "--- @src/a.ts\n+++ @src/a.ts\n@@ -1 +1 @@\n-export const a = 1;\n+export const a = 2;\n" } });
    writeFileSync(`${cwd}/note.txt`, "note\n");
    await tool("write", { file_path: `${cwd}/note.txt`, content: "note\n" }, text("Wrote"));
    await tool("edit", { path: "gone.txt" }, text("File not found"), { error: true });
    await tool("edit", {}, text("No path"), { error: true });
  }
  if (has("look")) {
    await tool("read", { path: "README.md" }, text("# Lab\n"));
    const image = { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" };
    await tool("read", { path: "@pic.png" }, { content: [{ type: "text", text: "Read image" }, image], structuredContent: { ...image, note: "Read image" } });
    await tool("grep", { pattern: "Lab" }, { ...text("README.md:1"), structuredContent: { hits: 1 } });
    await tool("find", { pattern: "*.ts" }, { content: "src/a.ts", structuredContent: "src/a.ts" });
    await tool("ls", { path: "." }, { content: [] });
  }
  if (has("mcp")) {
    await tool("mcp__linear__get_issue", { id: "A-1" }, { ...text("Issue A-1"), structuredContent: { content: [{ type: "text", text: "Issue A-1" }], structuredContent: { id: "A-1" } }, details: { server: "linear", tool: "get_issue" } });
    await tool("mcp__t3-code__t3_thread_list", {}, text("No"), { error: true });
    const outer = await tool("scout", { q: 1 }, null, { left: true });
    await tool("ls", {}, text("inner"), { more: { parentToolCallId: outer } });
    out({ type: "tool_execution_end", toolCallId: outer, toolName: "scout", result: { ...text("x"), structuredContent: { big: "y".repeat(70000) } }, isError: false });
  }
  if (has("delegate")) {
    const sub = (o) => ({ agent: "scout", task: "Count the files", model: "openai/gpt-5-mini", exitCode: 0, ...o });
    const said = (t) => [{ role: "assistant", content: [{ type: "text", text: t }] }], results = (...r) => ({ ...text("ok"), details: { results: r } });
    if (has("long")) { await tool("subagent", { task: "Count" }, null, { left: true, partial: [results(sub({ messages: said("Counting") }))] }); await sleep(15000); }
    else await tool("subagent", { task: "Count" }, results(sub({ messages: said("There are 3.") }), sub({ agent: "two", exitCode: 1, stderr: "It broke", step: 7 }), sub({ agent: "three", stopReason: "aborted" })), { partial: [results(sub({ messages: said("Counting") })), results(sub({ finished: true, messages: said("There are 3.") }), sub({ agent: "two", step: 7 }), sub({ agent: "four", step: 9 }))], error: has("broken") });
  }
  if (has("background")) {
    const id = `run-${++async_}`, runs = (state, child) => ui("setWidget", { widgetKey: "subagent-async", widgetLines: ["x", `PI_SUBAGENT_ASYNC_JSON:${JSON.stringify({ runs: [{ id, state, children: [{ kind: "step", id: "step-1", agent: "scout", state: child, model: "m" }] }] })}`] });
    await tool("subagent", { task: "Later", async: true }, { ...text("Started"), details: { asyncId: id } }); runs("running", "running");
    setTimeout(async () => { runs("complete", "complete"); if (has("silent")) return; await sleep(200); s.streaming = true; out({ type: "agent_start" }); await message([["text", "The scout is back."]]); add({ type: "message", message: { role: "assistant", content: [{ type: "text", text: "The scout is back." }] } }); out({ type: "agent_end", messages: [] }); s.streaming = false; out({ type: "agent_settled" }); }, 2500);
  }
  if (has("late")) { const id = await tool("bash", { command: "sleep 2" }, null, { left: true }); setTimeout(() => out({ type: "tool_execution_end", toolCallId: id, toolName: "bash", result: { ...text("late"), details: { exitCode: 0 } }, isError: false }), 2500); }
  if (has("ask")) {
    const a = await ask("select", { title: "Pick one", options: ["Red", "Blue", ""] }); await message([["text", `You said ${JSON.stringify(a.value ?? null)}. `]]);
    if (has("more")) {
      const b = await ask("input", { title: "Name?", placeholder: "Your name" }), c = await ask("editor", { title: "Edit", prefill: "draft" });
      await message([["text", `${b.value ?? "none"} ${c.value ?? "none"}`]]);
      await tool("ask_user", rpiv, text("ok"), { left: true });
      const lines = ["1. Left — Go left", "2. Right — Go right"];
      const d = await ask("select", { title: "[Way] Which way?\n\n--- 1. Left preview ---\n<-", options: [...lines, "Other"] }); await message([["text", `${d.value}`]]);
    }
  }
  if (has("expire")) { const a = await ask("confirm", { title: "Quick?", message: "now", timeout: 700 }); await message([["text", `Got ${JSON.stringify(a.cancelled ?? null)}. `]]); }
  const fill = Number(words.match(/fill (\d+)/)?.[1] ?? 0); if (fill) { await message([["text", "Filling. "]], { usage: { ...usage, input: fill - 35, totalTokens: fill } }); await sleep(1500); }
  if (has("tidy")) await compaction("threshold");
  if (has("retry")) {
    out({ type: "auto_retry_start", attempt: 1, maxAttempts: 3, delayMs: 50, errorMessage: "Overloaded" }); await sleep(60);
    out({ type: "auto_retry_start", attempt: 2, maxAttempts: 3, delayMs: 50, errorMessage: "Overloaded again" }); await sleep(60);
    if (has("worn")) { out({ type: "auto_retry_end", success: false, attempt: 3, finalError: "Gave up" }); return "error"; }
    if (!has("quietly")) out({ type: "auto_retry_end", success: true, attempt: 2 });
  }
  if (has("slow")) { await message([["text", "Taking my time. "]]); for (let i = 0; i < 80 && !s.cancelled; i++) await sleep(50); }
  for (const t of s.steers.splice(0)) { out({ type: "message_start", message: { role: "user", content: [{ type: "text", text: t }] } }); if (!s.cancelled) await message([["text", `Steered: ${t} `]]); }
  if (s.cancelled) return "aborted";
  if (has("eof")) { closeSync(1); await sleep(60000); }
  if (has("crash")) { process.stderr.write("pi blew up\n"); process.exit(7); }
  if (has("fail")) { await message([["text", "Oh. "]], { stopReason: "error", errorMessage: "The model gave up" }); return "error"; }
  if (has("limit")) { await message([], { stopReason: "error", errorMessage: "429 Usage limit reached" }); return "error"; }
  if (has("quiet")) return "quiet";
  const reply = `Reply to: ${words.slice(0, 200)}`; await message([["text", reply]]); return reply;
}
const handled = (t) => /^\/(t3-|noop)/.test(t);
async function prompt(q) {
  const t = String(q.message), ok = (disposition) => out({ type: "response", id: q.id, command: "prompt", success: true, data: { disposition } });
  if (t.startsWith("/t3-service-tier")) { s.tier = t.slice(16).trim(); return ok("handled"); }
  if (t.startsWith("/t3-compaction-point")) { s.reports = !/ off$/.test(t); if (s.reports) point(); else ui("setStatus", { statusKey: "t3-compaction-point" }); return ok("handled"); }
  if (t.startsWith("/t3-prepared-compaction")) { const v = t.slice(23).trim(); s.prepared = v ? JSON.parse(Buffer.from(v, "base64")) : undefined; return ok("handled"); }
  if (handled(t)) return ok("handled");
  if (s.compacting) return out({ type: "response", id: q.id, command: "prompt", success: false, error: "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry." });
  if (/refuse/.test(t)) return out({ type: "response", id: q.id, command: "prompt", success: false, error: "No API key" });
  if (s.streaming) { s.steers.push(t); return ok("queued"); }
  s.streaming = true; s.cancelled = false; ok("started"); out({ type: "agent_start" }); point(); out({ type: "turn_start" });
  add({ type: "message", message: { role: "user", content: [{ type: "text", text: t }], timestamp: Date.now() } });
  out({ type: "message_start", message: { role: "user", content: [{ type: "text", text: t }] } }); out({ type: "message_end", message: { role: "user", content: [{ type: "text", text: t }] } });
  const end = await play(t);
  if (!["error", "aborted", "quiet"].includes(end)) add({ type: "message", message: { role: "assistant", content: [{ type: "text", text: end }], timestamp: Date.now() } });
  out({ type: "agent_end", messages: [], willRetry: false }); s.streaming = false; out({ type: "agent_settled", ...(end === "aborted" ? { aborted: true } : {}) });
}
const handle = {
  get_state: () => state(), get_available_models: () => ({ models }), get_commands: () => ({ commands: [{ name: "lint", description: "Lint it", source: "extension" }, { name: "skill:tidy", description: "Tidy up", source: "skill", sourceInfo: { path: "/x/tidy", scope: "user" } }] }),
  new_session() { begin(); return { cancelled: false }; },
  switch_session(q) { if (!existsSync(q.sessionPath)) throw new Error("Session not found"); s.file = q.sessionPath; s.entries = load(s.file); return { cancelled: false }; },
  get_entries(q) { const at = q.since ? s.entries.findIndex((e) => e.id === q.since) : -1; if (q.since && at < 0) throw new Error("Entry not found"); return { entries: s.entries.slice(at + 1), leafId: s.entries.at(-1)?.id ?? null }; },
  get_messages: () => ({ messages: s.entries.filter((e) => e.type === "message").map((e) => e.message) }),
  get_session_stats: () => ({ contextUsage: { tokens: 1234, contextWindow: s.model.contextWindow } }),
  set_model(q) { const m = models.find((x) => x.provider === q.provider && x.id === q.modelId); if (!m) throw new Error(`Model not found: ${q.provider}/${q.modelId}`); s.model = m; s.thinking = "low"; const had = s.prepared !== undefined; s.prepared = undefined; point(had); return m; },
  set_thinking_level(q) { s.thinking = q.level; }, set_session_name() {},
  fork(q) { const i = s.entries.findIndex((e) => e.id === q.entryId); if (i < 0) throw new Error("Invalid entry ID for forking"); s.entries = s.entries.slice(0, i); s.file = fresh(); write(); return { text: "x", cancelled: false }; },
  clear_queue: () => ({ steering: s.steers.splice(0), followUp: [] }), abort() { s.cancelled = true; for (const done of s.asks.values()) done({ cancelled: true }); },
  get_last_assistant_text: () => ({ text: JSON.stringify({ title: "A fake title", branch: "fake-branch", subject: "Fake subject", body: "" }) }),
};
createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  const q = JSON.parse(line); log(q);
  if (q.type === "extension_ui_response") { s.asks.get(q.id)?.(q); s.asks.delete(q.id); return; }
  if (q.type === "prompt") return prompt(q);
  if (q.type === "compact") {
    s.cancelled = false; const small = s.entries.length < 2;
    const r = await compaction("manual", { asked: q.customInstructions, error: small ? "Nothing to compact (session too small)" : undefined, ms: /slow/.test(q.customInstructions ?? "") ? 4000 : 100 });
    if (small || s.cancelled) return out({ type: "response", id: q.id, command: "compact", success: false, error: s.cancelled ? "Compaction cancelled" : "Nothing to compact (session too small)" });
    add({ type: "compaction", summary: r.summary }); return out({ type: "response", id: q.id, command: "compact", success: true, data: r });
  }
  try { if (!handle[q.type]) throw new Error(`Unknown command: ${q.type}`); const data = handle[q.type](q); out({ type: "response", id: q.id, command: q.type, success: true, ...(data === undefined ? {} : { data }) }); }
  catch (e) { out({ type: "response", id: q.id, command: q.type, success: false, error: e.message }); }
}).on("close", () => process.exit(0));
process.on("SIGTERM", () => process.exit(143));
