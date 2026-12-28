// A stand-in for the Cursor Agent SDK worker (`bin.mjs __cursor-sdk-worker`): JSON lines on stdin and stdout, as in the original's
// CursorAgentSdkWorkerProtocol.ts. The words of a prompt pick what the agent does. Conversations live in $HOME/.fake-cursor/AGENT.json.
// The original reaches it through NODE_OPTIONS=--import=harness/cursor-hook.mjs, Blood through T3CODE_CURSOR_WORKER.
import { closeSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
const dir = `${process.env.HOME}/.fake-cursor`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(dir, { recursive: true });
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const log = (o) => appendFileSync(`${dir}/log.jsonl`, JSON.stringify(o) + "\n");
const load = (id) => { try { return JSON.parse(readFileSync(`${dir}/${id}.json`, "utf8")); } catch { return undefined; } };
const save = (a) => writeFileSync(`${dir}/${a.id}.json`, JSON.stringify(a));
const sessions = new Map(), runs = new Map(), stops = new Map();
const fail = (method, name, message, more = {}) => ({ method, cause: { name, message, ...more } });
let count = 0;

async function play(r, text) {
  const say = (update) => { if (!r.over) out({ type: "delta", sendId: r.id, update }); };
  const words = async (s) => { for (const w of s.match(/\S+\s*/g) ?? []) { say({ type: "text-delta", text: w }); await sleep(15); } };
  const call = (n) => `call-${r.run}-${n}`;
  const tool = async (n, type, args, result, ms = 60) => {
    say({ type: "tool-call-started", callId: call(n), modelCallId: "m", toolCall: { type, args } }); await sleep(ms);
    say({ type: "tool-call-completed", callId: call(n), modelCallId: "m", toolCall: { type, args, result } }); await sleep(20);
  };
  const ok = (value) => ({ status: "success", value }), no = (error) => ({ status: "error", error });
  const shell = (command, stdout, exitCode = 0) => ["shell", { command, workingDirectory: r.cwd }, ok({ stdout, stderr: exitCode ? "no such thing" : "", exitCode, signal: "", executionTime: 3 })];
  const has = (w) => new RegExp(`(^|\\W)${w}(\\W|$)`).test(text);
  say({ type: "user-message-appended" }); say({ type: "step-started", stepId: 1 });
  if (has("think")) { for (const w of ["Weighing ", "the ", "options."]) { say({ type: "thinking-delta", text: w }); await sleep(20); } say({ type: "thinking-completed", thinkingDurationMs: 60 }); }
  if (has("tool")) {
    const id = call(1), args = { command: "echo hi", workingDirectory: r.cwd };
    await words("Running it. ");
    say({ type: "partial-tool-call", callId: id, modelCallId: "m", toolCall: { type: "shell", args: { command: "echo" } } }); await sleep(20);
    say({ type: "tool-call-started", callId: id, modelCallId: "m", toolCall: { type: "shell", args } }); await sleep(30);
    say({ type: "shell-output-delta", event: { toolCallId: id, case: "stdout", value: { data: "hi\n" } } }); await sleep(30);
    say({ type: "tool-call-completed", callId: id, modelCallId: "m", toolCall: { type: "shell", args, result: ok({ stdout: "hi\n", stderr: "", exitCode: 0, signal: "", executionTime: 3 }) } });
  }
  if (has("stream")) { // Output that only arrives while it runs.
    const id = call(2), args = { command: "make" }; say({ type: "tool-call-started", callId: id, modelCallId: "m", toolCall: { type: "shell", args } });
    for (const w of ["one\n", "two\n"]) { say({ type: "shell-output-delta", event: { case: "stderr", value: { data: w } } }); await sleep(30); }
    say({ type: "tool-call-completed", callId: id, modelCallId: "m", toolCall: { type: "shell", args, result: no("Sandbox refused it") } });
  }
  if (has("badcmd")) await tool(3, ...shell("false", "", 2));
  if (has("edit")) {
    writeFileSync(`${r.cwd}/src/a.ts`, "export const a = 2;\n");
    await tool(4, "edit", { path: `${r.cwd}/src/a.ts` }, ok({ linesAdded: 1, linesRemoved: 1, diffString: "-export const a = 1;\n+export const a = 2;" }));
    writeFileSync(`${r.cwd}/note.txt`, "note\n");
    await tool(5, "write", { path: `${r.cwd}/note.txt`, fileText: "note\n" }, ok({ linesCreated: 1, fileSize: 5 }));
    await tool(6, "delete", { path: `${r.cwd}/gone.txt` }, no("File not found"));
  }
  if (has("look")) {
    await tool(7, "read", { path: `${r.cwd}/README.md` }, ok({ content: "# Lab\n", totalLines: 1, fileSize: 6 }));
    await tool(8, "grep", { pattern: "Lab", path: r.cwd, outputMode: "content" }, ok({ workspaceResults: { [r.cwd]: { type: "content", output: { matches: [{ file: "README.md", lineNumber: 1, line: "# Lab" }], totalMatches: 1 } } } }));
    await tool(9, "grep", { pattern: "a", outputMode: "files_with_matches" }, ok({ workspaceResults: { w: { type: "files", output: { files: ["src/a.ts"] } }, v: { type: "count", output: { counts: [{ file: "x", count: 1 }, { file: "y", count: 2 }] } } } }));
    await tool(10, "glob", { globPattern: "**/*.ts", targetDirectory: `${r.cwd}/src` }, ok({ files: ["src/a.ts"], totalFiles: 1 }));
    await tool(11, "ls", { path: r.cwd }, ok({ directoryTreeRoot: { absPath: r.cwd, childrenFiles: [{ name: "README.md" }], childrenDirs: [{ absPath: `${r.cwd}/src`, childrenFiles: [{ name: "a.ts" }], childrenDirs: [] }] } }));
    await tool(12, "readLints", { paths: ["src/a.ts"] }, ok({ fileDiagnostics: [{ path: "src/a.ts", diagnostics: [{ message: "Unused", range: { start: { line: 2, character: 4 } } }, { message: "Odd" }] }], totalFiles: 1, totalDiagnostics: 2 }));
    await tool(13, "semSearch", { query: "where is a", targetDirectories: ["src", "lib"] }, ok({ results: "src/a.ts: a" }));
    await tool(14, "semSearch", { query: "where is b" }, no({ message: "Index is missing" }));
    await tool(15, "generateImage", { description: "a cat" }, ok({ filePath: "cat.png" }));
  }
  if (has("mcp")) {
    await tool(16, "mcp", { providerIdentifier: "linear", toolName: "get_issue", args: { id: "A-1" } }, ok({ isError: false, content: [{ text: { text: "Issue A-1" } }, { image: { mimeType: "image/png", data: "iVBORw0KGgo=" } }] }));
    await tool(17, "mcp", { providerIdentifier: "t3-code", toolName: "t3_thread_list" }, ok({ isError: true, content: [{ text: { text: "No" } }] }));
    await tool(18, "webSearch", { query: "x" }, ok({ hits: 2 }));
  }
  if (has("todo")) {
    const todos = (a, b) => [{ id: "1", content: "First", status: a }, { id: "2", content: "Second", status: b }, { id: "3", content: "Dropped", status: "cancelled" }];
    await tool(19, "updateTodos", { todos: todos("inProgress", "pending") }, ok({ todos: todos("inProgress", "pending"), totalCount: 3 }));
    await tool(20, "updateTodos", { todos: todos("completed", "inProgress"), merge: true }, ok({ todos: todos("completed", "completed"), totalCount: 3 }));
  }
  if (has("plan")) {
    const args = (plan) => ({ name: "Plan", plan });
    for (const p of ["# Plan", "# Plan\n\n1. Do it"]) { say({ type: "partial-tool-call", callId: call(21), modelCallId: "m", toolCall: { type: "createPlan", args: args(p) } }); await sleep(30); }
    say({ type: "tool-call-completed", callId: call(21), modelCallId: "m", toolCall: { type: "createPlan", args: args("# Plan\n\n1. Do it"), result: ok({}) } });
  }
  if (has("delegate")) {
    const id = call(22), args = { description: "Count files", prompt: "Count the files", subagentType: { kind: "general" }, model: "composer-2.5-fast" };
    const sub = (taskUpdate) => say({ type: "tool-call-delta", callId: id, modelCallId: "m", taskUpdate });
    say({ type: "tool-call-started", callId: id, modelCallId: "m", toolCall: { type: "task", args } }); await sleep(30);
    sub({ type: "thinking-delta", text: "Counting" }); sub({ type: "thinking-completed" }); await sleep(20);
    const inner = { type: "shell", args: { command: "ls | wc -l" } }, done = { ...inner, result: ok({ stdout: "3\n", stderr: "", exitCode: 0, signal: "", executionTime: 1 }) };
    sub({ type: "tool-call-started", callId: "in-1", toolCall: inner }); await sleep(20); sub({ type: "tool-call-completed", callId: "in-1", toolCall: done });
    if (has("open")) sub({ type: "tool-call-started", callId: "in-2", toolCall: { type: "read", args: { path: "a" } } });
    if (has("long")) await sleep(15000);
    for (const w of ["There ", "are 3."]) { sub({ type: "text-delta", text: w }); await sleep(20); }
    const steps = [
      { type: "toolCall", callId: "in-1", message: done }, { type: "toolCall", message: { type: "glob", args: { globPattern: "*" }, result: ok({ files: ["a"], totalFiles: 1 }) } },
      { toolCall: { toolCallId: "in-3", readToolCall: { args: { path: "README.md" }, result: { success: { content: "x", totalLines: 1, fileSize: 1 } } } } },
      { toolCall: { toolCallId: "in-4", shellToolCall: { args: {}, result: { permissionDenied: { command: "rm x" } } } } },
      { toolCall: { grepToolCall: { args: { pattern: "q" }, result: { success: { workspaceResults: { w: { content: { matches: [{ file: "f", matches: [{ lineNumber: 4, content: "q!" }] }], totalMatchedLines: 1 } } } } } } } },
      { assistantMessage: { text: "There are 3." } }, ...(has("more") ? [{ type: "assistantMessage", message: { text: "Nothing else." } }] : []),
    ];
    if (!has("left")) say({ type: "tool-call-completed", callId: id, modelCallId: "m", toolCall: { type: "task", args, result: has("broken") ? no("Subagent died") : ok({ conversationSteps: steps, agentId: "x", isBackground: false, ...(has("more") ? { resultSuffix: "Done." } : {}) }) } });
    await sleep(20);
  }
  if (has("background")) {
    const shellId = `sh-${r.run}`, session = r.session, event = { id: shellId, pid: 4242, command: "sleep 2 && echo built" };
    out({ type: "backgroundShell", sessionId: session, event: { type: "started", ...event } });
    let over = false; const end = (stopped) => { if (over) return; over = true; stops.delete(`${session}:${shellId}`); out({ type: "backgroundShell", sessionId: session, event: { type: "ended", ...event, stopped, ...(stopped ? {} : { exitCode: has("badly") ? 3 : 0, outputPath: "/tmp/out.txt" }) } }); };
    stops.set(`${session}:${shellId}`, () => end(true)); setTimeout(() => end(false), has("early") ? 100 : 2500);
    if (has("early")) await sleep(300);
  }
  if (has("slow") || has("nap")) { await words("Taking my time. "); for (let i = 0; i < 80 && !r.cancelled; i++) await sleep(50); }
  for (const s of r.steers.splice(0)) await words(`Steered: ${s} `);
  if (r.cancelled) return { status: "cancelled" };
  if (has("eof")) { closeSync(1); await sleep(60000); }
  if (has("crash")) { process.stderr.write("worker blew up\n"); process.exit(7); }
  if (has("trouble")) { await words("Error: ConnectError: [unavailable] no route"); return { status: "finished" }; }
  if (has("fail")) return { status: "error", error: { name: "Error", message: "The model gave up", code: "model_error" }, drop: has("drop") };
  if (has("limit")) return { throws: fail("run.wait", "RateLimitError", "Usage limit reached", { code: "resource_exhausted", status: 429 }) };
  if (has("broke")) return { throws: fail("run.wait", "Error", "socket hang up", { code: "ECONNRESET" }) };
  if (has("quiet")) return { status: "finished", result: "Only at the end." };
  await words(`Reply to: ${text.slice(0, 200)}`);
  say({ type: "step-completed", stepId: 1, stepDurationMs: 1 });
  say({ type: "turn-ended", usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 10, cacheWriteTokens: 5, ...(has("think") ? { reasoningTokens: 7 } : {}) } });
  if (has("tired")) return { status: "error", error: { name: "Error", message: "Connection failed repeatedly" } };
  return { status: "finished", result: "all" };
}

