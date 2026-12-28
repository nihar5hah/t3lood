#!/usr/bin/env node
// A stand-in for the Codex CLI: `codex app-server` over stdio, with the turn chosen by the prompt's first word.
// Install it as `codex` on a server's PATH: ln -s .../harness/fake-codex.mjs <lab>/bin/codex
// FAKE_CODEX_LOG=<file> records both directions. A thread's id is made from the T3 thread it was started for.
// Scenarios (anything else gets "Reply to: <prompt>"):
//   stream reasoning command failing background files plan proposed search mcp mcperror dynamic image generate
//   approve approvefile approveperm approvenet execapprove patchapprove elicit ask hang steer subagent collab compact
//   usage limits error overloaded retrying quota hook reroute warn crash eof markdown everything
import { appendFileSync, closeSync, readFileSync, writeFileSync } from "node:fs"; import { createServer } from "node:http";
import { createInterface } from "node:readline";
const argv = process.argv.slice(2);
const VERSION = process.env.FAKE_CODEX_VERSION ?? "0.171.0";
if (argv.includes("--version")) { console.log(`codex-cli ${VERSION}`); process.exit(0); }
if (argv[0] === "login") { console.log("Logged in using ChatGPT"); process.exit(0); }
if (argv.includes("--help")) { console.log("Usage: codex app-server [OPTIONS]"); process.exit(0); } // the original waits 5 s for this when it starts
if (!argv.includes("app-server")) { console.log("{}"); process.exit(0); }
const log = (dir, line) => process.env.FAKE_CODEX_LOG && appendFileSync(process.env.FAKE_CODEX_LOG, `${dir} ${process.pid} ${line}\n`);
const send = (m) => { const line = JSON.stringify(m); log("<", line); process.stdout.write(line + "\n"); };
const note = (method, params) => send({ method, params });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const named = (p) => `fake-${(p.config?.["shell_environment_policy.set.T3CODE_THREAD_ID"] ?? `${process.pid.toString(36)}${++threads}`).slice(0, 8)}`;
const T0 = 1_782_622_440;
let threads = 0, asks = 0, goal = {}, stopped = new Set(), steers = new Map(), waiting = new Map(), running = new Map(), turnsByThread = new Map(), names = {}, terminals = new Map();
const thread = (id, over = {}) => ({ id, sessionId: id, cliVersion: "0.171.0", createdAt: T0, updatedAt: T0, cwd: process.cwd(), ephemeral: false, historyMode: "paginated", modelProvider: "openai", preview: "", projectId: null, source: "appServer", status: { type: "idle" }, turns: [], name: names[id] ?? null, ...over });
const loaded = (id, p) => ({ thread: thread(id, p.cwd ? { cwd: p.cwd } : {}), model: p.model ?? "gpt-5.4", modelProvider: "openai", cwd: p.cwd ?? process.cwd(), approvalPolicy: p.approvalPolicy ?? "on-request", approvalsReviewer: p.approvalsReviewer ?? "user", sandbox: { type: "workspaceWrite" }, reasoningEffort: "medium" });
const turn = (id, status = "inProgress", over = {}) => ({ id, items: [], itemsView: "notLoaded", status, error: null, startedAt: T0, completedAt: status === "inProgress" ? null : T0 + 2, durationMs: status === "inProgress" ? null : 2000, ...over });
const ask = (method, params) => { const id = 1000 + asks++; send({ id, method, params }); return new Promise((ok) => waiting.set(id, ok)); };
const model = (id, over = {}) => ({ id, model: id, displayName: id.replace("gpt", "GPT"), description: `${id} for tests`, hidden: false, isDefault: id === "gpt-5.4", defaultReasoningEffort: "medium", supportedReasoningEfforts: ["low", "medium", "high", "xhigh"].map((e) => ({ reasoningEffort: e, description: e })), inputModalities: ["text", "image"], serviceTiers: [{ id: "fast", name: "Fast", description: "Faster" }], ...over });
const window = (usedPercent, mins, resetsAt) => ({ usedPercent, windowDurationMins: mins, resetsAt });
const limits = (over = {}) => ({ limitId: "codex", limitName: null, planType: "pro", primary: window(12, 300, T0 + 18000), secondary: window(34, 10080, T0 + 600000), credits: null, ...over });

