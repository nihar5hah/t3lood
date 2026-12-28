// A stand-in for OpenCode 1.x: `opencode serve` with its HTTP API and event stream, shaped after the original's
// testkit fixtures (opencode_*). What a prompt says decides what happens; see `scripts`.
import { createServer, Server } from "node:http";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const argv = process.argv.slice(2), env = process.env, version = env.FAKE_OPENCODE_VERSION ?? "1.14.39";
if (argv.includes("--version")) { console.log(version); process.exit(0); }
if (argv[0] !== "serve") { console.error(`fake-opencode: unknown command ${argv.join(" ")}`); process.exit(1); }
if (env.FAKE_OPENCODE_START === "fail") { console.log("starting"); console.error("bad config"); process.exit(3); }
// From some request on, it answers nothing more (left.mjs).
if (env.FAKE_OPENCODE_MUTE) { const emit = Server.prototype.emit, from = 1 + Math.floor(Math.random() * 8); let n = 0; Server.prototype.emit = function (what, ...a) { return what === "request" && ++n >= from ? true : emit.call(this, what, ...a); }; }
if (version.startsWith("2.")) { await import("./fake-opencode2.mjs"); await new Promise(() => {}); }
const arg = (n) => argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const store = env.FAKE_STATE ?? join(tmpdir(), "fake-opencode"); mkdirSync(store, { recursive: true });
let n = 0; const P = process.pid.toString(36), now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (k) => `${k}_fake${P}x${String(++n).padStart(4, "0")}`;
const auth = env.OPENCODE_SERVER_PASSWORD ? "Basic " + Buffer.from(`opencode:${env.OPENCODE_SERVER_PASSWORD}`).toString("base64") : null;
const streams = new Set(), live = new Map(), mcp = {}, waiting = new Map();
const emit = (type, properties) => { const e = { id: id("evt"), type, properties }; for (const s of streams) s.write(`data: ${JSON.stringify(e)}\n\n`); };
const file = (s) => join(store, `${s}.json`), load = (s) => { if (!live.has(s) && existsSync(file(s))) live.set(s, { ...JSON.parse(readFileSync(file(s), "utf8")), status: "idle" }); return live.get(s); };
const save = (s) => writeFileSync(file(s.info.id), JSON.stringify({ info: s.info, messages: s.messages }));
const make = (o) => { const t = now(), s = { info: { id: id("ses"), slug: "fake", version, projectID: "global", directory: process.cwd(), title: "New session", time: { created: t, updated: t }, ...o }, messages: [], status: "idle" }; live.set(s.info.id, s); save(s); emit("session.created", { sessionID: s.info.id, info: s.info }); return s; };
const status = (s, type) => { s.status = type; emit("session.status", { sessionID: s.info.id, status: { type } }); if (type === "idle") emit("session.idle", { sessionID: s.info.id }); };
const part = (s, m, p) => { const old = m.parts.findIndex((x) => x.id === p.id); if (old < 0) m.parts.push(p); else m.parts[old] = p; emit("message.part.updated", { sessionID: s.info.id, part: { ...p, sessionID: s.info.id, messageID: m.info.id }, time: now() }); };
const user = (s, o) => { const m = { info: { id: o.messageID ?? id("msg"), role: "user", sessionID: s.info.id, time: { created: now() }, agent: o.agent ?? "build", model: o.model ?? { providerID: "openai", modelID: "gpt-5" } }, parts: [] }; s.messages.push(m); emit("message.updated", { sessionID: s.info.id, info: m.info }); for (const p of o.parts ?? []) part(s, m, { id: id("prt"), ...p }); return m; };
const assistant = (s, parent) => { const m = { info: { id: id("msg"), parentID: parent.info.id, role: "assistant", mode: "build", agent: "build", path: { cwd: s.info.directory, root: "/" }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, ...parent.info.model, sessionID: s.info.id, time: { created: now() } }, parts: [] }; s.messages.push(m); emit("message.updated", { sessionID: s.info.id, info: m.info }); return m; };
const finish = (s, m, error) => { m.info = { ...m.info, time: { ...m.info.time, completed: now() }, ...(error ? { error } : { finish: "stop" }) }; emit("message.updated", { sessionID: s.info.id, info: m.info }); save(s); };
const step = (s, m, k = 1, input = 100 * k) => part(s, m, { id: id("prt"), type: "step-finish", reason: "stop", cost: 0, tokens: { input, output: 20 * k, reasoning: 5 * k, cache: { read: 40 * k, write: 10 * k } } });
const words = async (s, m, text, type = "text") => { const p = { id: id("prt"), type, text: "", time: { start: now() } }; part(s, m, p); for (const w of text.match(/\S+\s*/g) ?? []) { p.text += w; emit("message.part.delta", { sessionID: s.info.id, messageID: m.info.id, partID: p.id, field: "text", delta: w }); await sleep(15); } part(s, m, { ...p, time: { ...p.time, end: now() } }); };
const tool = async (s, m, name, input, end, during) => { const p = { id: id("prt"), type: "tool", tool: name, callID: id("call"), state: { status: "pending", input: {}, raw: "" } }; part(s, m, p); const start = now();
  const run = (o) => part(s, m, { ...p, state: { status: "running", input, time: { start }, ...o } }); run({ title: end?.title }); const over = await during?.(run, p); await sleep(30); const e = over ?? end;
  part(s, m, { ...p, state: e.error ? { status: "error", input, error: e.error, metadata: e.metadata, time: { start, end: now() } } : { status: "completed", input, output: e.output ?? "", title: e.title ?? "", metadata: e.metadata ?? {}, time: { start, end: now() }, ...(e.attachments ? { attachments: e.attachments } : {}) } }); return e; };