/** What the user asked, without T3's own words around it. */
const bare = (t) => (/<user_request>\n([\s\S]*)\n<\/user_request>/.exec(t)?.[1] ?? t).split("<runtime_info>")[0].trim();
const handle = {
  open(q) {
    const agent = q.operation === "resume" ? load(q.agentId) : { id: `agent-${randomUUID()}`, messages: [], runs: [] };
    if (!agent) return { error: fail("agent.resume", "Error", `Agent ${q.agentId} not found`) };
    if (q.options.model?.id === "nope") return { error: fail(`agent.${q.operation}`, "ConfigurationError", "Cannot use this model: nope", { sdkErrorKind: "ConfigurationError" }) };
    save(agent); sessions.set(q.id, { agent: agent.id, cwd: q.options.local?.cwd ?? process.cwd() });
    return { result: { agentId: agent.id } };
  },
  async send(q) {
    const s = sessions.get(q.sessionId); if (!s) return { error: fail("run.start", "Error", "Cursor SDK session is not open.") };
    const agent = load(s.agent), full = typeof q.message === "string" ? q.message : q.message.text, run = `run-${randomUUID()}`, text = q.resume ? `resumed ${bare(agent.last ?? "")}`.replace(/slow|nap/g, "calm") : bare(full);
    for (const phase of ["connecting", "loading"]) { out({ type: "startupPhase", sendId: q.id, phase }); await sleep(20); }
    if (/refuse/.test(text)) return { error: fail("run.start", "Error", "The service said no", { status: 503 }) };
    if (/blocked/.test(text) && Object.keys(q.options?.mcpServers ?? {}).length > 0) return { error: fail("run.start", "Error", "Request failed", { cause: { name: "InlineMcpServersBlockedError", message: "Blocked", servers: Object.keys(q.options.mcpServers) } }) };
    const t3 = q.options?.mcpServers?.["t3-code"]; if (t3?.url) try { writeFileSync(`${process.env.HOME}/../agent.${new URL(t3.url).port}.json`, JSON.stringify(t3)); } catch {}
    const r = { id: q.id, session: q.sessionId, run, cwd: s.cwd, steers: [], cancelled: false, over: false }; runs.set(q.id, r);
    out({ type: "response", id: q.id, ok: true, result: { runId: run, agentId: agent.id } });
    if (q.summarize) { await sleep(50); out({ type: "delta", sendId: q.id, update: { type: "summary-started" } }); await sleep(100); out({ type: "delta", sendId: q.id, update: { type: "summary-completed" } }); agent.messages = [{ type: "assistant", uuid: `m-${++count}-${run}`, agent_id: agent.id, message: { text: "Summary" } }]; save(agent); out({ type: "runDone", sendId: q.id, ok: true, result: { id: run, status: "finished", result: "Summary" } }); return; }
    const end = await play(r, text); r.over = true; runs.delete(q.id);
    const kept = !(end.drop || /drop/.test(text)), now = load(s.agent);
    now.last = full;
    if (kept && !(r.cancelled && /forget/.test(text))) { now.runs.push(run); now.messages.push({ type: "user", uuid: `u-${run}`, agent_id: agent.id, run, message: { text } }, { type: "assistant", uuid: `a-${run}`, agent_id: agent.id, run, message: { content: [{ type: "text", text: `Reply to: ${text}` }] } }); }
    save(now);
    if (end.throws) return void out({ type: "runDone", sendId: q.id, ok: false, error: end.throws });
    out({ type: "runDone", sendId: q.id, ok: true, result: { id: run, status: end.status, ...(end.result ? { result: end.result } : {}), ...(end.error ? { error: end.error } : {}) } });
  },
  stopBackgroundShell(q) { stops.get(`${q.sessionId}:${q.shellId}`)?.(); return { result: null }; },
  steer(q) { const r = runs.get(q.sendId); if (!r || /later/.test(q.text)) return { result: "revert_to_followup" }; r.steers.push(q.text); return { result: "complete_delivered" }; },
  cancel(q) { const r = runs.get(q.sendId); if (r) r.cancelled = true; return { result: null }; },
  listMessages: (q) => ({ result: load(sessions.get(q.sessionId).agent).messages.map(({ run, ...m }) => m) }),
  readContextUsage: () => ({ result: { usedTokens: 1234, maxTokens: 200000 } }),
  runCheckpointed(q) { const a = load(sessions.get(q.sessionId).agent); return { result: q.runId === undefined ? a.runs.length > 0 : a.runs.includes(q.runId) }; },
  rewindAfterRun(q) { const a = load(sessions.get(q.sessionId).agent), at = a.runs.indexOf(q.runId); if (at < 0) return { error: fail("agent.rewind", "Error", "Run not found") }; a.runs = a.runs.slice(0, at + 1); a.messages = a.messages.filter((m) => !m.run || a.runs.includes(m.run)); save(a); return { result: null }; },
  textGenerate: (q) => { // $LAB/mode.json's "cursor" picks how it ends (harness/accounts-text.mjs).
    let m = {}; try { m = JSON.parse(readFileSync(`${process.env.HOME}/../mode.json`, "utf8")).cursor ?? {}; } catch {}
    const w = process.env.T3CODE_CURSOR_WORKER ? "blood" : "orig";
    if (process.env.HOME?.endsWith("/accounts/home")) appendFileSync(`${process.env.HOME}/../calls.${w}.jsonl`, JSON.stringify({ cursor: { ...q, id: 0, cwd: "CWD", stateRoot: "STATE" } }) + "\n");
    if (m.stage) return { error: fail(`textGenerate.${m.stage}`, "Error", "no") };
    return { result: { id: "t", status: m.status ?? "finished", ...(m.error ? { error: m.error } : {}), result: m.answer ?? JSON.stringify({ title: "A fake title", branch: "fake-branch", subject: "Fake subject", body: "" }) } };
  },
  cancelTextGenerate: () => ({ result: null }),
  closeSession(q) { sessions.delete(q.sessionId); for (const r of runs.values()) if (r.session === q.sessionId) { r.over = r.cancelled = true; } return { result: null }; },
  close() { setTimeout(() => process.exit(0), 20); return { result: null }; },
};
createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  const q = JSON.parse(line); log({ pid: process.pid, ...q });
  // "$LAB/hold" names the requests that get no answer (harness/stop.mjs).
  try { if (readFileSync(`${process.env.HOME}/../hold`, "utf8").split(" ").includes(q.operation ?? q.type)) return; } catch {}
  const a = await handle[q.type](q);
  if (a) out({ type: "response", id: q.id, ok: !a.error, ...(a.error ? { error: a.error } : { result: a.result }) });
}).on("close", () => process.exit(0));
