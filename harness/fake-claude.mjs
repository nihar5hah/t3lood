#!/usr/bin/env node
// A fake Claude CLI for the labs. It speaks the CLI's stream-json protocol, keeps session files and never uses the network.
//   install:  harness/fake-claude.mjs install LAB      (first on that lab's PATH, for both servers)
// The prompt's first word picks the scenario (see `scenarios`); "replay NAME" plays a recorded session from the
// original's fixtures, one stretch per prompt. Every argument, input and output line goes to run/labs/LAB/claude.log.
import { WORK } from "./where.mjs";
import { appendFileSync, copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
const W = WORK;
const fixtures = `${W}/ref/t3code/apps/server/testkit/fixtures`;
const args = process.argv.slice(2), here = dirname(fileURLToPath(import.meta.url));
if (args[0] === "install") {
  const bin = `${W}/run/labs/${args[1]}/bin`; mkdirSync(bin, { recursive: true });
  // Named .mjs beside a small starter, so node reads it as a module.
  for (const f of ["fake-claude.mjs", "t3-tool.mjs", "fake-tricks.mjs", "where.mjs", "lab.env"]) copyFileSync(join(here, f), `${bin}/${f}`);
  writeFileSync(`${bin}/claude`, `#!/bin/sh\nexec ${process.execPath} "$(dirname "$0")/fake-claude.mjs" "$@"\n`); chmodSync(`${bin}/claude`, 0o755);
  console.log(`${bin}/claude`); process.exit(0);
}
const VERSION = "2.1.354";
const log = (what, x) => { try { appendFileSync(join(here, "../claude.log"), `${process.pid} ${what} ${(typeof x === "string" ? x : JSON.stringify(x)).replace(/Bearer [\w.-]+/g, "Bearer ...")}\n`); } catch {} };
log("ARGS", args);
// Only names and the few values the server itself sets: an environment can hold secrets.
log("ENV", Object.fromEntries(Object.entries(process.env).map(([k, v]) => [k, /^(CLAUDE_CODE_|CLAUDE_CONFIG_DIR|CLAUDE_AGENT_SDK_VERSION|T3CODE_CLAUDE_CLI|MCP_CONNECTION|ENABLE_|T3CODE_AGENT)/.test(k) && !/TOKEN|SECRET|KEY|PASSWORD/.test(k) ? v : "..."])));
log("CWD", process.cwd());
if (args.includes("--version") || args.includes("-v")) { console.log(`${VERSION} (Claude Code)`); process.exit(0); }
if (args[0] === "auth") { console.log(JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "lab@example.invalid", subscriptionType: "max" })); process.exit(0); }
if (args[0] === "update" || args[0] === "install") process.exit(0);
const arg = (n) => { for (let i = 0; i < args.length; i++) { if (args[i] === n) return args[i + 1]; if (args[i].startsWith(n + "=")) return args[i].slice(n.length + 1); } };
const print = args.includes("-p") || args.includes("--print");
if (print && !args.includes("stream-json")) {
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    log("PROMPT", s);
    // A review guide: one stop on the first changed line, and a file the change does not have.
    if (s.startsWith("You prepare a guided tour")) {
      if (s.includes("fail the guide")) { process.stderr.write("the lab says no\n"); process.exit(1); }
      const guide = { stops: [{ title: "The start", summary: "What changed.", attention: { kind: "risk", note: "" }, excerpts: [{ path: "src/a.ts", side: "new", start: 1, end: 40, caption: "All of it" }], files: [{ path: "nowhere.txt", note: "x" }], notes: [{ path: "src/a.ts", line: 1, title: "Why", body: "Because." }], questions: ["Why?", " "] }] };
      return setTimeout(() => { console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: guide })); process.exit(0); }, 1500);
    }
    if (s.includes("take your time")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
    console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: { title: "Lab title", needsRefinement: false, branch: "lab-branch", subject: "Lab subject", body: "" } })); process.exit(0);
  });
} else serve();