async function runTurn(threadId, turnId, text, params) {
  const at = { threadId, turnId }, words = text.trim().split(/\s+/), kind = /^Background command completed/.test(text) ? "heard" : words[0]?.toLowerCase();
  let n = 0; const nid = (p) => `${turnId}-${p}${++n}`;
  const started = (item) => note("item/started", { ...at, startedAtMs: T0 * 1000, item });
  const completed = (item) => note("item/completed", { ...at, completedAtMs: T0 * 1000 + 1000, item });
  const say = async (t, phase, chunks = [t]) => { const id = nid("msg"), x = phase ? { phase } : {}; started({ type: "agentMessage", id, text: "", ...x }); for (const delta of chunks) { note("item/agentMessage/delta", { ...at, itemId: id, delta }); if (chunks.length > 1) await sleep(80); } completed({ type: "agentMessage", id, text: t, ...x }); return id; };
  const cmd = (id, command, status, over = {}) => ({ type: "commandExecution", id, command, cwd: process.cwd(), processId: null, source: "agent", status, commandActions: [], aggregatedOutput: null, exitCode: status === "completed" ? 0 : null, durationMs: status === "inProgress" ? null : 10, ...over });
  const command = async (command, output, { exit = 0, processId = null, actions = [] } = {}) => { const id = nid("cmd"); started(cmd(id, command, "inProgress", { processId, commandActions: actions })); for (const line of output) { note("item/commandExecution/outputDelta", { ...at, itemId: id, delta: line }); await sleep(20); } completed(cmd(id, command, exit ? "failed" : "completed", { processId, commandActions: actions, aggregatedOutput: output.join(""), exitCode: exit })); };
  const child = async (childId, reply, how = "activity") => {
    const childTurn = `${childId}-turn-1`, c = { threadId: childId, turnId: childTurn };
    note("thread/started", { thread: thread(childId, { parentThreadId: threadId, agentNickname: "Ada", agentRole: "worker" }) });
    note("turn/started", { threadId: childId, turn: turn(childTurn) });
    const id = `${childTurn}-msg1`;
    note("item/started", { ...c, startedAtMs: T0 * 1000, item: { type: "agentMessage", id, text: "" } });
    note("item/agentMessage/delta", { ...c, itemId: id, delta: reply });
    note("item/completed", { ...c, completedAtMs: T0 * 1000 + 1000, item: { type: "agentMessage", id, text: reply } });
    note("turn/completed", { threadId: childId, turn: turn(childTurn, "completed") });
  };
  const until = async (ms = 60000) => { for (let i = 0; i < ms / 20 && !stopped.has(turnId); i++) await sleep(20); };
  const fail = (message, codexErrorInfo, willRetry = false, additionalDetails = null) => note("error", { ...at, willRetry, error: { message, codexErrorInfo, additionalDetails } });
  const usage = (total, last) => note("thread/tokenUsage/updated", { ...at, tokenUsage: { modelContextWindow: 272000, total, last } });
  const count = (inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens) => ({ inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens, totalTokens: inputTokens + outputTokens });
  let end = "completed", error = null;
  const parts = {
    stream: () => say("One two three.", "final_answer", ["One ", "two ", "three."]),
    markdown: () => say("# Title\n\nSome `code` and **bold** \u{1F680}.\n\n```js\nlet a = 1;\n```\n"),
    async reasoning() { const id = nid("think"); started({ type: "reasoning", id, summary: [], content: [] }); for (const d of ["**Looking", " at it**\n\n", "Thinking hard."]) note("item/reasoning/summaryTextDelta", { ...at, itemId: id, delta: d, summaryIndex: 0 }); note("item/reasoning/summaryPartAdded", { ...at, itemId: id, summaryIndex: 1 }); note("item/reasoning/summaryTextDelta", { ...at, itemId: id, delta: "Second part.", summaryIndex: 1 }); completed({ type: "reasoning", id, summary: ["**Looking at it**\n\nThinking hard.", "Second part."], content: [] }); await say("Done thinking.", "final_answer"); },
    async command() { await command("/bin/zsh -lc 'ls -la'", ["total 0\n", "a.txt\n"]); await command("/bin/zsh -lc 'cat README.md'", ["# Lab\n"], { actions: [{ type: "read", command: "cat README.md", name: "README.md", path: "README.md" }] }); await command("/bin/zsh -lc 'rg foo src'", ["src/a.ts:1:foo\n"], { actions: [{ type: "search", command: "rg foo src", query: "foo", path: "src" }] }); await say("Listed.", "final_answer"); },
    async failing() { await command("false", ["nope\n"], { exit: 1 }); const id = nid("cmd"); started(cmd(id, "rm -rf /", "inProgress")); completed(cmd(id, "rm -rf /", "declined")); await say("It failed."); },
    async background() { const id = nid("cmd"); started(cmd(id, "sleep 1; echo late", "inProgress", { processId: "77" })); terminals.set("77", { threadId, id }); await say("Started it in the background.", "final_answer"); setTimeout(() => { terminals.delete("77"); note("item/commandExecution/outputDelta", { ...at, itemId: id, delta: "late\n" }); completed(cmd(id, "sleep 1; echo late", "completed", { processId: "77", aggregatedOutput: "late\n" })); }, 1000); },
    async files() { const id = nid("edit"), changes = [{ path: `${process.cwd()}/new.txt`, kind: { type: "add" }, diff: "hello\nworld\n" }, { path: `${process.cwd()}/src/a.ts`, kind: { type: "update", move_path: null }, diff: "@@ -1 +1 @@\n-export const a = 1;\n+export const a = 2;\n" }, { path: `${process.cwd()}/old.txt`, kind: { type: "delete" }, diff: "bye\n" }]; started({ type: "fileChange", id, changes, status: "inProgress" }); completed({ type: "fileChange", id, changes, status: "completed" }); await say("Edited.", "final_answer"); },
    async plan() { note("turn/plan/updated", { ...at, explanation: "The plan", plan: [{ step: "Read", status: "inProgress" }, { step: "Write", status: "pending" }] }); note("turn/plan/updated", { ...at, explanation: null, plan: [{ step: "Read", status: "completed" }, { step: "Write", status: "completed" }] }); await say("Planned.", "final_answer"); },
    async proposed() { const id = nid("plan"); started({ type: "plan", id, text: "" }); for (const d of ["# Plan\n", "1. Do it\n"]) note("item/plan/delta", { ...at, itemId: id, delta: d }); completed({ type: "plan", id, text: "# Plan\n1. Do it\n" }); },
    async search() { const id = nid("web"); started({ type: "webSearch", id, query: "", action: null }); completed({ type: "webSearch", id, query: "blood language", action: { type: "search", query: "blood language", queries: ["blood language", "blood lang"] } }); const open = nid("web"); started({ type: "webSearch", id: open, query: "", action: null }); completed({ type: "webSearch", id: open, query: "https://example.com", action: { type: "openPage", url: "https://example.com" } }); await say("Found it.", "final_answer"); },
    async mcp() { const id = nid("mcp"), x = { type: "mcpToolCall", id, server: "docs", tool: "lookup", arguments: { q: "x", n: 1 } }; started({ ...x, status: "inProgress", result: null, error: null, durationMs: null }); note("item/mcpToolCall/progress", { ...at, itemId: id, message: "Half way" }); completed({ ...x, status: "completed", result: { content: [{ type: "text", text: "Answer: 42" }], structuredContent: null }, error: null, durationMs: 5 }); await say("Looked it up.", "final_answer"); },
    // An MCP app of the made-up server "cards" (harness/apps.mjs asks it for more).
    async app() { const id = nid("mcp"), x = { type: "mcpToolCall", id, server: "cards", tool: "show", arguments: { n: 1 }, mcpAppResourceUri: "ui://cards/view" }; started({ ...x, status: "inProgress", result: null, error: null, durationMs: null }); completed({ ...x, status: "completed", result: { content: [{ type: "text", text: "Card 1" }], structuredContent: { n: 1 }, _meta: null }, error: null, durationMs: 5 }); await say("Here is the card.", "final_answer"); },
    // `t3 NAME JSON` calls a tool of T3's and passes its questions on, as Codex does.
    async t3() { const [, tool, json] = text.split("\n")[0].match(/^t3 (\S+) ?(.*)$/), args = JSON.parse(json || "{}"), id = nid("mcp"), x = { type: "mcpToolCall", id, server: "t3-code", tool, arguments: args }; started({ ...x, status: "inProgress", result: null, error: null, durationMs: null }); const { t3tool } = await import("./t3-tool.mjs"), r = await t3tool({ url: t3mcp.url, headers: t3mcp.http_headers }, tool, args, (message, requestedSchema) => ask("mcpServer/elicitation/request", { ...at, serverName: "t3-code", mode: "form", message, requestedSchema })); completed({ ...x, status: r.isError ? "failed" : "completed", result: { content: r.content, structuredContent: r.structuredContent ?? null, _meta: null }, error: null, durationMs: 5 }); await say("Called it."); },
    // `t3ask NAME`: Codex's own question before it calls a tool of T3's.
    async t3ask() { const tool_name = text.split(/\s+/)[1], r = await ask("mcpServer/elicitation/request", { ...at, serverName: "t3-code", mode: "form", message: `Allow the t3-code MCP server to run tool "${tool_name}"?`, requestedSchema: { type: "object", properties: {} }, _meta: { codex_approval_kind: "mcp_tool_call", persist: ["session", "always"], tool_name, tool_title: tool_name, tool_params: {} } }); await say(`Allowed: ${JSON.stringify(r)}`); },
    async mcperror() { const id = nid("mcp"), x = { type: "mcpToolCall", id, server: "docs", tool: "lookup", arguments: {} }; started({ ...x, status: "inProgress", result: null, error: null, durationMs: null }); completed({ ...x, status: "failed", result: null, error: { message: "server exploded" }, durationMs: 5 }); await say("No luck."); },
    async dynamic() { const id = nid("dyn"), x = { type: "dynamicToolCall", id, tool: "render", arguments: { a: 1 }, namespace: null }; started({ ...x, status: "inProgress", contentItems: null, success: null, durationMs: null }); completed({ ...x, status: "completed", contentItems: [{ type: "inputText", text: "rendered" }], success: true, durationMs: 9 }); await say("Rendered."); },
    async image() { const id = nid("view"), x = { type: "imageView", id, path: `${process.cwd()}/shot.png` }; started(x); completed(x); await say("Looked at it.", "final_answer"); },
    async generate() { const id = nid("img"), png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="; started({ type: "imageGeneration", id, status: "in_progress", result: "", revisedPrompt: null }); completed({ type: "imageGeneration", id, status: "completed", result: png, revisedPrompt: "A dot" }); await say("Drew it.", "final_answer"); },
    async approve() { const id = nid("cmd"), c = "/bin/zsh -lc 'npm install'"; started(cmd(id, c, "inProgress")); const r = await ask("item/commandExecution/requestApproval", { ...at, itemId: id, startedAtMs: T0 * 1000, command: c, cwd: process.cwd(), reason: "Needs network", commandActions: [{ type: "unknown", command: "npm install" }], proposedExecpolicyAmendment: ["npm", "install"] }); const ok = JSON.stringify(r).includes("accept"); if (ok) completed(cmd(id, c, "completed", { aggregatedOutput: "added 1\n" })); else completed(cmd(id, c, "declined")); if (r?.decision === "cancel") { end = "interrupted"; return; } await say(ok ? "Installed." : "Not installed."); },
    async approvenet() { const id = nid("cmd"), c = "curl https://example.com"; started(cmd(id, c, "inProgress")); await ask("item/commandExecution/requestApproval", { ...at, itemId: id, startedAtMs: T0 * 1000, approvalId: "net-1", networkApprovalContext: { host: "example.com", protocol: "https" }, proposedNetworkPolicyAmendments: [{ host: "example.com", action: "allow" }] }); completed(cmd(id, c, "completed", { aggregatedOutput: "ok\n" })); await say("Fetched."); },
    async approvefile() { const id = nid("edit"), changes = [{ path: `${process.cwd()}/new.txt`, kind: { type: "add" }, diff: "hello\n" }]; started({ type: "fileChange", id, changes, status: "inProgress" }); const r = await ask("item/fileChange/requestApproval", { ...at, itemId: id, startedAtMs: T0 * 1000, reason: "Outside the workspace", grantRoot: null }); const ok = String(r?.decision).startsWith("accept"); completed({ type: "fileChange", id, changes, status: ok ? "completed" : "declined" }); await say(ok ? "Wrote it." : "Left it."); },
    async approveperm() { const r = await ask("item/permissions/requestApproval", { ...at, itemId: nid("perm"), startedAtMs: T0 * 1000, cwd: process.cwd(), reason: "Needs the network", permissions: { network: { enabled: true }, fileSystem: { read: null, write: ["/tmp/x"] } } }); await say(`Granted: ${JSON.stringify(r)}`); },
    async execapprove() { const r = await ask("execCommandApproval", { conversationId: threadId, callId: nid("call"), command: ["npm", "test"], cwd: process.cwd(), parsedCmd: [{ type: "unknown", cmd: "npm test" }], reason: null }); await say(`Decision: ${JSON.stringify(r)}`); },
    async patchapprove() { const r = await ask("applyPatchApproval", { conversationId: threadId, callId: nid("call"), fileChanges: { "/tmp/a.txt": { type: "add", content: "x\n" } }, reason: "why", grantRoot: null }); await say(`Decision: ${JSON.stringify(r)}`); },
    async elicit() { const r = await ask("mcpServer/elicitation/request", { ...at, serverName: "docs", mode: "form", message: "Which one?", requestedSchema: { type: "object", properties: { color: { type: "string", enum: ["red", "blue"], title: "Color" }, name: { type: "string", title: "Name" } }, required: ["color"] } }); await say(`Elicited: ${JSON.stringify(r)}`); },
    async t3tool() { const r = await ask("mcpServer/elicitation/request", { ...at, serverName: "t3-code", mode: "form", message: "Allow t3-code to run tool \"t3_thread_list\"?", requestedSchema: { type: "object", properties: {} }, _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "t3_thread_list", persist: ["session", "always"] } }); await say(`Allowed: ${JSON.stringify(r)}`); },
    async ask() { const r = await ask("item/tool/requestUserInput", { ...at, itemId: nid("ask"), isBlocking: true, questions: [{ id: "q1", header: "Color", question: "Which color?", options: [{ label: "Red", description: "Warm" }, { label: "Blue", description: "Cold" }] }, { id: "q2", header: "Name", question: "What name?", options: null, isOther: true }] }); await say(`Answers: ${JSON.stringify(r)}`); },
    async hang() { await say("Working on it."); const id = nid("cmd"); started(cmd(id, "sleep 60", "inProgress", { processId: "88" })); terminals.set("88", { threadId, id }); note("item/commandExecution/outputDelta", { ...at, itemId: id, delta: "tick\n" }); await until(); end = "interrupted"; },
    // Ends without reading what it was sent meanwhile.
    async brief() { await say("Busy for a moment."); await sleep(3000); },
    async steer() { await say("Waiting for a steer."); for (let i = 0; i < 1500 && !steers.get(turnId)?.length && !stopped.has(turnId); i++) await sleep(20); if (stopped.has(turnId)) { end = "interrupted"; return; } const s = steers.get(turnId)?.[0]; if (!s) return; const item = { type: "userMessage", id: nid("user"), clientId: s.clientUserMessageId ?? null, content: s.input }; started(item); completed(item); await say(`Steered: ${s.input.map((i) => i.text ?? i.type).join(" ")}`); },
    // Its child goes on after the turn.
    async sublate() { const c = `${turnId}-child`, id = nid("sub"), item = { type: "subAgentActivity", id, kind: "started", agentThreadId: c, agentPath: "/root/worker" }; started(item); completed(item); await say("Started one.", "final_answer"); setTimeout(() => void child(c, "Late result."), 1200); },
    async subagent() { const c = `${turnId}-child`; const id = nid("sub"); const item = { type: "subAgentActivity", id, kind: "started", agentThreadId: c, agentPath: "/root/worker" }; started(item); completed(item); await child(c, "Child result."); await sleep(100); const done = { ...item, id: nid("sub"), kind: "completed" }; completed(done); await say("The child finished.", "final_answer"); },
    async collab() { const c = `${turnId}-child`; const id = nid("col"), x = { type: "collabAgentToolCall", id, tool: "spawnAgent", senderThreadId: threadId, prompt: "Look around", model: "gpt-5.4-mini", reasoningEffort: "low" }; started({ ...x, status: "inProgress", receiverThreadIds: [], agentsStates: {} }); completed({ ...x, status: "completed", receiverThreadIds: [c], agentsStates: { [c]: { status: "running", message: null } } }); await child(c, "Looked around."); await sleep(100); const w = nid("col"), y = { type: "collabAgentToolCall", id: w, tool: "wait", senderThreadId: threadId, prompt: null }; started({ ...y, status: "inProgress", receiverThreadIds: [c], agentsStates: {} }); completed({ ...y, status: "completed", receiverThreadIds: [c], agentsStates: { [c]: { status: "completed", message: "Looked around." } } }); await say("Collected.", "final_answer"); },
    async compact() { const id = nid("compact"); started({ type: "contextCompaction", id }); completed({ type: "contextCompaction", id }); note("thread/compacted", at); await say("Compacted."); },
    async usage() { usage(count(1000, 200, 50, 10), count(1000, 200, 50, 10)); await say("Counting.", "final_answer"); usage(count(2500, 1200, 90, 20), count(1500, 1000, 40, 10)); },
    async limits() { note("account/rateLimits/updated", { rateLimits: limits({ primary: window(95, 300, T0 + 18000) }) }); await say("Nearly out."); },
    async error() { fail("Something broke", "other"); end = "failed"; error = { message: "Something broke", codexErrorInfo: "other", additionalDetails: null }; },
    /** What Codex can never read again. */
    async scramble() { const message = JSON.stringify({ error: { code: "invalid_encrypted_content", message: "x" } }); fail(message, "badRequest"); end = "failed"; error = { message, codexErrorInfo: "badRequest", additionalDetails: null }; },
    async quota() { fail("You've hit your usage limit.", "usageLimitExceeded"); end = "failed"; error = { message: "You've hit your usage limit.", codexErrorInfo: "usageLimitExceeded", additionalDetails: null }; },
    async retrying() { fail("Reconnecting... 1/5", { responseStreamDisconnected: { httpStatusCode: null } }, true, "stream closed"); await sleep(150); await say("Back again.", "final_answer"); },
    async overloaded() { const seen = (overloads.get(threadId) ?? 0) + 1; overloads.set(threadId, seen); if (seen > 2) return say("Got through.", "final_answer"); const e = { message: "Selected model is at capacity. Please try a different model.", codexErrorInfo: "serverOverloaded", additionalDetails: null }; fail(e.message, e.codexErrorInfo); end = "failed"; error = e; },
    async hook() { const run = { id: "hook-1", eventName: "postToolUse", handlerType: "command", executionMode: "sync", scope: "turn", source: "user", sourcePath: "/tmp/hooks.json", displayOrder: 0, startedAt: T0 * 1000, status: "completed", completedAt: T0 * 1000 + 5, durationMs: 5, statusMessage: null, entries: [{ kind: "warning", text: "Careful" }] }; note("hook/started", { ...at, run: { ...run, status: "running", entries: [] } }); note("hook/completed", { ...at, run }); await say("Hooked."); },
    async reroute() { note("model/rerouted", { ...at, fromModel: "gpt-5.4", toModel: "gpt-5.4-mini", reason: "highRiskCyberActivity" }); await say("Rerouted."); },
    async warn() { note("warning", { threadId, message: "Watch out" }); note("configWarning", { summary: "Bad config", details: null }); await say("Warned."); },
    async sleep() { const x = { type: "sleep", id: nid("sleep"), durationMs: 5 }; started(x); completed(x); await say("Slept."); },
    async eof() { await say("About to close."); await sleep(100); closeSync(1); await sleep(60000); },
    async leave() { (await import("./fake-tricks.mjs")).leave(); await parts.hang(); },
    async eat() { await say("Hungry."); await (await import("./fake-tricks.mjs")).eat(); },
    async crash() { await say("About to crash."); await sleep(100); process.stderr.write("fatal: boom\n"); process.exit(3); },
    async everything() { for (const k of ["reasoning", "command", "files", "plan", "search", "mcp", "usage"]) await parts[k](); },
  };
  if (text.includes("generate_title") || kind === undefined) await say("ok");
  else await (parts[kind] ?? (() => say(`Reply to: ${text}`)))();
  if (stopped.has(turnId)) end = "interrupted";
  running.delete(threadId);
  note("turn/completed", { threadId, turn: turn(turnId, end, { error }) });
}
const cards = [{ name: "show", description: "Shows a card", inputSchema: { type: "object", properties: { n: { type: "number" } } }, annotations: { readOnlyHint: true, title: "Show card" }, _meta: { ui: { resourceUri: "ui://cards/view" } } }, { name: "flip", inputSchema: { type: "object" }, annotations: null, _meta: { ui: { visibility: ["app"] } } }, { name: "hidden", inputSchema: { type: "object" }, _meta: { ui: { visibility: ["model"] } } }, { name: "sad", inputSchema: { type: "object" } }, { name: "broken", inputSchema: { type: "object" } }];
const overloads = new Map(), prompts = new Map();
// The user's MCP servers, from run/labs/LAB/codex-mcp.json (harness/gateway.mjs): {name: {status, reason?, connected?, page?, refuse?, fails?}}.
const mcp = () => { try { return JSON.parse(readFileSync(`${process.env.HOME}/../codex-mcp.json`, "utf8")); } catch { return {}; } };
let t3mcp;
const opened = (r, p) => {
  const given = Object.fromEntries(Object.entries(p.config ?? {}).filter(([k]) => k.startsWith("mcp_servers"))), t3 = given["mcp_servers.t3-code"]?.url.match(/:(\d+)\//)?.[1];
  t3mcp = given["mcp_servers.t3-code"] ?? t3mcp;
  if (t3) try { writeFileSync(`${process.env.HOME}/../codex.${t3}.servers.json`, JSON.stringify(given)); } catch {}
  setTimeout(() => { for (const [name, x] of Object.entries(mcp())) if (x.status) note("mcpServer/startupStatus/updated", { threadId: r.thread.id, name, status: x.status, error: x.status === "failed" ? "Broken" : null, failureReason: x.reason ?? null }); }, 500); return r;
};
const login = (p) => {
  const x = mcp()[p.name]; if (!x || x.refuse) return { error: { code: -32000, message: "No sign-in" } }; if (x.page) return { authorizationUrl: x.page };
  return new Promise((ok) => { const s = createServer((q, a) => { a.end("ok"); s.close(); if (x.fails !== "silent") note("mcpServer/oauthLogin/completed", { name: p.name, success: !x.fails, threadId: p.threadId }); }); s.listen(0, "127.0.0.1", () => ok({ authorizationUrl: `https://codex.invalid/authorize?redirect_uri=${encodeURIComponent(`http://127.0.0.1:${s.address().port}/callback`)}&state=s1` })); });
};
const calls = {
  initialize: () => ({ userAgent: `T3 Code/${VERSION} (Mac OS 26.0; arm64) test (T3 Code; 0.1.0)`, codexHome: process.env.CODEX_HOME ?? "/tmp/fake-codex-home", platformFamily: "unix", platformOs: "macos" }),
  "mcpServer/oauth/login": login,
  "config/mcpServer/reload": () => mcp().reload?.refuse ? { error: { code: -32000, message: "No reload" } } : {},
  "config/read": () => ({ config: {}, origins: {} }),
  "configRequirements/read": () => ({ requirements: null }),
  "account/read": () => ({ account: { type: "chatgpt", email: "someone@example.invalid", planType: "pro" }, requiresOpenaiAuth: true }),
  "account/rateLimits/read": () => ({ rateLimits: limits(), rateLimitsByLimitId: { codex: limits() } }),
  "model/list": () => ({ data: [model("gpt-5.4"), model("gpt-5.4-mini", { serviceTiers: [] })], nextCursor: null }),
  "skills/list": (p) => ({ data: (p?.cwds ?? []).map((cwd) => ({ cwd, errors: [], skills: [{ name: "tidy", description: "Tidies up", enabled: true, path: "/tmp/skills/tidy/SKILL.md", scope: "user" }] })) }),
  "thread/start": (p) => { const id = named(p); setTimeout(() => note("thread/started", { thread: thread(id, { cwd: p.cwd ?? process.cwd() }) }), 0); return opened(loaded(id, p), p); },
  "thread/resume": (p) => opened(loaded(p.threadId, p), p),
  "thread/fork": (p) => { const r = loaded(`${named(p)}-fork`, p); r.thread.forkedFromId = p.threadId; return r; },
  "thread/read": (p) => ({ thread: thread(p.threadId, { turns: p.includeTurns ? (turnsByThread.get(p.threadId) ?? []).map((t) => turn(t, "completed")) : [] }) }),
  "thread/turns/list": (p) => ({ data: (turnsByThread.get(p.threadId) ?? []).map((t) => turn(t, "completed")).reverse(), nextCursor: null }),
  "thread/revert": (p) => ({ thread: thread(p.threadId) }),
  "thread/unarchive": (p) => ({ thread: thread(p.threadId) }),
  "thread/name/set": (p) => { names[p.threadId] = p.name; setTimeout(() => note("thread/name/updated", { threadId: p.threadId, threadName: p.name }), 0); return {}; },
  "thread/unsubscribe": (p) => { setTimeout(() => note("thread/closed", { threadId: p.threadId }), 0); return { status: "unsubscribed" }; },
  "thread/goal/get": (p) => ({ goal: goal[p.threadId] ?? null }),
  "thread/goal/set": (p) => { if (/^refuse/.test(p.objective)) return { error: { code: -32600, message: "goal objective must be at most 12 characters" } }; const g = goal[p.threadId] = { threadId: p.threadId, objective: p.objective ?? goal[p.threadId]?.objective ?? "", status: p.status ?? "active", tokenBudget: null, tokensUsed: 0, timeUsedSeconds: 0, createdAt: T0, updatedAt: T0 }; if (p.status === "active" && !running.get(p.threadId)) setTimeout(() => begin(p.threadId, "Goal progress", {}, true), 20); return { goal: g }; },
  "thread/goal/clear": (p) => { const cleared = p.threadId in goal; delete goal[p.threadId]; return { cleared }; },
  "thread/compact/start": (p) => { setTimeout(() => begin(p.threadId, "compact", {}), 5); return {}; },
  "thread/backgroundTerminals/list": (p) => ({ data: [...terminals].filter(([, t]) => t.threadId === p.threadId).map(([processId, t]) => ({ processId, itemId: t.id, command: "sleep", cwd: process.cwd() })), nextCursor: null }),
  "thread/backgroundTerminals/terminate": (p) => ({ terminated: terminals.delete(p.processId) }),
  "thread/sample": (p) => ({ text: "Run the tests", responseId: `resp-${p.expectedTurnId}`, inputTokens: 900, cachedInputTokens: 800, outputTokens: 9 }),
  // "refuse WORDS" is answered with that error; "vanish" ends the process instead of an answer.
  "turn/start": (p) => /^refuse /.test(said(p)) ? { error: { code: -32600, message: said(p).slice(7) } } : said(p) === "vanish" ? process.exit(3) : ({ turn: turn(begin(p.threadId, p.input.filter((i) => i.type === "text").map((i) => i.text).join("\n"), p)) }),
  // A history that says "no memory" is refused.
  "thread/inject_items": (p) => /no memory/.test(JSON.stringify(p.items)) ? { error: { code: -32000, message: "No room for that" } } : {},
  "turn/steer": (p) => { steers.set(p.expectedTurnId, [...(steers.get(p.expectedTurnId) ?? []), p]); return { turnId: p.expectedTurnId }; },
  "turn/interrupt": (p) => { stopped.add(p.turnId); return {}; },
  "feedback/upload": (p) => ({ threadId: p.threadId }),
  "mcpServerStatus/list": (p) => ({ data: p?.serverName === "cards" ? [{ name: "cards", tools: Object.fromEntries(cards.map((t) => [t.name, t])), resources: [], resourceTemplates: [], authStatus: "unsupported" }] : mcp()[p?.serverName]?.connected ? [{ name: p.serverName, tools: {}, resources: [], resourceTemplates: [], authStatus: "oAuth", runtimeStatus: "connected" }] : [], nextCursor: null }),
  "mcpServer/resource/read": (p) => p.uri === "ui://cards/view" ? { contents: [{ uri: p.uri, mimeType: "text/html;profile=mcp-app", text: "<p>card</p>", _meta: { ui: { csp: { connectDomains: ["https://a.invalid"] }, prefersBorder: true } } }] } : { error: { code: -32002, message: `No resource ${p.uri}` } },
  "mcpServer/tool/call": (p) => p.tool === "broken" ? { error: { code: -32000, message: "The tool broke" } } : { content: [{ type: "text", text: JSON.stringify(p.arguments) }], structuredContent: { tool: p.tool }, isError: p.tool === "sad", _meta: { a: 1 } },
};
function said(p) { return p.input.filter((i) => i.type === "text").map((i) => i.text).join("\n"); }
function begin(threadId, text, params) {
  const list = turnsByThread.get(threadId) ?? []; turnsByThread.set(threadId, list);
  if (text) prompts.set(threadId, text); else text = prompts.get(threadId) ?? "";
  const turnId = `${threadId}-turn-${list.length + 1}`; list.push(turnId); running.set(threadId, turnId);
  setTimeout(() => { note("thread/status/changed", { threadId, status: { type: "active", activeFlags: [] } }); note("turn/started", { threadId, turn: turn(turnId) }); runTurn(threadId, turnId, text, params); }, 5);
  return turnId;
}
createInterface({ input: process.stdin }).on("line", async (line) => {
  log(">", line); const m = JSON.parse(line);
  if (m.method === undefined) { waiting.get(m.id)?.(m.result ?? { error: m.error }); waiting.delete(m.id); return; }
  if (m.id === undefined) return;
  // "$LAB/hold" names the requests that get no answer (harness/stop.mjs).
  try { if (readFileSync(`${process.env.HOME}/../hold`, "utf8").split(" ").includes(m.method)) return; } catch {}
  const f = calls[m.method];
  if (f) { const r = await f(m.params ?? {}); send(r.error?.code ? { id: m.id, error: r.error } : { id: m.id, result: r }); } else send({ id: m.id, result: {} });
}).on("close", () => process.exit(0));
