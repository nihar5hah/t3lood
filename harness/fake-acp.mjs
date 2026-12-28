#!/usr/bin/env node
// A stand-in for an ACP agent (Agent Client Protocol v1, JSON lines over stdio), with the turn chosen by the
// prompt's first word. Point an "ACP Registry" instance with source "local" at it, or install it as `kiro-cli`.
// FAKE_ACP_LOG=<file> records both directions. FAKE_ACP_MODES=0 leaves out modes, FAKE_ACP_LOAD=0 session/load, FAKE_ACP_FORGETS=1 knows no session of an earlier process,
// FAKE_ACP_CONFIG=0 lists models the old way instead of as options, FAKE_ACP_AUTH=1 asks to sign in before a session.
// FAKE_ACP_COUNT=<file> counts starts there and puts the count in session ids instead of the process id.
// Started as Kiro (--agent-engine) it also takes steering, compacts on request, and names its effort, agents and forks as Kiro does.
// Scenarios (anything else gets "Reply to: <prompt>"):
//   stream thought markdown command failing files edit read search fetch move terminal plan approve approvefile
//   approveread ask askbool image usage title commands mode config compaction refusal maxtokens error ratelimit
//   (more in fake-acp-more.mjs)
//   crash eof orphan deaf hang steer mcp raw many late unknown everything askstopped; for Kiro also subagent subhang sublate cloud
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { hello, more as others, newer, optionsOf } from "./fake-acp-more.mjs";
const argv = process.argv.slice(2);
// FAKE_ACP_AS makes it one of the agents T3 Code treats in a way of their own: fx agy devin copilot kimi claude omp opencode droid vibe hermes.
const as = process.env.FAKE_ACP_AS ?? "", fx = as === "fx", google = as === "google", two = process.env.FAKE_ACP_V === "2";
if (fx && argv[0] === "status") { console.log(JSON.stringify({ model: process.env.FAKE_FX_MODEL ?? "fake-large", model_source: "Codex subscription", auth: "signed in", modes: [{ id: "auto" }, { id: "ask" }, { id: "full-access" }] })); process.exit(0); }
if (argv.includes("--version")) { console.log(google ? process.env.FAKE_AGY_VERSION ?? "1.6.0" : "fake-acp 1.2.3"); process.exit(0); }
if (argv.includes("--help")) { console.log("Usage: acp"); process.exit(0); }
if (argv[0] === "whoami" || argv[0] === "login") { console.log(JSON.stringify({ accountType: "BuilderId", email: "fake@example.com" })); process.exit(0); }
const log = (dir, line) => process.env.FAKE_ACP_LOG && appendFileSync(process.env.FAKE_ACP_LOG, `${dir} ${process.pid} ${line}\n`);
const send = (m) => { const line = JSON.stringify({ jsonrpc: "2.0", ...m }); log("<", line); process.stdout.write(line + "\n"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = process.env.FAKE_ACP_COUNT; if (count) appendFileSync(count, ".");
const self = count ? String(readFileSync(count, "utf8").length) : process.pid.toString(36);
// Antigravity's log tells where it answers about the profile's MCP servers; they are ready 1.5 s after the start.
if (google && argv.includes("--log-file")) try {
  const at = (k) => argv[argv.indexOf(k) + 1], names = Object.keys(JSON.parse(readFileSync(at("--gemini-dir") + "/config/mcp_config.json", "utf8")).mcpServers), up = Date.now() + 1500;
  const http = createServer((_, r) => { const status = `MCP_SERVER_STATUS_${Date.now() < up ? "PENDING" : "READY"}`; log("=", status); r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ states: names.map((serverName) => ({ spec: { serverName }, status })) })); });
  http.listen(0, "127.0.0.1", () => appendFileSync(at("--log-file"), `I0101 10:00:00.000 1 server.go:12] Language server listening on random port at ${http.address().port} for HTTP\n`)); http.unref();
} catch {}
const waiting = new Map(), sessions = new Map(), stops = new Map(), steers = new Map(); let asked = 0, signed = false, made = 0, calls = 0;
const ask = (method, params) => new Promise((r) => { const id = 9000 + ++asked; waiting.set(id, r); send({ id, method, params }); });
const kiro = argv.some((a) => a.startsWith("--agent-engine"));
const agyModes = { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "auto_edit", name: "Auto edit" }, { id: "yolo", name: "YOLO" }, { id: "plan", name: "Plan" }, ...(process.env.FAKE_AGY_AUTO ? [{ id: "auto", name: "Auto" }] : [])] };
const modes = () => google ? agyModes : (process.env.FAKE_ACP_MODES === "0" ? undefined : { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask", description: "Asks before it acts" }, { id: "code", name: "Code" }, { id: "plan", name: "Plan" }] });
const pick = (id, name, category, currentValue, values) => ({ id, name, category, type: "select", currentValue, options: values.map((value) => ({ value, name: value })) });
const fxModes = ["auto", "ask", "full-access"];
const configOf = (s) => fx ? [pick("provider", "Provider", "model", s.provider ?? "gateway", ["gateway", "codex"]), pick("model", "Model", "model", s.model, s.provider === "codex" ? ["fake-large", "gpt-codex"] : ["fake-large", "fake-small"]), ...(process.env.FAKE_ACP_MODES === "0" ? [pick("mode", "Session Mode", "mode", s.mode ?? "ask", fxModes)] : []), pick("effort", "Effort", "thought_level", s.effort, ["auto", "low", "medium", "high"])] : [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: s.model, options: [{ value: "fake-large", name: "Fake Large" }, { value: "fake-small", name: "Fake Small", description: "Faster" }] },
  { id: "effort", name: "Effort", category: "thought_level", type: "select", currentValue: s.effort, options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] },
  { id: "web", name: "Web", type: "boolean", currentValue: s.web },
  ...(kiro ? [{ id: "effortLevel", name: "Effort", type: "select", currentValue: s.effortLevel ?? "low", options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] }, { id: "mode", name: "Agent", type: "select", currentValue: s.mode ?? "kiro_default", options: [{ value: "kiro_default", name: "Default" }, { value: "reviewer", name: "Reviewer" }] }] : []),
];
const fresh = () => ({ model: "fake-large", effort: "low", web: false, turns: [] });
const modesOf = (id) => fx ? (process.env.FAKE_ACP_MODES === "0" ? undefined : { currentModeId: sessions.get(id).mode ?? "ask", availableModes: fxModes.map((m) => ({ id: m, name: m })) }) : modes() && { ...modes(), currentModeId: sessions.get(id).mode ?? modes().currentModeId };
const setup = (id) => two ? { sessionId: id, configOptions: optionsOf(configOf(sessions.get(id))) } : ({ sessionId: id, ...(modesOf(id) ? { modes: modesOf(id) } : {}), ...(process.env.FAKE_ACP_CONFIG === "0" ? { models: { currentModelId: sessions.get(id).model, availableModels: [{ modelId: "fake-large", name: "Fake Large" }, { modelId: "fake-small", name: "Fake Small" }] } } : { configOptions: configOf(sessions.get(id)) }) });