/** The last rule that names the permission decides. */
const rule = (s, permission) => (s.info.permission ?? []).filter((r) => r.permission === "*" || r.permission === permission).at(-1)?.action ?? "ask";
const ask = (kind, value) => new Promise((r) => { waiting.set(value.id, { r, value, kind }); emit(`${kind}.asked`, value); });
const allowed = async (s, m, p, permission, patterns) => { const a = rule(s, permission); if (a !== "ask") return a === "allow"; return (await ask("permission", { id: id("per"), sessionID: s.info.id, permission, patterns, metadata: {}, always: patterns, tool: { messageID: m.info.id, callID: p.callID } })) !== "reject"; };
const child = (s, title) => make({ parentID: s.info.id, title: `${title} (@general subagent)`, permission: [{ permission: "task", action: "deny", pattern: "*" }] });
const delegate = async (s, m, o = {}) => {
  const c = o.session ? load(o.session) : child(s, "Look around"), input = { description: "Look around", prompt: "Say CHILD_OK", subagent_type: "general", ...(o.session ? { task_id: o.session } : {}) };
  s.kid = c.info.id; const meta = { sessionId: c.info.id, model: { providerID: "openai", modelID: "gpt-5-mini" } }; let work;
  await tool(s, m, "task", input, { title: "Look around", output: "CHILD_OK", metadata: meta }, async (run) => { run({ title: "Look around", metadata: meta }); await sleep(120); work = turn(c, { parts: [{ type: "text", text: o.words ?? "Say CHILD_OK" }], agent: "general" }); if (!o.background) await work; else await sleep(150); if (c.aborted) return { error: "Task cancelled", metadata: meta }; });
  return work;
};
const scripts = [
  [/^slow/, async (s, m, u) => { await words(s, m, "Working on it."); s.slow = true; while (s.slow && !s.aborted) await sleep(30); if (!s.aborted) await words(s, m, " Steered."); }],
  [/think/, async (s, m) => { await words(s, m, "Let me think about it.", "reasoning"); await words(s, m, "Thought."); }],
  [/^tool|run it/, async (s, m) => { await words(s, m, "Running it."); await tool(s, m, "bash", { command: "echo hi", description: "Says hi" }, { title: "Says hi", output: "hi\n", metadata: { exit: 0, output: "hi\n" } }, async (_, p) => { if (!(await allowed(s, m, p, "bash", ["echo hi"]))) return { error: "The user rejected permission to use this specific tool call." }; }); await words(s, m, "Done."); }],
  [/badcmd/, async (s, m) => { await tool(s, m, "bash", { command: "false" }, { title: "false", output: "no\n", metadata: { exit: 1 } }); await tool(s, m, "bash", { command: "nope" }, { error: "Tool execution aborted" }); await tool(s, m, "read", { filePath: "/none" }, { error: "File not found: /none" }); await words(s, m, "Failed."); }],
  [/^edit/, async (s, m, u) => { const f = join(s.info.directory, "opencode.txt"), text = u.parts[0].text; await tool(s, m, "edit", { filePath: f, oldString: "", newString: text }, { title: "opencode.txt", output: "Edit applied successfully.", metadata: { diff: `Index: ${f}\n===================================================================\n--- ${f}\n+++ ${f}\n@@ -1 +1 @@\n-old\n+${text}\n`, filediff: { file: f, additions: 1, deletions: 1 }, diagnostics: {} } }, async (_, p) => { if (!(await allowed(s, m, p, "edit", ["opencode.txt"]))) return { error: "The user rejected permission to use this specific tool call." }; writeFileSync(f, text + "\n"); }); await tool(s, m, "write", { filePath: f + "2", content: "a\nb\n" }, { title: "opencode.txt2", output: "Wrote file successfully.", metadata: { filepath: f + "2", exists: false } }); await tool(s, m, "apply_patch", { patchText: "*** Begin Patch\n*** Add File: c.txt\n+c\n*** End Patch" }, { title: "1 file", output: "Success. Updated the following files:\nA c.txt", metadata: { diff: "--- c.txt\n+++ c.txt\n@@ -0,0 +1 @@\n+c\n", files: [{ filePath: "c.txt", relativePath: "c.txt", type: "add", additions: 1, deletions: 0 }] } }); await words(s, m, "Edited."); }],
  [/^look/, async (s, m) => { const d = s.info.directory;
    await tool(s, m, "read", { filePath: join(d, "a.txt"), offset: 1, limit: 20 }, { title: "a.txt", output: `<path>${join(d, "a.txt")}</path>\n<type>file</type>\n<content>\n1: one\n2: two\n\n(End of file - total 2 lines)\n</content>`, metadata: { preview: "one\ntwo", truncated: false } });
    await tool(s, m, "glob", { pattern: "**/*.txt", path: d }, { title: "", output: `${join(d, "a.txt")}\n${join(d, "b.txt")}`, metadata: { count: 2, truncated: false } });
    await tool(s, m, "grep", { pattern: "one", path: d, include: "*.txt" }, { title: "one", output: `Found 2 matches\n${join(d, "a.txt")}:\n  Line 1: one\n  Line 4: one more\n`, metadata: { matches: 2, truncated: false } });
    await tool(s, m, "webfetch", { url: "https://example.invalid/x", format: "markdown" }, { title: "https://example.invalid/x (text/html)", output: "# Page" });
    await tool(s, m, "websearch", { query: "blood lang" }, { title: "Web search: blood lang", output: "Results: none" });
    await tool(s, m, "skill", { name: "tidy" }, { title: "Loaded skill: tidy", output: "Be tidy.", metadata: { name: "tidy", dir: d } });
    await tool(s, m, "docs_look_up", { q: 1 }, { title: "docs_look_up", output: "found", attachments: [{ id: "a", type: "file", mime: "image/png", url: "data:image/png;base64,iVBORw0KGgo=" }] });
    await tool(s, m, "t3-code_t3_thread_list", { limit: 1 }, { title: "", output: "{}" });
    await tool(s, m, "custom", { x: [1, 2] }, { title: "Custom", output: "ok" }); await words(s, m, "Looked."); }],
  [/^todo/, async (s, m) => { const t = (a, b) => [{ content: "First", status: a, priority: "high" }, { content: " ", status: b, priority: "low" }, { content: "Gone", status: "cancelled", priority: "low" }]; for (const x of [t("in_progress", "pending"), t("completed", "in_progress"), t("completed", "completed")]) { await tool(s, m, "todowrite", { todos: x }, { title: "2 todos", output: JSON.stringify(x), metadata: { todos: x } }); emit("todo.updated", { sessionID: s.info.id, todos: x }); await sleep(20); } await words(s, m, "Planned."); }],
  [/^ask/, async (s, m) => { const questions = [{ header: "Which one?", question: "Which one do you want?", options: [{ label: "A", description: "the first" }, { label: "B", description: "" }] }, { header: "More Things", question: "", multiple: true, custom: false, options: [{ label: "C", description: "c" }] }]; let got; await tool(s, m, "question", { questions }, { title: "Asked 2 questions", output: "ok" }, async (_, p) => { got = await ask("question", { id: id("que"), sessionID: s.info.id, questions, tool: { messageID: m.info.id, callID: p.callID } }); if (got === "reject") return { error: "The user dismissed this question" }; }); await words(s, m, `You picked ${JSON.stringify(got)}.`); }],
  [/^delegate again/, async (s, m) => { await delegate(s, m, { session: s.kid }); await words(s, m, "PARENT_OK"); }],
  [/^delegate ask/, async (s, m) => { await delegate(s, m, { words: "tool please" }); await words(s, m, "PARENT_OK"); }],
  [/^delegate fail/, async (s, m) => { await delegate(s, m, { words: "fail please" }); await words(s, m, "PARENT_OK"); }],
  [/^delegate slow/, async (s, m) => { await delegate(s, m, { words: "slow one" }); await words(s, m, "PARENT_OK"); }],
  [/^delegate/, async (s, m) => { await delegate(s, m); await words(s, m, "PARENT_OK"); }],
  [/^background/, async (s, m) => { const work = await Promise.race([delegate(s, m, { background: true, words: "nap" }).then(() => 1)]); await words(s, m, "Left it running."); s.later = true; }],
  [/^nap/, async (s, m) => { await sleep(900); await words(s, m, "CHILD_OK"); }],
  [/^fail/, async () => { throw { name: "APIError", data: { message: "Upstream is down (key sk-abcdefghijklmnop1234)", statusCode: 500, isRetryable: false } }; }],
  [/^limit/, async () => { throw { name: "APIError", data: { message: "<none>", statusCode: 429, isRetryable: false, responseBody: "<title>Too  Many</title>" } }; }],
  [/^overflow/, async () => { throw { name: "ContextOverflowError", data: { message: "Too much context" } }; }],
  [/^squeeze/, async (s, m) => { await words(s, m, "Squeezing."); emit("session.compacted", { sessionID: s.info.id }); await words(s, m, "Squeezed."); }],
  [/^fill \d+/, async (s, m, u) => { const n = Number(u.parts[0].text.split(" ")[1]); await words(s, m, "Filling."); step(s, m, 1, n); await sleep(1200); await words(s, m, "Filled."); return n; }],
  [/^crash/, async (s, m) => { await words(s, m, "Oh no"); process.exit(7); }],
  [/^drop/, async (s, m) => { await words(s, m, "Bye"); for (const x of streams) x.end(); await sleep(400); }],
  [/^cut/, async (s, m) => { await words(s, m, "Cut"); for (const x of streams) x.destroy(); await sleep(4500); await words(s, m, "Back."); }],
  [/./, async (s, m, u) => words(s, m, `You said: ${u.parts.map((p) => p.text ?? p.mime).join(" ")}`)],
];
const turn = async (s, o) => {
  if (s.status === "busy") { user(s, o); s.slow = false; return; }
  s.aborted = false; const u = user(s, o); status(s, "busy"); if (env.FAKE_OPENCODE_LAG) await sleep(Number(env.FAKE_OPENCODE_LAG)); const m = assistant(s, u), text = u.parts[0]?.text ?? "";
  part(s, m, { id: id("prt"), type: "step-start" });
  try {
    const filled = await scripts.find(([r]) => r.test(text.replace(/^\s+/, "")))[1](s, m, u); if (s.aborted) throw { name: "MessageAbortedError", data: { message: "Aborted" } };
    step(s, m, 1, typeof filled === "number" ? filled : 100); finish(s, m);
  } catch (e) { if (!e.name || e instanceof Error) { console.error(e); e = { name: "UnknownError", data: { message: String(e) } }; } finish(s, m, e); emit("session.error", { sessionID: s.info.id, error: e }); }
  status(s, "idle");
  if (s.later) { s.later = false; (async () => { await sleep(1500); await turn(s, { parts: [{ type: "text", text: "The task finished: CHILD_OK", synthetic: true }] }); })(); }
};
const abort = (s) => { if (s.status !== "idle") { s.aborted = true; for (const [k, w] of waiting) if (w.value.sessionID === s.info.id) { waiting.delete(k); w.r("reject"); emit(w.kind === "question" ? "question.rejected" : "permission.replied", { sessionID: s.info.id, requestID: k, reply: "reject" }); } } return true; };
const models = { "gpt-5": { id: "gpt-5", name: "GPT-5", limit: { context: 200000, output: 32000 }, variants: { low: {}, high: {} }, capabilities: {} }, "gpt-5-mini": { id: "gpt-5-mini", name: "GPT-5 mini", limit: { context: 100000, input: 90000, output: 8000 }, variants: {}, capabilities: {} } };
const routes = {
  "GET /global/health": () => ({ healthy: true, version }), "GET /config": () => ({}), "GET /path": () => ({ directory: process.cwd(), state: store, config: store, worktree: "/" }), "GET /skill": () => [],
  "GET /provider": () => ({ all: [{ id: "openai", name: "OpenAI", env: [], options: {}, models }], default: { openai: "gpt-5" }, connected: ["openai"] }), "GET /config/providers": () => ({ providers: [{ id: "openai", name: "OpenAI", models }], default: { openai: "gpt-5" } }),
  "GET /agent": () => [{ name: "build", mode: "primary", native: true }, { name: "plan", mode: "primary", native: true }, { name: "general", mode: "subagent", native: true }], "GET /command": () => [{ name: "review", description: "Reviews", source: "command", hints: ["$ARGUMENTS"] }, { name: "late", description: "Never starts", source: "command", hints: [] }],
  "GET /mcp": () => mcp, "POST /mcp": (b) => { mcp[b.name] = { status: "connected" }; return mcp; }, "GET /session/status": () => Object.fromEntries([...live].filter(([, s]) => s.status !== "idle").map(([k, s]) => [k, { type: s.status }])),
  "POST /session": (b) => make(b).info,
};
createServer((req, res) => {
  const url = new URL(req.url, "http://x"), chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", async () => {
    const reply = (code, v) => { res.writeHead(code, { "content-type": "application/json" }); res.end(v === undefined ? "" : JSON.stringify(v)); };
    if (auth && req.headers.authorization !== auth) return reply(401);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}, path = url.pathname, key = `${req.method} ${path}`;
    if (env.FAKE_LOG) writeFileSync(env.FAKE_LOG, `${key} ${JSON.stringify(body)}\n`, { flag: "a" });
    if (path === "/event") { res.writeHead(200, { "content-type": "text/event-stream" }); streams.add(res); res.on("close", () => streams.delete(res)); res.write(`data: ${JSON.stringify({ id: id("evt"), type: "server.connected", properties: {} })}\n\n`); return; }
    if (routes[key]) return reply(200, routes[key](body));
    let m;
    if ((m = path.match(/^\/permission\/([^/]+)\/reply$/))) { const w = waiting.get(m[1]); if (!w) return reply(404, { name: "NotFoundError", data: { message: "No such permission" } }); waiting.delete(m[1]); emit("permission.replied", { sessionID: w.value.sessionID, requestID: m[1], reply: body.reply }); w.r(body.reply); return reply(200, true); }
    if ((m = path.match(/^\/question\/([^/]+)\/reply$/))) { const w = waiting.get(m[1]); if (!w) return reply(404, { name: "NotFoundError", data: { message: "No such question" } }); waiting.delete(m[1]); emit("question.replied", { sessionID: w.value.sessionID, requestID: m[1], answers: body.answers }); w.r(body.answers); return reply(200, true); }
    if (path === "/experimental/control-plane/move-session") { const s = load(body.sessionID); s.info.directory = body.destination.directory; save(s); return reply(200, true); }
    if (!(m = path.match(/^\/session\/([^/]+)(?:\/(\w+))?$/))) return reply(404, { name: "NotFoundError", data: { message: `No route ${key}` } });
    const s = load(decodeURIComponent(m[1])); if (!s) return reply(404, { name: "NotFoundError", data: { message: `Session not found: ${m[1]}` } });
    switch (`${req.method} ${m[2] ?? ""}`) {
      case "GET ": return reply(200, s.info);
      case "PATCH ": s.info = { ...s.info, ...body, permission: body.permission ? [...(s.info.permission ?? []), ...body.permission] : s.info.permission }; if (env.FAKE_OPENCODE_REPLACE !== "0" && body.permission) s.info.permission = body.permission; save(s); emit("session.updated", { sessionID: s.info.id, info: s.info }); return reply(200, s.info);
      case "GET message": return reply(200, s.messages);
      case "GET children": return reply(200, [...live.values()].filter((c) => c.info.parentID === s.info.id).map((c) => c.info));
      case "POST abort": return reply(200, abort(s));
      case "POST prompt_async": if (/^refuse/.test(body.parts?.[0]?.text ?? "")) return reply(400, { name: "BadRequest", data: { message: "No such model" } }); turn(s, body); return reply(204);
      case "POST command": if (body.command === "late") return; await turn(s, { ...body, model: undefined, parts: [{ type: "text", text: `Review ${body.arguments}` }, ...body.parts] }); return reply(200, s.messages.at(-1));
      case "POST summarize": { status(s, "busy"); await sleep(300); const model = { providerID: body.providerID, modelID: body.modelID }, u = user(s, { model, parts: [{ type: "compaction", auto: false }] }), m = assistant(s, u); m.info = { ...m.info, summary: true, mode: "compaction", agent: "compaction" }; await words(s, m, `Summary of ${s.messages.length - 2} messages.`); m.info.tokens = { ...m.info.tokens, output: 400 }; finish(s, m); emit("session.compacted", { sessionID: s.info.id }); status(s, "idle"); return reply(200, true); }
      case "POST fork": { const at = body.messageID ? s.messages.findIndex((x) => x.info.id === body.messageID) : s.messages.length; const c = make({ title: `${s.info.title} (fork #1)`, permission: s.info.permission }), ids = {}; c.messages = structuredClone(s.messages.slice(0, at)).map((x) => ({ info: { ...x.info, id: (ids[x.info.id] = id("msg")), sessionID: c.info.id, ...(x.info.parentID ? { parentID: ids[x.info.parentID] ?? x.info.parentID } : {}) }, parts: x.parts.map((p) => ({ ...p, id: id("prt") })) })); save(c); return reply(200, c.info); }
      case "POST message": { const m = user(s, body); save(s); return reply(200, m); }
      case "DELETE ": live.delete(s.info.id); rmSync(file(s.info.id), { force: true }); emit("session.deleted", { sessionID: s.info.id, info: s.info }); return reply(200, true);
      default: return reply(404, { name: "NotFoundError", data: { message: `No route ${key}` } });
    }
  });
}).listen(Number(arg("port") ?? 4096), arg("hostname") ?? "127.0.0.1", function () { console.log(`opencode server listening on http://127.0.0.1:${this.address().port}`); });
process.on("SIGTERM", () => process.exit(0));