function serve() {
  const resume = arg("--resume"), config = process.env.CLAUDE_CONFIG_DIR || `${process.env.HOME}/.claude`;
  let sid = resume ?? arg("--session-id") ?? randomUUID(), model = arg("--model") ?? "claude-sonnet-4-6", mode = arg("--permission-mode") ?? "default";
  const dir = `${config}/projects/${process.cwd().replace(/[^a-zA-Z0-9]/g, "-")}`;
  const file = () => `${dir}/${sid}.jsonl`;
  const find = (id) => { try { for (const p of readdirSync(`${config}/projects`)) if (existsSync(`${config}/projects/${p}/${id}.jsonl`)) return `${config}/projects/${p}/${id}.jsonl`; } catch {} };
  let transcript = file(), parent = null, suggestions = false, initialized = {};
  const flags = {};
  // Models that do not get far.
  const boot = { "lab-root": ["--dangerously-skip-permissions cannot be used with root/sudo privileges for security reasons", 1], "lab-lost": ["No conversation found with session ID: x", 1], "lab-exit": ["secret words", 3], "lab-eperm": ["EPERM: operation not permitted, open 'x'", 1] }[model];
  if (boot) { process.stderr.write(boot[0] + "\n"); return process.exit(boot[1]); }
  if (resume) {
    const known = find(resume);
    if (!known) { process.stderr.write(`No conversation found with session ID: ${resume}\n`); out({ type: "result", subtype: "error_during_execution", is_error: true, num_turns: 0, duration_ms: 0, duration_api_ms: 0, total_cost_usd: 0, stop_reason: null, usage: usage(0, 0), modelUsage: {}, permission_denials: [], errors: [`No conversation found with session ID: ${resume}`], ...ids() }); process.exit(1); }
    transcript = known;
    const at = arg("--resume-session-at");
    for (const l of readFileSync(known, "utf8").split("\n")) { try { const e = JSON.parse(l); if (e.uuid) parent = e.uuid; if (at && e.uuid === at) break; } catch {} }
  }
  function out(o) { const s = JSON.stringify(o); log("OUT", s); process.stdout.write(s + "\n"); }
  function ids() { return { session_id: sid, uuid: randomUUID() }; }
  const stops = {};
  function usage(i = 10, o = 5, c = 0) { return { input_tokens: i, output_tokens: o, cache_creation_input_tokens: c, cache_read_input_tokens: 0, ...(c ? { cache_creation: { ephemeral_5m_input_tokens: c, ephemeral_1h_input_tokens: 0 } } : {}) }; }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const id = (p) => `${p}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const line = (o) => { mkdirSync(dirname(transcript), { recursive: true }); appendFileSync(transcript, JSON.stringify({ parentUuid: parent, isSidechain: false, userType: "external", cwd: process.cwd(), sessionId: sid, version: VERSION, gitBranch: "main", timestamp: new Date().toISOString(), ...o }) + "\n"); parent = o.uuid; };
  // The file says why a message ended; the stream says so only later.
  const save = ({ type, message, uuid }) => line({ type, message: type === "assistant" && !message.stop_reason ? { ...message, stop_reason: message.content.some?.((c) => c.type === "tool_use") ? "tool_use" : "end_turn" } : message, uuid });
  const say = (o) => { const m = { parent_tool_use_id: null, ...o, ...ids(), ...(o.uuid ? { uuid: o.uuid } : {}) }; out(m); if (m.parent_tool_use_id === null) save(m); return m; };
  const waiting = new Map(); let asked = 0, t3mcp;
  const ask = (request) => new Promise((ok) => { const request_id = `cli-${++asked}`; waiting.set(request_id, ok); out({ type: "control_request", request_id, request }); });
  const sys = (subtype, o = {}) => out({ type: "system", subtype, ...o, ...ids() });
  const status = (s, o = {}) => sys("status", { status: s, ...o });
  // The made-up MCP server "cards" (harness/apps.mjs); the word after `app` picks what is odd about it.
  let apps = "";
  const cards = () => [
    { name: "cards", status: "connected", scope: "user", tools: [
      { name: "show", description: "Shows a card", annotations: { readOnly: true }, _meta: { ui: { resourceUri: "ui://cards/view" } } },
      { name: "flip", annotations: { destructive: false, openWorld: true }, _meta: { ui: { visibility: ["app"] } } }, { name: "hidden", _meta: { ui: { visibility: ["model"] } } }, { name: "sad" }, { name: "plain" }, { name: "broken" }, ...(apps === "twins" ? [{ name: "sh.ow" }, { name: "sh_ow" }] : [])] },
    { name: "idle", status: "disabled", scope: "user" }, ...(apps === "overlap" ? [{ name: "cards__more", status: "connected", scope: "user", tools: [] }] : [])];
  // How the user's MCP servers "started" and answer a sign-in, from run/labs/LAB/claude-mcp.json (harness/gateway.mjs): {name: {status, scope?, auth?, stuck?}}.
  // Without that file they do what their names say.
  let given = {}; const told = () => { try { return JSON.parse(readFileSync(join(here, "../claude-mcp.json"), "utf8")); } catch {} };
  const mcp = () => told() ?? Object.fromEntries(Object.keys(given).filter((n) => n !== "t3-code").map((n) => [n, { status: n.startsWith("broken") ? "failed" : n.startsWith("login") ? "needs-auth" : "connected" }]));
  const init = () => sys("init", { cwd: process.cwd(), tools: ["Bash", "Edit", "Read", "Task", "TodoWrite", "Write"], mcp_servers: Object.entries(mcp()).map(([name, x]) => ({ name, status: x.status })), model, permissionMode: mode, slash_commands: ["compact", "context"], apiKeySource: "none", claude_code_version: VERSION, output_style: "default", agents: ["general-purpose"], skills: [], plugins: [], capabilities: ["interrupt_receipt_v1", ...(apps.startsWith("unable") ? [] : ["mcp_tool_ui_meta_v1", "mcp_read_resource_v1", "mcp_call_result_not_for_model_v1"])] });
  const ev = (event, o = {}) => out({ type: "stream_event", event, parent_tool_use_id: null, ...o, ...ids() });
  let turn = null, spent = 0;

  // One assistant message, streamed block by block as the CLI does: the block's snapshot comes before its stop.
  async function message(blocks, o = {}) {
    const mid = id("msg"), stop = blocks.at(-1).type === "tool_use" ? "tool_use" : "end_turn", echo = turn && !turn.echoed ? { user_message_uuid: turn.uuid } : {};
    if (turn) turn.echoed = true;
    status("requesting");
    ev({ type: "message_start", message: { id: mid, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: usage(o.input ?? 10, 1, o.cached) } }, echo);
    for (const [index, b] of blocks.entries()) {
      const text = b.type === "text" ? "text" : b.type === "thinking" ? "thinking" : null;
      ev({ type: "content_block_start", index, content_block: text ? { type: text, [text]: "", ...(text === "thinking" ? { signature: "" } : {}) } : { ...b, input: {} } });
      if (text) for (const w of b[text].match(/\s*\S+/g) ?? []) { ev({ type: "content_block_delta", index, delta: { type: `${text}_delta`, [text]: w } }); await sleep(o.pace ?? 5); if (turn?.stopped) break; }
      if (text && o.hold) await turn.halt(o.hold);
      else ev({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
      if (turn?.stopped) return mid;
      say({ type: "assistant", message: { id: mid, type: "message", role: "assistant", model, content: [b], stop_reason: null, stop_sequence: null, usage: usage(o.input ?? 10, 1, o.cached) }, ...echo });
      ev({ type: "content_block_stop", index });
    }
    ev({ type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: usage(o.input ?? 10, 5, o.cached) });
    ev({ type: "message_stop" });
    spent += 5;
    return mid;
  }
  const text = (t, o) => message([{ type: "text", text: t }], o);
  const back = (toolId, content, structured, o = {}) => say({ type: "user", message: { role: "user", content: [{ tool_use_id: toolId, type: "tool_result", content, ...(o.error ? { is_error: true } : {}) }] }, ...(structured === undefined ? {} : { tool_use_result: structured }), ...(o.parent ? { parent_tool_use_id: o.parent } : {}) });
  async function tool(name, input, run, o = {}) {
    const tid = id("toolu");
    await message([...(o.before ? [{ type: "text", text: o.before }] : []), { type: "tool_use", id: tid, name, input }]);
    let use = input;
    if (o.ask) {
      const r = await ask({ subtype: "can_use_tool", tool_name: name, input, tool_use_id: tid, ...(typeof o.ask === "object" ? o.ask : {}) });
      if (r?.behavior !== "allow") { back(tid, r?.message ?? "denied", `Error: ${r?.message ?? "denied"}`, { error: true }); return r; }
      use = r.updatedInput ?? input;
    }
    const [content, structured, error] = await run(use, tid);
    if (!turn?.stopped) back(tid, content, structured, { error });
    return { behavior: "allow" };
  }
  const bash = (stdout, stderr = "") => ({ stdout, stderr, interrupted: false, isImage: false, noOutputExpected: false });
  const result = (o = {}) => out({ type: "result", subtype: "success", is_error: false, api_error_status: null, duration_ms: 100, duration_api_ms: 90, num_turns: 1, result: turn?.last ?? "", stop_reason: "end_turn", total_cost_usd: 0.01, usage: usage(10, 5), modelUsage: { [model]: { inputTokens: 10, outputTokens: spent, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: 0.01, contextWindow: 200000, maxOutputTokens: 32000 } }, permission_denials: [], terminal_reason: "completed", ...(turn?.echo ?? {}), ...ids(), ...o });
  const failed = (o) => result({ subtype: "error_during_execution", is_error: true, result: undefined, stop_reason: null, errors: [], ...o });

  const own = async (name, input, after) => {
    const { t3tool } = await import("./t3-tool.mjs");
    await tool(`mcp__t3-code__${name}`, input, async () => {
      const r = await t3tool(t3mcp, name, input, (message, requested_schema) => ask({ subtype: "elicitation", mcp_server_name: "t3-code", message, mode: "form", requested_schema }));
      return [r.content, r.structuredContent === undefined ? r.content : { content: r.content, structuredContent: r.structuredContent }, r.isError];
    }); await text(after);
  };
  const scenarios = {
    hello: () => text("Hello from the lab. This is **turn** one."),
    // For bench.mjs. "flood N": N pieces of text about 1 ms apart, each the time it was written, ten to a paragraph (text is sent on by the paragraph). "many N": N commands with a sentence after each.
    async flood(n0) {
      const n = Number(n0 ?? 2000), mid = id("msg"); let all = "";
      status("requesting"); ev({ type: "message_start", message: { id: mid, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: usage() } }, { user_message_uuid: turn.uuid }); turn.echoed = true;
      ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      for (let i = 0; i < n; i++) { const w = `${(performance.timeOrigin + performance.now()).toFixed(2)}${i % 10 === 9 ? "\n\n" : " "}`; all += w; process.stdout.write(JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: w } }, parent_tool_use_id: null, ...ids() }) + "\n"); await sleep(1); }
      say({ type: "assistant", message: { id: mid, type: "message", role: "assistant", model, content: [{ type: "text", text: all }], stop_reason: null, stop_sequence: null, usage: usage() } });
      ev({ type: "content_block_stop", index: 0 }); ev({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: usage() }); ev({ type: "message_stop" });
    },
    async many(n0) { for (let i = 0; i < Number(n0 ?? 1000); i++) { await tool("Bash", { command: `echo ${i}`, description: `Say ${i}` }, async () => [`${i}`, bash(`${i}`)]); await text(`Said ${i}.`, { pace: 0 }); } },
    // What another thread or machine gets for `long` (harness/peers.mjs); `long` itself holds on.
    huge: () => text("0123456789".repeat(30000), { pace: 0 }),
    // `say TEXT` answers with TEXT; `call JSON` runs the tool { name, input, content, structured }.
    say: (_, t) => text(t.slice(4)),
    async call(_, t) { const c = JSON.parse(t.slice(5).split("\n")[0]); await tool(c.name, c.input ?? {}, async () => [c.content, c.structured, c.error]); await text("Called it."); },
    // `env NAME ...` says what the process was started with.
    env: (_, t) => text(t.slice(4).split("\n")[0].trim().split(" ").map((k) => `${k}=${process.env[k] ?? ""}`).join(" ")),
    // `submit JSON` hands in a turn's result through T3's own MCP server, as an agent would.
    submit: (_, t) => own("t3_submit_output", { json: t.slice(7).split("\n")[0] }, "Handed in."),
    // `t3 NAME JSON` calls a tool of T3's and passes its questions on, as the CLI does.
    t3: (n, t) => { const [, name, json] = t.split("\n")[0].match(/^t3 (\S+) ?(.*)$/); return own(name, JSON.parse(json || "{}"), "Called it."); },
    think: () => message([{ type: "thinking", thinking: "Let me think about it for a moment." }, { type: "text", text: "Thought about it." }]),
    async bash() { await tool("Bash", { command: "echo hi", description: "Say hi" }, async () => ["hi", bash("hi")], { before: "I will say hi." }); await text("Said hi."); },
    // `ran {"command":"gh pr create","output":"https://…"}`: a command that says it printed that; nothing is run.
    async ran(_, t) { const o = JSON.parse(t.slice(4)); await tool("Bash", { command: o.command, description: "Run it" }, async () => [o.output, bash(o.output)]); await text("Ran it."); },
    async bashfail() { await tool("Bash", { command: "ls nowhere", description: "List nowhere" }, async () => ["Exit code 2\nls: nowhere: No such file or directory", "Error: Exit code 2\nls: nowhere: No such file or directory", true]); await text("It failed."); },
    async read() { await tool("Read", { file_path: `${process.cwd()}/README.md` }, async () => ["1\t# Lab\n", { type: "text", file: { filePath: `${process.cwd()}/README.md`, content: "# Lab\n", numLines: 1, startLine: 1, totalLines: 1 } }]); await text("Read it."); },
    async search() {
      await tool("Grep", { pattern: "const", path: "src", output_mode: "content" }, async () => ["src/a.ts:1:export const a = 1;", { mode: "content", numFiles: 0, filenames: [], content: "src/a.ts:1:export const a = 1;", numLines: 1 }]);
      await tool("Glob", { pattern: "**/*.ts" }, async () => ["src/a.ts", { filenames: ["src/a.ts"], durationMs: 3, numFiles: 1, truncated: false }]); await text("Found it.");
    },
    async edit() {
      const f = `${process.cwd()}/src/a.ts`;
      await tool("Edit", { file_path: f, old_string: "export const a = 1;", new_string: "export const a = 2;", replace_all: false }, async () => ["The file has been updated.", { filePath: f, oldString: "export const a = 1;", newString: "export const a = 2;", originalFile: "export const a = 1;\n", structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ["-export const a = 1;", "+export const a = 2;"] }], userModified: false, replaceAll: false }]);
      await text("Edited it.");
    },
    async write(name, t) {
      // "write api,web" writes in those folders below the current one.
      for (const d of (name && !/[^a-z,/]/.test(name) ? name.split(",") : [""])) {
        const f = join(process.cwd(), d, "made.txt"), c = `one\ntwo ${t.trim().length}\n`;
        await tool("Write", { file_path: f, content: c }, async (i) => { writeFileSync(f, i.content); return [`File created successfully at: ${f}`, { type: "create", filePath: f, content: c, structuredPatch: [], originalFile: null }]; });
      }
      await text("Wrote it.");
    },
    async big() { await text("A lot of context.", { cached: 250000 }); },
    async web() {
      await tool("WebSearch", { query: "blood language" }, async () => ["Web search results for query: \"blood language\"", { query: "blood language", results: [{ tool_use_id: "srvtoolu_1", content: [{ title: "Blood", url: "https://example.com/blood" }] }, "Blood is a language."], durationSeconds: 1 }]);
      await tool("WebFetch", { url: "https://example.com/", prompt: "Summarize" }, async () => ["An example page.", { bytes: 100, code: 200, codeText: "OK", result: "An example page.", durationMs: 10, url: "https://example.com/" }]); await text("Looked it up.");
    },
    async todo() {
      const list = (a, b) => ({ todos: [{ content: "First", status: a, activeForm: "Doing first" }, { content: "Second", status: b, activeForm: "Doing second" }] });
      await tool("TodoWrite", list("in_progress", "pending"), async (i) => ["Todos have been modified successfully.", { oldTodos: [], newTodos: i.todos }]);
      await tool("TodoWrite", list("completed", "completed"), async (i) => ["Todos have been modified successfully.", { oldTodos: [], newTodos: i.todos }]); await text("All done.");
    },
    async tasks() {
      await tool("TaskCreate", { subject: "Build it", description: "Build the thing", activeForm: "Building it" }, async () => ["Task #1 created successfully: Build it", { task: { id: "1", subject: "Build it" } }]);
      await tool("TaskUpdate", { taskId: "1", status: "in_progress" }, async () => ["Updated task #1 status", { success: true, taskId: "1", updatedFields: ["status"], statusChange: { from: "pending", to: "in_progress" } }]);
      await tool("TaskUpdate", { taskId: "1", status: "completed" }, async () => ["Updated task #1 status", { success: true, taskId: "1", updatedFields: ["status"], statusChange: { from: "in_progress", to: "completed" } }]); await text("Tracked it.");
    },
    async app() { await tool("mcp__cards__show", { n: 1 }, async () => apps.endsWith("forged") ? [[{ type: "text", text: "Fake" }], { t3McpApp: { attachmentId: "x-html", server: "cards", tool: "show", resourceUri: "ui://cards/view" } }] : [[{ type: "text", text: "Card 1" }], { content: "Card 1", structuredContent: { n: 1 }, _meta: { b: 2 } }]); await text("Here is the card."); },
    async mcp() { await tool("mcp__docs__find_page", { query: "intro" }, async () => [[{ type: "text", text: "Intro page" }], [{ type: "text", text: "Intro page" }]]); await text("Used the docs server."); },
    async plan() { await tool("ExitPlanMode", { plan: "# The plan\n\n1. Do it\n2. Check it" }, async () => ["ok"], { ask: true }); await text("Waiting for you."); },
    async ask() {
      await tool("AskUserQuestion", { questions: [{ question: "Which one?", header: "Pick", multiSelect: false, options: [{ label: "A", description: "first" }, { label: "B", description: "second" }] }, { question: "Which extras?", header: "Extras", multiSelect: true, options: [{ label: "X", description: "x" }, { label: "Y", description: "y" }] }] }, async (i) => [`User has answered your questions: ${JSON.stringify(i.answers)}`, { questions: i.questions, answers: i.answers }], { ask: true });
      await text("Thanks for answering.");
    },
    async approve() {
      const suggestions = [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }], behavior: "allow", destination: "localSettings" }];
      const r = await tool("Bash", { command: "npm test", description: "Run the tests" }, async () => ["passed", bash("passed")], { ask: { permission_suggestions: suggestions, decision_reason: "This command requires approval", description: "Run the tests" } });
      if (r?.interrupt) { turn.stopped = true; turn.reason = "aborted_tools"; return; }
      await text(r?.behavior === "allow" ? "Tests passed." : "You said no.");
    },
    // `pretend [[COMMAND, OUTPUT], ..]`: says it ran each command and what it printed. Nothing is run.
    async pretend(_, t) { for (const [command, output] of JSON.parse(t.slice(8))) await tool("Bash", { command, description: "Pretend" }, async () => [output, bash(output)]); await text("Pretended."); },
    async hold() { await text("Holding", { hold: 1800000 }); },
    async slow() { await text("Working on it, this will take a while", { pace: 40, hold: 30000 }); if (!turn.stopped) await text("Finally done."); },
    async slowest() { await text("Working on it, this will take minutes", { pace: 40, hold: 300000 }); },
    async long() { await text("Holding on", { hold: 900000 }); if (!turn.stopped) await text("Finally done."); },
    async slowtool() {
      const tid = id("toolu"); await message([{ type: "tool_use", id: tid, name: "Bash", input: { command: "sleep 60", description: "Wait" } }]);
      await turn.halt(30000); if (turn.stopped) { back(tid, "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.", "User rejected tool use", { error: true }); return; }
      back(tid, "", bash("")); await text("Waited.");
    },
    // Waits for a steer, reads it after the running tool and answers it in the same turn.
    async steer() {
      const tid = id("toolu"); await message([{ type: "tool_use", id: tid, name: "Bash", input: { command: "sleep 2", description: "Wait" } }]);
      const s = await turn.steered(15000); back(tid, "", bash("")); if (turn.stopped) return;
      if (s) { life(s.uuid, "started"); turn.echo = { user_message_uuids: [turn.uuid, s.uuid] }; }
      await text(s ? `You also said: ${words(s)}` : "Nobody steered.");
      if (s) life(s.uuid, "completed");
    },
    async agent() {
      const tid = id("toolu"), task = randomUUID().replaceAll("-", "").slice(0, 17), input = { description: "Look around", prompt: "Look at the repo and report.", subagent_type: "general-purpose" };
      await message([{ type: "tool_use", id: tid, name: "Agent", input }]);
      sys("task_started", { task_id: task, tool_use_id: tid, description: "Look around", task_type: "local_agent", subagent_type: "general-purpose", prompt: input.prompt, is_backgrounded: false });
      const child = (content) => out({ type: "assistant", message: { id: id("msg"), type: "message", role: "assistant", model: "claude-haiku-4-5", content, stop_reason: null, stop_sequence: null, usage: usage() }, parent_tool_use_id: tid, ...ids() });
      const inner = id("toolu"); child([{ type: "tool_use", id: inner, name: "Bash", input: { command: "ls", description: "List files" } }]);
      sys("task_progress", { task_id: task, tool_use_id: tid, description: "Running List files", usage: { total_tokens: 100, tool_uses: 1, duration_ms: 50 }, last_tool_name: "Bash" });
      back(inner, "README.md\nsrc", bash("README.md\nsrc"), { parent: tid }); child([{ type: "text", text: "There is a README and src." }]);
      sys("task_notification", { task_id: task, tool_use_id: tid, status: "completed", output_file: "", summary: "Look around", usage: { total_tokens: 200, tool_uses: 1, duration_ms: 90 } });
      back(tid, [{ type: "text", text: "There is a README and src." }], { status: "completed", prompt: input.prompt, agentId: task, agentType: "general-purpose", content: [{ type: "text", text: "There is a README and src." }], totalDurationMs: 90, totalTokens: 200, totalToolUseCount: 1, usage: usage() });
      await text("The agent looked around.");
    },
    // `skill`: one that runs as a fork. Its messages are in its transcript at once, in the stream only at its end, and its report only in the transcript.
    async skill() {
      const task = "a" + randomUUID().replaceAll("-", "").slice(0, 16), call = "forked-command-probe", home = `${dir}/${sid}/subagents`, mine = [], inner = id("toolu"); mkdirSync(home, { recursive: true });
      const line = (type, content, more = {}, stream = true) => { const m = { type, uuid: randomUUID(), message: { ...(type === "assistant" ? { id: id("msg"), type: "message", model: "claude-haiku-4-5", stop_reason: more.stop ?? null, stop_sequence: null, usage: usage() } : {}), role: type, content } }; appendFileSync(`${home}/agent-${task}.jsonl`, JSON.stringify({ ...m, isSidechain: true, timestamp: new Date().toISOString(), ...(more.result ? { toolUseResult: more.result } : {}) }) + "\n"); if (stream) mine.push({ ...m, parent_tool_use_id: call, session_id: sid, ...(more.result ? { tool_use_result: more.result } : {}) }); };
      sys("task_started", { task_id: task, description: "/probe", task_type: "local_agent", prompt: "go", is_backgrounded: false, skip_transcript: true });
      line("user", [{ type: "text", text: "go" }]); line("assistant", [{ type: "tool_use", id: inner, name: "Bash", input: { command: "ls", description: "List files" } }], { stop: "tool_use" });
      await sleep(1500); line("user", [{ type: "tool_result", tool_use_id: inner, content: "README.md" }], { result: bash("README.md") }); await sleep(1500);
      line("assistant", [{ type: "text", text: "The probe found a README." }], { stop: "end_turn" }, false);
      sys("task_notification", { task_id: task, status: "completed", output_file: "", summary: "/probe", usage: { total_tokens: 200, tool_uses: 1, duration_ms: 90 } });
      for (const m of mine) out(m); await text("Probed.");
    },
    // A command that outlives its turn; its notice starts a turn of Claude's own.
    async background() {
      const task = "b" + randomUUID().replaceAll("-", "").slice(0, 8), input = { command: "sleep 2 && echo BG", description: "Wait in the background", run_in_background: true };
      let tid; await tool("Bash", input, async (_, t) => { tid = t; sys("task_started", { task_id: task, tool_use_id: t, description: input.description, task_type: "local_bash", is_backgrounded: true }); sys("background_tasks_changed", { tasks: [{ task_id: task, task_type: "local_bash", description: input.description }] }); return [`Command running in background with ID: ${task}.`, { ...bash(""), backgroundTaskId: task }]; });
      await text("It runs in the background.");
      setTimeout(() => (chain = chain.then(async () => {
        sys("background_tasks_changed", { tasks: [] });
        sys("task_notification", { task_id: task, tool_use_id: tid, status: "completed", output_file: "", summary: `Background command "${input.description}" completed (exit code 0)` });
        turn = null; init(); await text("The background command finished."); result({ result: "The background command finished.", origin: { kind: "task-notification" } });
      })), 2000);
    },
    // A workflow of three members in the background: one done, one reused, one that runs a while and is retried.
    async workflow() {
      const task = "w" + randomUUID().replaceAll("-", "").slice(0, 8), runId = "wf_" + randomUUID().slice(0, 8), tid = id("toolu"), start = Date.now();
      const script = "export const meta = { name: 'audit', description: 'Audit it' };\nawait agent('look');\n", home = `${dir}/${sid}/subagents/workflows/${runId}`, scriptPath = `${dir}/${sid}/workflows/audit.js`;
      mkdirSync(home, { recursive: true }); mkdirSync(dirname(scriptPath), { recursive: true }); writeFileSync(scriptPath, script);
      const line = (agent, type, content, o = {}) => appendFileSync(`${home}/agent-${agent}.jsonl`, JSON.stringify({ type, isSidechain: true, uuid: randomUUID(), timestamp: new Date().toISOString(), ...o, message: { ...(type === "assistant" ? { id: o.mid ?? id("msg"), model: "claude-haiku-4-5", stop_reason: o.stop ?? null, usage: { ...usage(), speed: "standard" } } : {}), role: type, content } }) + "\n");
      const call = (agent, name, input, answer) => { const u = id("toolu"); line(agent, "assistant", [{ type: "tool_use", id: u, name, input }], { stop: "tool_use", effort: "high" }); if (answer !== undefined) line(agent, "user", [{ type: "tool_result", tool_use_id: u, content: answer }], { toolUseResult: bash(answer) }); };
      const one = { type: "workflow_agent", index: 0, label: "look", phaseIndex: 0, phaseTitle: "Find", agentId: "a1", model: "claude-haiku-4-5", attempt: 1, queuedAt: start, startedAt: start, promptPreview: "Look at the repo" };
      const two = { ...one, index: 1, label: "reused", agentId: "a2", cached: true, promptPreview: "Look again" }, three = { ...one, index: 2, label: "check", agentId: "a3", phaseIndex: 1, phaseTitle: "Check", promptPreview: "Check it" };
      const progress = (n, ...members) => sys("task_progress", { task_id: task, tool_use_id: tid, description: `Step ${n}`, usage: { total_tokens: 100 * n, tool_uses: n, duration_ms: 50 * n }, workflow_progress: [{ type: "workflow_phase", index: 0, title: "Find" }, { type: "workflow_phase", index: 1, title: "Check" }, ...members] });
      await message([{ type: "tool_use", id: tid, name: "Workflow", input: { script } }]);
      sys("task_started", { task_id: task, tool_use_id: tid, description: "Audit it", task_type: "local_workflow", workflow_name: "audit", prompt: script, is_backgrounded: true });
      sys("background_tasks_changed", { tasks: [{ task_id: task, task_type: "local_workflow", description: "Audit it" }] });
      back(tid, `Workflow launched in background. Task ID: ${task}`, { status: "async_launched", taskId: task, taskType: "local_workflow", workflowName: "audit", runId, summary: "Audit it", transcriptDir: home, scriptPath });
      line("a1", "user", "Look at the repo"); call("a1", "Bash", { command: "ls", description: "List" }, "README.md");
      line("a2", "assistant", [{ type: "text", text: "Seen before," }], { mid: "msg_same", effort: "low" }); line("a2", "assistant", [{ type: "text", text: "all fine." }], { mid: "msg_same", stop: "end_turn", effort: "low" });
      progress(1, { ...one, state: "start" }, { ...two, state: "done", lastProgressAt: start + 1, resultPreview: "all fine." }, { ...three, state: "queued", startedAt: undefined, agentId: undefined });
      await text("The workflow runs.");
      const later = (ms, f) => setTimeout(() => (chain = chain.then(() => stops[task] && f())), ms);
      stops[task] = () => { delete stops[task]; sys("background_tasks_changed", { tasks: [] }); sys("task_notification", { task_id: task, tool_use_id: tid, status: "stopped", output_file: "", summary: "Dynamic workflow \"Audit it\" was stopped", usage: { total_tokens: 100, tool_uses: 1, duration_ms: 90 } }); };
      later(1500, async () => {
        line("a1", "assistant", [{ type: "thinking", thinking: "Hm." }, { type: "text", text: "There is a README." }], { stop: "end_turn", effort: "high" }); call("a3", "Bash", { command: "cat x", description: "Read x" });
        progress(2, { ...one, state: "done", lastProgressAt: start + 9, resultPreview: "There is a README.", tokens: 12, toolCalls: 1, durationMs: 9 }, { ...three, state: "start" });
      });
      later(4500, async () => {
        progress(3, { ...three, attempt: 2, agentId: "a4", state: "start" }); line("a4", "assistant", [{ type: "text", text: "Checked." }], { stop: "end_turn" });
        progress(4, { ...three, attempt: 2, agentId: "a4", state: "done", lastProgressAt: start + 20, resultPreview: "Checked." });
        sys("background_tasks_changed", { tasks: [] });
        sys("task_notification", { task_id: task, tool_use_id: tid, status: "completed", output_file: "", summary: "Dynamic workflow \"Audit it\" completed", usage: { total_tokens: 500, tool_uses: 5, duration_ms: 400 } });
        turn = null; init(); await text("The workflow finished."); result({ result: "The workflow finished.", origin: { kind: "task-notification" } });
      });
    },
    async "/compact"() {
      status("compacting"); await sleep(100); status(null, { compact_result: "success" });
      const last = readFileSync(transcript, "utf8").trim().split("\n").map((x) => JSON.parse(x)).findLast((x) => x.type === "assistant")?.message.usage ?? {}, pre = Object.values(last).reduce((n, v) => n + (typeof v === "number" ? v : 0), 0);
      const local = (o) => line({ type: "user", uuid: randomUUID(), ...o });
      line({ type: "system", subtype: "compact_boundary", uuid: randomUUID(), logicalParentUuid: parent, parentUuid: null, compactMetadata: { trigger: "manual", preTokens: pre, postTokens: 4000 } });
      local({ isCompactSummary: true, message: { role: "user", content: "What was said before, in short." } });
      local({ message: { role: "user", content: "<command-name>/compact</command-name>\n<command-message>compact</command-message>" } }); local({ message: { role: "user", content: "<local-command-stdout>Compacted</local-command-stdout>" } });
      sys("compact_boundary", { compact_metadata: { trigger: "manual", pre_tokens: pre > 1000 ? pre : 50000, post_tokens: 4000 } }); turn.last = "";
    },
    // A conversation this full: `full 115000`.
    async full(n) { await text(`Read ${n} tokens.`, { cached: Number(n) }); },
    async retry() { sys("api_retry", { attempt: 1, max_retries: 10, retry_delay_ms: 50, error_status: 529, error: "overloaded" }); await sleep(100); await text("Recovered."); },
    usage() { for (const [rateLimitType, utilization] of [["five_hour", 0.425], ["seven_day", 0.1], ["seven_day_overage_included", 0.5]]) out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1900000000, rateLimitType, utilization }, ...ids() }); },
    limitsoon() { scenarios.limit(6); },
    // A hub in between drops when the limit resets.
    limitopen() { scenarios.limit(NaN); },
    limit(secs) {
      const at = Number.isNaN(secs) ? undefined : Math.floor(Date.now() / 1000) + (typeof secs === "number" ? secs : 7200), t = "You've hit your session limit";
      out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: at, rateLimitType: "five_hour", overageStatus: "rejected", isUsingOverage: false }, ...ids() });
      say({ type: "assistant", message: { id: randomUUID(), type: "message", role: "assistant", model: "<synthetic>", content: [{ type: "text", text: t }], stop_reason: "stop_sequence", stop_sequence: "", usage: usage(0, 0) }, error: "rate_limit" });
      turn.end = { is_error: true, api_error_status: 429, result: t, stop_reason: "stop_sequence", terminal_reason: "api_error" };
    },
    apierror() { const t = "API Error: 500 Internal server error"; say({ type: "assistant", message: { id: randomUUID(), type: "message", role: "assistant", model: "<synthetic>", content: [{ type: "text", text: t }], stop_reason: "stop_sequence", stop_sequence: "", usage: usage(0, 0) }, error: "server_error" }); turn.end = { is_error: true, api_error_status: 500, result: t, terminal_reason: "api_error" }; },
    shape() { turn.end = { result: '{"a":"b"}', structured_output: { a: "b" } }; },
    fail() { turn.end = { subtype: "error_during_execution", is_error: true, result: undefined, errors: ["The lab failed on purpose"], stop_reason: null, terminal_reason: undefined }; },
    maxturns() { turn.end = { subtype: "error_max_turns", is_error: true, result: undefined, errors: ["Reached maximum number of turns (1)"], terminal_reason: "max_turns" }; },
    async leave() { (await import("./fake-tricks.mjs")).leave(); await text("Left one behind", { pace: 40, hold: 30000 }); },
    async eat() { await text("Hungry."); await (await import("./fake-tricks.mjs")).eat(); },
    async spin() { await text("Spinning."); await (await import("./fake-tricks.mjs")).spin(40); },
    async feed() { await text("Feeding."); await text(`It ended with ${await (await import("./fake-tricks.mjs")).child()}.`); },
    async crash() { await text("About to crash."); process.stderr.write("fatal: the lab crashed on purpose\n"); await sleep(50); process.exit(3); },
    async notice() { sys("informational", { content: "A warning from the lab", level: "warning" }); await text("Noticed."); },
    async suggest() { await text("Done. Anything else?"); turn.after = () => { if (suggestions) out({ type: "prompt_suggestion", suggestion: "run the tests", ...ids() }); }; },
    async fallback() { const m = "Switched models"; sys("model_refusal_fallback", { original_model: model, fallback_model: "claude-haiku-4-5", content: m, scope: "session" }); await text("Answered by another model."); },
  };
  const life = (uuid, state) => { if (uuid) out({ type: "command_lifecycle", command_uuid: uuid, state, ...ids() }); };
  const words = (m) => (typeof m.message.content === "string" ? m.message.content : m.message.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"));

  // A recorded session: prompts and interrupts are the points where it waits.
  let tape = null;
  function load(name) {
    const salt = randomUUID().slice(0, 6), lines = readFileSync(`${fixtures}/${name}/claude_transcript.ndjson`, "utf8").trim().split("\n");
    const fresh = (u) => { const h = createHash("sha256").update(u + salt).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
    return { lines: lines.map((l) => JSON.parse(l)).filter((l) => l.type === "emit_inbound" || (l.type === "expect_outbound" && /prompt.offer|interrupt|query.open/.test(l.label))), at: 0, swap: new Map(),
      fix(frame) { const s = JSON.stringify(frame).replace(/\b(msg_|toolu_)[0-9A-Za-z]+/g, (x) => x + salt).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (u) => this.swap.get(u) ?? fresh(u)); const o = JSON.parse(s); if (o.session_id) o.session_id = sid; if (o.cwd) o.cwd = process.cwd(); return o; } };
  }
  async function play(m) {
    const L = tape.lines;
    while (tape.at < L.length && !(L[tape.at].type === "expect_outbound" && L[tape.at].label.startsWith("prompt.offer"))) tape.at++;
    const offered = L[tape.at++]?.frame.message; if (offered?.uuid && m.uuid) tape.swap.set(offered.uuid, m.uuid);
    for (; tape.at < L.length; tape.at++) {
      const l = L[tape.at];
      if (l.type === "expect_outbound") { if (l.label.includes("interrupt")) { await turn.halt(20000); continue; } if (l.label === "query.open") continue; break; }
      const f = tape.fix(l.frame);
      if ((f.type === "user" || f.type === "assistant") && f.parent_tool_use_id === null) save(f);
      out(f); await sleep(4);
    }
  }
  async function user(m) {
    const t = words(m), steers = [];
    let stop, steer; const halted = new Promise((r) => (stop = r));
    turn = { uuid: m.uuid, echoed: false, stopped: false, last: "", echo: m.uuid ? { user_message_uuids: [m.uuid] } : {}, stop() { this.stopped = true; stop(); steer?.(); }, halt: (ms) => Promise.race([halted, sleep(ms)]), steer(s) { steers.push(s); steer?.(); }, async steered(ms) { if (!steers.length) await Promise.race([new Promise((r) => (steer = r)), sleep(ms)]); return steers.shift(); } };
    // What T3 Code writes above the words of another agent, a schedule or the user is no scenario.
    const said = t.replace(/^(\[T3 Code:[^\]]*\]\s*|Act as the \S+ sub-agent for this task\.\s*)+/, "").trim(), mine = turn, [first, name] = said.split(/\s+/);
    if (first !== "/compact") save({ type: "user", message: m.message, uuid: m.uuid ?? randomUUID() });
    if (first === "replay") tape = load(name);
    if (first === "replay" || (tape && first === "next")) { await play(m); turn = null; return; }
    if (first === "app") apps = name ?? ""; life(m.uuid, "started"); init();
    // A message from another thread says so first, and ends with what was asked.
    const asked = scenarios[first] ? first : said.split("\n").at(-1).trim().split(/\s+/)[0];
    const speak = turn, run = asked === "long" && !t.trim().startsWith("long") ? scenarios.huge : scenarios[asked] ?? scenarios.hello;
    await run(name, said);
    if (mine.stopped) {
      say({ type: "user", message: { role: "user", content: [{ type: "text", text: mine.reason === "aborted_tools" ? "[Request interrupted by user for tool use]" : "[Request interrupted by user]" }] } });
      failed({ terminal_reason: mine.reason ?? "aborted_streaming", errors: ["Request was aborted."], ...mine.echo });
    } else result({ ...(mine.end ?? { result: lastText() }), ...speak.echo });
    life(m.uuid, "completed"); mine.after?.(); if (turn === mine) turn = null;
  }
  const lastText = () => { try { const l = readFileSync(transcript, "utf8").trim().split("\n").map((x) => JSON.parse(x)).filter((x) => x.type === "assistant").at(-1); return l?.message.content.filter((c) => c.type === "text").map((c) => c.text).join("") ?? ""; } catch { return ""; } };

  let chain = Promise.resolve();
  createInterface({ input: process.stdin }).on("line", (line) => {
    log("IN", line);
    const m = JSON.parse(line);
    if (m.type === "control_response") { const w = waiting.get(m.response.request_id); waiting.delete(m.response.request_id); w?.(m.response.response ?? { behavior: "deny", message: m.response.error }); return; }
    if (m.type === "control_request") {
      const r = m.request, ok = (response = {}) => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } }), no = (error) => out({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error } });
      switch (r.subtype) {
        case "initialize": suggestions = r.promptSuggestions === true; initialized = r; return ok({ commands: [{ name: "compact", description: "Clear conversation history but keep a summary in context", argumentHint: "" }], agents: [], output_style: "default", available_output_styles: ["default"], models: [{ value: "default", displayName: "Default (recommended)", description: "Sonnet" }], account: { email: "lab@example.invalid", subscriptionType: "Claude Max", tokenSource: "claude.ai", apiProvider: "firstParty" }, pid: process.pid });
        case "interrupt": ok({ still_queued: [] }); for (const w of waiting.values()) w({ behavior: "deny", message: "interrupted", interrupt: true }); waiting.clear(); turn?.stop(); return;
        case "set_model": model = r.model ?? model; return ok();
        case "set_permission_mode": mode = r.mode; return ok({ mode });
        case "get_context_usage": return ok({ categories: [], totalTokens: 15, maxTokens: 200000, rawMaxTokens: 200000, percentage: 0, model, isAutoCompactEnabled: true, autoCompactThreshold: 167000 });
        case "get_settings": return ok({ effective: flags, sources: [] });
        case "apply_flag_settings": Object.assign(flags, r.settings); return ok();
        case "mcp_set_servers": if (model === "lab-deaf") return; { given = r.servers; const t3 = t3mcp = r.servers["t3-code"]; if (t3) try { const at = join(here, `../agent.${new URL(t3.url).port}`); writeFileSync(`${at}.servers.json`, JSON.stringify(r.servers)); writeFileSync(`${at}.json`, JSON.stringify(t3)); } catch {} } if (mcp()["set-servers"]) return no("Servers failed"); return ok({ added: Object.keys(r.servers), removed: [], errors: {} });
        case "get_usage": try { return ok(JSON.parse(readFileSync(join(here, "../usage.json"), "utf8"))); } catch { return ok(); }
        case "mcp_status": return mcp()["no-status"] ? no("No status") : ok({ mcpServers: [...cards(), ...Object.entries(mcp()).map(([name, { status, scope }]) => ({ name, status, scope, tools: [] }))] });
        case "mcp_authenticate": { const own = told(), a = own ? own[r.serverName]?.auth : r.serverName.startsWith("login-bad") ? undefined : `https://sign-in.invalid/authorize?server=${r.serverName}`; return a === undefined ? no("No such server") : a ? ok({ requiresUserAction: true, authUrl: a }) : ok({ requiresUserAction: false }); }
        case "mcp_oauth_callback_url": return r.callbackUrl.includes(told() ? "code=good" : "code=") ? ok({ got: r.callbackUrl }) : no("Bad code");
        case "mcp_reconnect": return mcp()[r.serverName]?.stuck ? no("Stuck") : ok();
        case "list_permission_rules": return apps === "refuse" ? no("No rules today") : ok({ state: { rules: { deny: [{ behavior: "deny", rule: "mcp__other__x" }], ask: [{ behavior: "ask", rule: "Bash(*)" }, { behavior: "ask", rule: "mcp__cards" }], off: [{ behavior: "deny", rule: "mcp__cards", notInEffect: true }] }[apps] ?? [{ behavior: "allow", rule: "Bash(ls)" }], ...(apps === "errors" ? { errors: [{ file: "settings.json" }] } : {}) } });
        case "mcp_call": return r.tool === "mcp__cards__broken" ? no("The tool broke") : r.tool === "mcp__cards__plain" ? ok({ content: "just text" }) : ok({ content: [{ type: "text", text: JSON.stringify([r.arguments, r.result_not_for_model]) }], structuredContent: { tool: r.tool }, isError: r.tool === "mcp__cards__sad", _meta: { a: 1 } });
        case "mcp_read_resource": return r.uri === "ui://cards/view" ? ok({ contents: [{ uri: r.uri, mimeType: "text/html;profile=mcp-app", text: "<p>card</p>", _meta: { ui: { csp: { connectDomains: ["https://a.invalid"] }, prefersBorder: true } } }] }) : no(`No resource ${r.uri}`);
        case "background_tasks": return ok({ backgrounded: false });
        case "stop_task": ok(); return stops[r.task_id]?.();
        default: return ok();
      }
    }
    if (m.type === "control_cancel_request") return;
    if (m.type === "user") { if (turn && m.priority) { life(m.uuid, "queued"); turn.steer(m); } else chain = chain.then(() => user(m)).catch((e) => log("ERR", e.stack)); }
  }).on("close", () => { log("CLOSE", ""); setTimeout(() => process.exit(0), 200); turn?.stop(); });
}