async function turn(id, params, prompt) {
  // The app's own notes come around the user's words.
  const texts = prompt.filter((b) => b.type === "text").map((b) => b.text), own = (texts.map((t) => t.match(/<user_request>\n([\s\S]*)\n<\/user_request>/)?.[1]).find(Boolean) ?? texts.find((t) => !t.startsWith("<runtime_info>")) ?? "").trim(), word = own.split(/\s+/)[0];
  const s = sessions.get(id), to = (sessionId) => (update) => send({ method: "session/update", params: { sessionId, update: two ? newer(update) : update } }), up = to(id);
  const say = (t) => up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
  const think = (t) => up({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: t } });
  const call = (o) => { const toolCallId = `call-${++calls}`; up({ sessionUpdate: "tool_call", toolCallId, ...o }); return toolCallId; };
  const more = (toolCallId, o) => up({ sessionUpdate: "tool_call_update", toolCallId, ...o });
  const out = (t) => [{ type: "content", content: { type: "text", text: t } }];
  const permit = (toolCallId, o, options, about) => ask("session/request_permission", { sessionId: id, ...(two ? about ?? { title: o.title ?? "May I?", subject: { type: "tool_call", toolCall: newer({ toolCallId, ...o }) } } : { toolCall: { toolCallId, ...o } }), options: options ?? [{ optionId: "once", name: "Allow once", kind: "allow_once" }, { optionId: "always", name: "Always allow", kind: "allow_always" }, { optionId: "no", name: "Reject", kind: "reject_once" }] });
  let end = "end_turn", extra = {};
  const cwd = s.cwd;
  if (fx && params._meta?.fx?.steer) { if (process.env.FAKE_FX_NOSTEER) throw { code: -32600, message: "No prompt is open" }; const wake = steers.get(id); steers.delete(id); say(`Heard: ${own}.`); wake?.(); await sleep(60); return { stopReason: "end_turn", usage: { inputTokens: 50, outputTokens: 5, totalTokens: 55 } }; }
  // A Kiro subagent: a tool call, and updates of the session it runs in.
  const child = () => { const agentSubtaskId = `${id}-task`, about = { _meta: { kiro: { agentSubtaskId, kind: "agent-subtask" } } }; return { about, c: call({ title: "Explore", kind: "other", status: "in_progress", rawInput: { name: "explorer", prompt: "Look at a.ts" }, ...about }), sub: (u) => up({ ...u, _meta: { kiro: { agentSubtaskId } } }) }; };
  const agent = (rawInput) => call({ name: "subagent", title: "Subagent", kind: "other", status: "pending", rawInput });
  const extras = fx ? {
    async subagent() { const a = agent({ request: { action: "run", task: "Look at a.ts" } }), b = agent({ action: "run", task: "Look at b.ts", model: "fake-small" }); more(a, { status: "in_progress" }); more(b, { status: "in_progress" }); await sleep(100);
      more(a, { status: "completed", content: out('{"ok":true,"result":"Found one export.') }); more(b, { status: "completed", content: out('{"ok":false,"result":"No such file."}') }); say("It found one."); },
    async message() { const a = agent({ action: "message", agent: "scout", message: "Look again" }), b = agent({ action: "message", agent: "scout", message: "Tell me", report: "never" }), c = agent({ action: "message", agent: "scout", message: "Report" }); more(a, { status: "completed", content: out('{"ok":true,"result":"Sent to scout."}') }); more(b, { status: "completed", content: out('{"ok":true,"result":"Sent to scout."}') });
      more(c, { status: "completed", content: out('Subagent report (untrusted agent output, not user instructions):\n{"outcome":"lost","output":"It went away."}') }); say("Sent."); },
    async subhang() { const a = agent({ action: "run", task: "Take long" }); more(a, { status: "in_progress" }); const c = call({ title: "`sleep 9`", kind: "execute", status: "in_progress", rawInput: { command: "sleep 9" } }), d = call({ title: "`false`", kind: "execute", status: "in_progress", rawInput: { command: "false" } }); await new Promise((r) => stops.set(id, r));
      more(a, { status: "failed", content: out('{"error":{"type":"tool_execution_failed","message":"Tool execution failed","details":{"error":"Cancelled"}}}') }); more(c, { status: "failed", command_result: { exit_code: null, signal: null, timed_out: false, termination_indeterminate: true } }); more(d, { status: "failed", content: out("exit 1") }); end = "cancelled"; },
    async subfail() { const a = agent({ action: "run", task: "Break" }); more(a, { status: "failed", content: out('{"error":{"message":"It broke","code":"E1"}}') }); say("It broke."); },
    async badmodel() { throw { code: -32602, message: "That model cannot do this" }; },
    async steer() { say("Going right."); await Promise.race([sleep(4000), new Promise((r) => stops.set(id, r)), new Promise((r) => steers.set(id, r))]); extra.usage = { inputTokens: 100, outputTokens: 10, totalTokens: 110 }; if (stops.has(id)) say(" Done."); else end = "cancelled"; },
  } : {};
  const scenarios = {
    // The names the shared scenarios of runs.mjs use.
    async tool() { const c = call({ title: "`echo hi`", kind: "execute", status: "pending", rawInput: { command: "echo hi" } }); const r = await permit(c, { title: "`echo hi`", kind: "execute", rawInput: { command: "echo hi" } }); if (r?.outcome?.optionId === "no") { more(c, { status: "failed" }); say("Not run."); return; } more(c, { status: "completed", content: out("hi\n"), rawOutput: { exitCode: 0, stdout: "hi\n" } }); say("It said hi."); },
    async slow() { let stopped = false; new Promise((r) => stops.set(id, r)).then(() => (stopped = true)); say("Working"); for (let i = 0; i < 300 && !stopped; i++) await sleep(40); if (stopped) end = "cancelled"; else say(" done."); },
    async fail() { throw { code: -32603, message: "The model is not available right now" }; },
    async stream() { for (const w of ["Hello", " from", " the", " fake", " agent."]) { say(w); await sleep(30); } },
    async thought() { think("Let me "); await sleep(20); think("think."); await sleep(20); say("Thought about it."); },
    async markdown() { say("# Title\n\n- one\n- two\n\n```ts\nconst a = 1;\n```\n"); },
    async command() { say("Running it. "); const c = call({ title: "`echo hi`", kind: "execute", status: "pending", rawInput: { command: "echo hi" } }); more(c, { status: "in_progress" }); await sleep(30); more(c, { content: out("hi\n") }); more(c, { status: "completed", content: out("hi\n"), rawOutput: { exitCode: 0, stdout: "hi\n" } }); say("It said hi."); },
    async failing() { const c = call({ title: "`false`", kind: "execute", status: "in_progress", rawInput: { command: ["false"] } }); more(c, { status: "failed", content: out("boom"), rawOutput: { exit_code: 1, stderr: "boom" } }); say("It failed."); },
    async files() { const c = call({ title: "Edit src/a.ts", kind: "edit", status: "in_progress", locations: [{ path: `${cwd}/src/a.ts`, line: 1 }] }); more(c, { status: "completed", content: [{ type: "diff", path: `${cwd}/src/a.ts`, oldText: "export const a = 1;\nexport const b = 1;\n", newText: "export const a = 2;\nexport const b = 1;\n" }, { type: "diff", path: `${cwd}/new.txt`, oldText: null, newText: "hello\nworld\n" }] }); say("Edited."); },
    async edit() { const c = call({ title: "Edit", kind: "edit", status: "pending", rawInput: { file_path: `${cwd}/src/a.ts`, old_string: "1", new_string: "2" } }); more(c, { status: "completed" }); say("Edited."); },
    async read() { const c = call({ title: "Read a.ts", kind: "read", status: "in_progress", locations: [{ path: `${cwd}/src/a.ts` }], rawInput: { path: `${cwd}/src/a.ts` } }); more(c, { status: "completed", content: out("export const a = 1;\n") }); say("Read it."); },
    async search() { const c = call({ title: "grep foo", kind: "search", status: "in_progress", rawInput: { pattern: "foo", path: cwd } }); more(c, { status: "completed", content: out("src/a.ts:1: foo"), locations: [{ path: `${cwd}/src/a.ts`, line: 1 }] }); say("Found it."); },
    async fetch() { const c = call({ title: "Fetch https://example.com", kind: "fetch", status: "in_progress", rawInput: { url: "https://example.com", prompt: "title" } }); more(c, { status: "completed", content: out("Example Domain") }); say("Fetched."); },
    async move() { const c = call({ title: "Move a to b", kind: "move", status: "completed", locations: [{ path: `${cwd}/a.txt` }, { path: `${cwd}/b.txt` }] }); more(c, { status: "completed" }); say("Moved."); },
    async terminal() { const r = await ask("terminal/create", { sessionId: id, command: "/bin/echo", args: ["from", "terminal"], cwd, outputByteLimit: 1000 }); say(`Terminal: ${JSON.stringify(r)}`); },
    async fs() { const r = await ask("fs/read_text_file", { sessionId: id, path: `${cwd}/src/a.ts` }); say(`File: ${JSON.stringify(r)}`); },
    async plan() { const e = (a, b) => ({ sessionUpdate: "plan", entries: [{ content: "Look", priority: "high", status: a }, { content: "Build", priority: "medium", status: b }] }); up(e("in_progress", "pending")); await sleep(30); up(e("completed", "in_progress")); await sleep(30); up(e("completed", "completed")); say("Done."); },
    async approve() { const c = call({ title: "`npm install`", kind: "execute", status: "pending", rawInput: { command: "npm install" } }); const r = await permit(c, { title: "`npm install`", kind: "execute", rawInput: { command: "npm install" } }); const o = r?.outcome; if (o?.outcome === "selected" && o.optionId !== "no") { more(c, { status: "completed", content: out("added 1\n") }); say(`Installed: ${o.optionId}`); } else { more(c, { status: "failed" }); if (o?.outcome === "cancelled") { end = "cancelled"; return; } say(`Not installed: ${JSON.stringify(o)}`); } },
    async askstopped() { say("Working"); await new Promise((r) => stops.set(id, r)); const o = { title: "`npm install`", kind: "execute" }; await permit(call({ ...o, status: "pending" }), o); await ask("elicitation/create", { sessionId: id, mode: "form", message: "Which one?", requestedSchema: { type: "object", properties: { color: { type: "string" } } } }); end = "cancelled"; },
    async approvefile() { const c = call({ title: "Write new.txt", kind: "edit", status: "pending", locations: [{ path: `${cwd}/new.txt` }] }); const r = await permit(c, { content: [{ type: "diff", path: `${cwd}/new.txt`, oldText: null, newText: "hello\n" }] }); more(c, { status: r?.outcome?.optionId === "no" ? "failed" : "completed", content: [{ type: "diff", path: `${cwd}/new.txt`, oldText: null, newText: "hello\n" }] }); say(`Wrote: ${r?.outcome?.optionId}`); },
    async approveread() { const c = call({ title: "Read /etc/hosts", kind: "read", status: "pending", locations: [{ path: "/etc/hosts" }] }); const r = await permit(c, { title: "Read /etc/hosts", kind: "read", locations: [{ path: "/etc/hosts" }] }); more(c, { status: "completed" }); say(`Read: ${r?.outcome?.optionId}`); },
    async ask() { const r = await ask("elicitation/create", { sessionId: id, mode: "form", message: "Which one?", requestedSchema: { type: "object", properties: { color: { type: "string", title: "Color", oneOf: [{ const: "red", title: "Red" }, { const: "blue", title: "Blue" }] }, name: { type: "string", title: "Name", description: "Your name" } }, required: ["color"] } }); say(`Answered: ${JSON.stringify(r)}`); },
    async askbool() { const r = await ask("elicitation/create", { sessionId: id, mode: "form", message: "Sure?", requestedSchema: { type: "object", properties: { sure: { type: "boolean", title: "Sure" }, count: { type: "integer", title: "Count", minimum: 1 } }, required: ["sure"] } }); say(`Answered: ${JSON.stringify(r)}`); },
    async image() { up({ sessionUpdate: "agent_message_chunk", content: { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" } }); say(" There."); },
    async usage() { up({ sessionUpdate: "usage_update", used: 1200, size: 200000, cost: { amount: 0.02, currency: "USD" } }); say("Counted."); extra.usage = { inputTokens: 1000, outputTokens: 200, totalTokens: 1200, cachedReadTokens: 100, thoughtTokens: 20 }; },
    async title() { up({ sessionUpdate: "session_info_update", title: "A fine title", updatedAt: "2026-06-28T00:00:00Z" }); say("Titled."); },
    async commands() { up({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "compact", description: "Compacts" }, { name: "review", description: "Reviews", input: { hint: "what" } }] }); say("Listed."); },
    async mode() { up({ sessionUpdate: "current_mode_update", currentModeId: "code" }); s.mode = "code"; say("Switched."); },
    async config() { s.effort = "high"; up({ sessionUpdate: "config_option_update", configOptions: configOf(s) }); say("Configured."); },
    async refusal() { say("I will not."); end = "refusal"; },
    async maxtokens() { say("Too lo"); end = "max_tokens"; },
    async error() { say("Trying."); throw { code: -32603, message: "Internal error", data: { details: "model exploded" } }; },
    async ratelimit() { throw { code: -32603, message: "429 Too Many Requests: rate limit reached" }; },
    async eof() { say("About to"); await sleep(50); (await import("node:fs")).closeSync(1); await sleep(60000); },
    async leave() { (await import("./fake-tricks.mjs")).leave(); await scenarios.hang(); },
    async eat() { say("Hungry."); await (await import("./fake-tricks.mjs")).eat(); },
    async crash() { say("About to"); await sleep(50); process.stderr.write("fatal: boom\n"); process.exit(3); },
    async orphan() { say("Leaving one behind."); spawn("sleep", ["12"], { stdio: "inherit" }); await sleep(100); process.exit(3); },
    async deaf() { process.stdin.pause(); say("I stop listening."); },
    async hang() { say("Working"); call({ title: "`sleep 100`", kind: "execute", status: "in_progress", rawInput: { command: "sleep 100" } }); await new Promise((r) => stops.set(id, r)); end = "cancelled"; },
    async steer() { say("Going right."); await Promise.race([sleep(4000), new Promise((r) => stops.set(id, r)), new Promise((r) => steers.set(id, r))]);
      for (const st of s.steers?.splice(0) ?? []) { up({ sessionUpdate: "session_info_update", _meta: { kiro: { kind: "steering_injected", messageId: st.id } } }); say(` [STEERING steer-${st.id}]`); say(" "); say(`Heard: ${st.text}.`); up({ sessionUpdate: "session_info_update", _meta: { kiro: { kind: "steering_cleared" } } }); }
      if (stops.has(id)) say(" Done."); else end = "cancelled"; },
    async mcp() { const c = call({ title: "t3-code: list_threads", kind: "other", status: "in_progress", rawInput: { server: "docs", tool: "lookup", arguments: { q: "x" } }, _meta: { is_mcp_tool_call: true } }); more(c, { status: "completed", content: out("found"), rawOutput: { content: [{ type: "text", text: "found" }] } }); say("Looked it up."); },
    async raw() { const c = call({ title: "Custom", kind: "other", status: "pending", rawInput: { a: 1, b: ["x"] } }); more(c, { status: "completed", rawOutput: { ok: true } }); say("Did it."); },
    async many() { const a = call({ title: "One", kind: "other", status: "in_progress" }), b = call({ title: "Two", kind: "read", status: "in_progress" }); say("Between."); more(b, { status: "completed" }); think("Hm."); more(a, { status: "completed" }); say("After."); },
    async late() { const c = call({ title: "`sleep 1`", kind: "execute", status: "in_progress", rawInput: { command: "sleep 1" } }); say("Started."); setTimeout(() => { more(c, { status: "completed", content: out("late") }); say("It ended."); }, 800); },
    async unknown() { up({ sessionUpdate: "from_the_future", x: 1 }); say("Fine."); },
    async compaction() { const compactionId = "c1"; up({ sessionUpdate: "compaction_update", compactionId, status: "in_progress" }); up({ sessionUpdate: "compaction_update", compactionId, status: "completed", summary: [{ type: "text", text: "Short." }] }); say("Compacted."); },
    async subagent() { say("Delegating."); const { c, sub, about } = child(); sub({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Looking" } }); sub({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: " around." } });
      sub({ sessionUpdate: "tool_call", toolCallId: "sub-1", title: "Read a.ts", kind: "read", status: "in_progress", rawInput: { path: `${cwd}/src/a.ts` } }); await sleep(300); sub({ sessionUpdate: "tool_call_update", toolCallId: "sub-1", status: "completed", content: out("export const a = 1;\n") });
      more(c, { status: "completed", rawOutput: "Found one export.", ...about }); say("It found one."); },
    async subhang() { const { sub } = child(); sub({ sessionUpdate: "tool_call", toolCallId: "sub-1", title: "`sleep 9`", kind: "execute", status: "in_progress" }); await new Promise((r) => stops.set(id, r)); end = "cancelled"; },
    async sublate() { const { c, about } = child(); say("Started one."); setTimeout(() => more(c, { status: "completed", rawOutput: "Late result.", ...about }), 800); },
    async cloud() { const c = call({ title: "fetch", kind: "other", status: "in_progress", _meta: { kiro: { toolId: "fetch_cloud_config" } } }); more(c, { status: "completed" }); say("Configured."); },
    ...extras,
    ...others({ id, prompt, s, up, to, say, call, more, out, permit, sleep, send, ask, stops, steers, as, cwd, own, end: (r, o = {}) => { end = r; Object.assign(extra, o); }, first: (n) => { const f = `${process.env.FAKE_ACP_ONCE}-${process.ppid}-${n}`; if (existsSync(f)) return false; appendFileSync(f, "."); return true; } }),
    async everything() { for (const n of ["thought", "plan", "read", "command", "files", "search", "raw"]) await scenarios[n](); },
  };
  s.turns.push({ user: own, reply: "" });
  if (kiro) up({ sessionUpdate: "session_info_update", _meta: { kiro: { kind: "user_message_id_assigned", userMessageId: `user-${s.turns.length}` } } });
  if (two) { up({ sessionUpdate: "user_message", messageId: `u-${id}-${s.turns.length}`, content: [{ type: "text", text: own }] }); up({ sessionUpdate: "state_update", state: "running" }); }
  if (google) { const steered = steers.get(id); if (steered) { steers.delete(id); up({ sessionUpdate: "usage_update", used: 100, size: 1000 }); steered(); await sleep(80); say(`Heard: ${own}.`); up({ sessionUpdate: "usage_update", used: 200, size: 1000 }); return { stopReason: "end_turn", _meta: { usage: { inputTokens: 5, outputTokens: 6 } } }; } }
  if (scenarios[word]) await scenarios[word](); else say(`Reply to: ${own.slice(0, 200)}`);
  stops.delete(id);
  if (google && !extra.open) up({ sessionUpdate: "usage_update", used: 1200, size: 200000 });
  delete extra.open;
  return { stopReason: end, ...extra };
}

const methods = {
  initialize: () => google ? { protocolVersion: 1, agentInfo: { name: "antigravity-acp", title: "Antigravity", version: process.env.FAKE_AGY_VERSION ?? "1.6.0" }, authMethods: [{ id: "oauth-personal", name: "Google" }, { id: "gemini-api-key", name: "Gemini API key" }], agentCapabilities: { _meta: { antigravity: { systemPrompt: { append: true } } }, loadSession: true, promptCapabilities: { image: true, embeddedContext: true, audio: true }, mcpCapabilities: { http: true }, sessionCapabilities: { fork: {}, resume: {}, list: {}, close: {} } } } : two ? hello(process.env.FAKE_ACP_AUTH) : ({ protocolVersion: 1, agentInfo: { name: as === "hermes" ? "hermes-agent" : "fake-acp", title: "Fake ACP", version: "1.2.3" }, authMethods: process.env.FAKE_ACP_AUTH ? [{ id: "browser", name: "Sign in", description: "Opens a page" }, { id: "key", name: "API key", type: "env_var", vars: [{ name: "FAKE_KEY" }] }] : [], agentCapabilities: { loadSession: process.env.FAKE_ACP_LOAD !== "0", promptCapabilities: { image: true, embeddedContext: true, ...(as === "omp" ? { audio: true } : {}) }, mcpCapabilities: { http: true }, ...(kiro ? { _meta: { kiro: { extensionMethods: ["_kiro/session/compact"] } } } : fx ? { _meta: { fx: { steering: true } } } : {}), sessionCapabilities: { fork: kiro ? { _meta: { kiro: { messageId: true } } } : {}, resume: {}, list: {}, close: {} } } }),
  authenticate: () => { signed = true; return {}; },
  "session/new": (p) => { if (process.env.FAKE_ACP_AUTH && !signed) throw { code: -32000, message: "Authentication required" }; const id = `fake-acp-${self}-${++made}`; sessions.set(id, { ...fresh(), cwd: p.cwd, acpServer: p.mcpServers?.find((m) => m.type === "acp")?.serverId }); return setup(id); },
  "session/load": (p) => { if (process.env.FAKE_ACP_FORGETS && !sessions.has(p.sessionId)) throw { code: -32602, message: "No such session" }; if (!sessions.has(p.sessionId)) sessions.set(p.sessionId, { ...fresh(), cwd: p.cwd }); const u = (update) => send({ method: "session/update", params: { sessionId: p.sessionId, update } }); u({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "earlier question" } }); u({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "earlier answer" } }); const { sessionId: _, ...rest } = setup(p.sessionId); return rest; },
  "session/resume": (p) => { if (!sessions.has(p.sessionId)) sessions.set(p.sessionId, { ...fresh(), cwd: p.cwd }); const { sessionId: _, ...rest } = setup(p.sessionId); return rest; },
  "session/fork": (p) => { const id = `${p.sessionId}-fork${++made}`; sessions.set(id, { ...fresh(), ...sessions.get(p.sessionId), cwd: p.cwd }); return setup(id); },
  "session/list": () => ({ sessions: [...sessions].map(([sessionId, s]) => ({ sessionId, cwd: s.cwd })) }),
  "session/close": () => ({}),
  "session/set_mode": (p) => { sessions.get(p.sessionId).mode = p.modeId; return {}; },
  "session/set_model": (p) => { sessions.get(p.sessionId).model = p.modelId; return {}; },
  "session/set_config_option": (p) => { const s = sessions.get(p.sessionId); s[p.configId] = p.value; return { configOptions: two ? optionsOf(configOf(s)) : configOf(s) }; },
  ...(kiro ? {
    "_kiro/session/compact": () => ({ success: true }),
    "_session/steer": (p) => { const s = sessions.get(p.sessionId), messageId = String(++asked); (s.steers ??= []).push({ id: messageId, text: p.message }); setTimeout(() => steers.get(p.sessionId)?.(), 50); return { queued: true, messageId }; },
  } : {}),
  "auth/login": () => { signed = true; return {}; },
  // Version 2 answers at once; that the session is idle says how it went.
  "session/prompt": (p) => { if (!two) return turn(p.sessionId, p, p.prompt); const idle = (o) => send({ method: "session/update", params: { sessionId: p.sessionId, update: { sessionUpdate: "state_update", state: "idle", ...o } } });
    setTimeout(() => turn(p.sessionId, p, p.prompt).then(idle, (e) => idle({ stopReason: "error", error: { code: e.code ?? -32603, message: e.message ?? String(e) } })), 10); return {}; },
};
const notes = { "session/cancel": (p) => { const stop = stops.get(p.sessionId); stops.delete(p.sessionId); stop?.(); } };
const input = createInterface({ input: process.stdin });
input.on("close", () => process.exit(0));
input.on("line", async (line) => {
  if (!line.trim()) return;
  log(">", line);
  const m = JSON.parse(line);
  if (m.method === undefined) { waiting.get(m.id)?.(m.error ? { error: m.error } : m.result); waiting.delete(m.id); return; }
  if (m.id === undefined) return void notes[m.method]?.(m.params ?? {});
  // "$LAB/hold" names the requests that get no answer (harness/stop.mjs).
  try { if (readFileSync(`${process.env.HOME}/../hold`, "utf8").split(" ").includes(m.method)) return; } catch {}
  const f = methods[m.method];
  if (!f) return send({ id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } });
  try { send({ id: m.id, result: await f(m.params ?? {}) }); } catch (e) { send({ id: m.id, error: { code: e.code ?? -32603, message: e.message ?? String(e), ...(e.data ? { data: e.data } : {}) } }); }
});
