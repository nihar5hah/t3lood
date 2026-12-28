#!/usr/bin/env node
// Stand-ins for the agents' own programs in the lab "accounts": what a server starts them with is logged, and they answer like the real ones.
//   node harness/accounts-fake.mjs install LAB     wraps bin/codex and bin/claude and adds the rest (after lab.sh made the lab)
// Every call: a line {name, argv, cwd, stdin, env} in LABDIR/calls.orig.jsonl or calls.blood.jsonl.
// LABDIR/mode.json changes answers: {"codex": {"fail": "text", "code": 2, "models": [..]}, ...}; read on every call.
import { WORK } from "./where.mjs";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"; import { spawn, spawnSync } from "node:child_process"; import { basename, dirname, join } from "node:path"; import { fileURLToPath } from "node:url"; import { createInterface } from "node:readline"; import { createServer } from "node:http";
const self = fileURLToPath(import.meta.url), LABS = WORK + "/run/labs";
if (process.argv[2] === "install") {
  const bin = join(LABS, process.argv[3], "bin");
  for (const n of ["codex", "claude"]) if (!existsSync(join(bin, `${n}.base`))) renameSync(join(bin, n), join(bin, `${n}.base`));
  for (const n of ["codex", "claude", "pi", "muse", "op", "opencode", "acp", "agy", "npm", "uv", "glab"]) { writeFileSync(join(bin, n), `#!/bin/sh\nexec ${process.execPath} ${self} ${n} "$@"\n`); chmodSync(join(bin, n), 0o755); }
  writeFileSync(join(bin, "dsh"), `#!/bin/sh\nexec ${process.execPath} ${self} acp "$@"\n`); chmodSync(join(bin, "dsh"), 0o755);
  process.exit(0);
}
const [name, ...argv] = process.argv.slice(2);
const port = process.env.T3_LAB_NET, lab = process.env.HOME && existsSync(join(dirname(process.env.HOME), "net.orig.port")) ? dirname(process.env.HOME) : join(LABS, "accounts");
const side = existsSync(join(lab, "net.orig.port")) && readFileSync(join(lab, "net.orig.port"), "utf8") === port ? "orig" : "blood";
const mode = (existsSync(join(lab, "mode.json")) ? JSON.parse(readFileSync(join(lab, "mode.json"), "utf8")) : {})[name] ?? {};
const log = (x) => appendFileSync(join(lab, `calls.${side}.jsonl`), JSON.stringify({ name, argv, cwd: process.cwd(), ...x, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(CODEX|CLAUDE|MISE|PI_|MUSE|ANTHROPIC|OP_|T3_PI|OPENCODE|AGY|GEMINI|GOOGLE|npm_config_prefix|UV_|ACP_LAB)/.test(k)).sort().map(([k, v]) => [k, /PASSWORD/.test(k) ? `(${v.length})` : v])) }) + "\n");
const now = () => (existsSync(join(lab, "mode.json")) ? JSON.parse(readFileSync(join(lab, "mode.json"), "utf8")) : {})[name] ?? {};
const value = (k) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv[i + 1]; };
const base = () => { const r = spawnSync(join(lab, "bin", `${name}.base`), argv, { stdio: "inherit" }); process.exit(r.status ?? 1); };
// An answer that fits a JSON schema.
const made = (s, k = "x") => s.anyOf ? made(s.anyOf[0], k) : s.enum ? s.enum[0] : s.type === "object" ? Object.fromEntries(Object.entries(s.properties).map(([p, v]) => [p, made(v, p)])) : s.type === "array" ? [made(s.items, k)] : s.type === "integer" ? 1 : s.type === "boolean" ? false : `Made up ${k}.`;
const answer = (s) => mode.answer ?? made(s);
const stdin = () => { try { return readFileSync(0, "utf8"); } catch { return ""; } };
const fail = () => { if (mode.out) console.log(typeof mode.out === "string" ? mode.out : JSON.stringify(mode.out)); if (mode.fail) console.error(mode.fail); process.exit(mode.code ?? 1); };
if (name === "codex") {
  if (argv.includes("--help")) { console.log("Usage: codex"); process.exit(0); }
  if (argv.includes("exec") && argv[0] === "exec") {
    const said = stdin(); log({ stdin: said, schema: JSON.parse(readFileSync(value("--output-schema"), "utf8")) });
    if (mode.fail !== undefined || mode.code) fail();
    if (mode.hang) await new Promise((r) => setTimeout(r, mode.hang));
    writeFileSync(value("--output-last-message"), typeof mode.answer === "string" ? mode.answer : JSON.stringify(answer(JSON.parse(readFileSync(value("--output-schema"), "utf8"))))); process.exit(0);
  }
  if (argv.at(-3) === "mcp") { log({}); console.log(JSON.stringify(mode.mcp ?? [{ name: "docs", enabled: true }, { name: "a.b", enabled: true }, { name: "off", enabled: false }])); process.exit(mode.mcpCode ?? 0); }
  if (argv.includes("app-server")) log({}); base();
}
if (name === "claude") {
  if (argv[0] === "-p" && argv.includes("--json-schema")) {
    const said = stdin(), file = value("--settings"); log({ stdin: said, settings: file.startsWith("{") ? undefined : JSON.parse(readFileSync(file, "utf8")) });
    if (mode.noFlag && argv.includes("--no-session-persistence")) { console.error("error: unknown option '--no-session-persistence'"); process.exit(1); }
    if (mode.noImages && argv.includes("stream-json")) { console.log(JSON.stringify({ type: "result", is_error: true, result: "This model does not support images." })); process.exit(1); }
    if (mode.fail !== undefined || mode.out || mode.code) fail();
    const r = { type: "result", subtype: "success", is_error: false, result: "", structured_output: answer(JSON.parse(value("--json-schema"))) };
    console.log(JSON.stringify(mode.array || argv.includes("stream-json") ? (argv.includes("stream-json") ? r : [{ type: "system" }, r]) : r)); process.exit(0);
  }
  if (!mode.models) base();
  // Claude's own answers with other models in them.
  const c = spawn(join(lab, "bin", "claude.base"), argv, { stdio: ["inherit", "pipe", "inherit"] }); process.on("SIGTERM", () => c.kill());
  createInterface({ input: c.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return console.log(l); } if (m.response?.response?.models) m.response.response.models = mode.models; console.log(JSON.stringify(m)); }).on("close", () => process.exit(0)); await new Promise(() => {});
}
// npm and uv for the made-up packages `lab-*` and `@lab/*`; any other question goes to the real npm, whose network is the lab's.
if (name === "npm" || name === "uv") {
  const to = value("--prefix") ?? process.env.npm_config_prefix, spec = argv.find((a) => /^@?lab[-/]/.test(a)), put = (dir, command, as) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, command), `#!/bin/sh\nexec ${process.execPath} ${self} acp "$@"\n`); chmodSync(join(dir, command), 0o755); };
  if (name === "npm" && !(["root", "prefix"].includes(argv[0]) || spec)) { const real = process.env.PATH.split(":").find((d) => d !== join(lab, "bin") && existsSync(join(d, "npm"))); process.exit(spawnSync(join(real, "npm"), argv, { stdio: "inherit" }).status ?? 1); }
  log({ path: process.env.PATH.split(":")[0] }); if (mode.fail && argv.includes("install")) fail();
  if (argv[0] === "root") console.log(mode.shim ? "/usr/local/lib/node_modules" : mode.noise ? "one\ntwo" : join(to, "lib/node_modules")); if (argv[0] === "prefix") console.log(mode.shim ? "/usr/local" : to);
  if (name === "npm" && argv[0] === "install" && !mode.nothing) { const at = spec.lastIndexOf("@"), n = spec.slice(0, at), version = mode.says ?? spec.slice(at + 1).replace(/^v/, ""), bin = mode.bin ?? { [n.split("/").pop()]: "cli.js" }, home = join(to, "lib/node_modules", n); mkdirSync(home, { recursive: true }); writeFileSync(join(home, "package.json"), JSON.stringify({ name: n, version, bin })); for (const c of typeof bin === "string" ? [n.split("/").pop()] : Object.keys(bin)) put(join(to, "bin"), c); }
  if (name === "uv") { const list = join(process.env.UV_TOOL_DIR, "list.txt"), bin = process.env.UV_TOOL_BIN_DIR;
    if (argv[1] === "list") process.stdout.write(existsSync(list) ? readFileSync(list, "utf8") : ""); if (argv[1] === "dir") console.log(bin);
    if (argv[1] === "install") { const [, n, v] = /^([^=@]+)(?:==|@)(.+)$/.exec(spec); mkdirSync(process.env.UV_TOOL_DIR, { recursive: true }); writeFileSync(list, `${n.replaceAll("-", "_")} v${v}\n- ${n}\n`); put(bin, mode.command ?? n.replace(/-acp$/, "")); } }
  process.exit(0);
}
if (name === "agy") await (await import("./accounts-agy.mjs")).agy(argv, mode, now, log, (text) => typeof mode.answer === "string" ? mode.answer : JSON.stringify(mode.answer ?? Object.fromEntries((/Return a JSON object with keys?: ([a-z, ]+)/i.exec(text)?.[1].split(",").map((k) => k.trim()) ?? ["title"]).map((k) => [k, `Made up ${k}.`]))));
if (argv.includes("--version")) { console.log(mode.version ?? { pi: "0.80.3", muse: "muse 1.4.6-R2.1", op: "2.30.0", opencode: "2.4.0", acp: "1.0.0" }[name]); process.exit(0); }
const lines = createInterface({ input: process.stdin }), send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const schemaFor = (text) => /Return a JSON object with keys?: ([a-z, ]+)/i.exec(text)?.[1].split(",").map((k) => k.trim()) ?? (text.includes("keys title and needsRefinement") ? ["title"] : ["transcription"]);
const plain = (text) => typeof mode.answer === "string" ? mode.answer : JSON.stringify(mode.answer ?? Object.fromEntries(schemaFor(text).map((k) => [k, `Made up ${k}.`])));
if (name === "pi") {
  let prompt = ""; const said = [];
  const model = { provider: "anthropic", id: "claude-x", name: "Claude X", reasoning: true, contextWindow: 200000 };
  lines.on("line", (l) => {
    const m = JSON.parse(l), ok = (data) => send({ type: "response", id: m.id, command: m.type, success: true, data }); said.push(m);
    if (m.type === "get_state") ok({ model, thinkingLevel: "low" });
    else if (m.type === "get_available_models") ok({ models: mode.models ?? [model] });
    else if (m.type === "get_commands") ok({ commands: [] });
    else if (m.type === "set_model" && mode.noModel) send({ type: "response", id: m.id, command: m.type, success: false, error: mode.noModel });
    else if (m.type === "prompt") { prompt = m.message; ok({}); send({ type: "message_end", message: { role: "assistant", content: [], stopReason: mode.error ? "error" : "stop", errorMessage: mode.error } }); send({ type: "agent_settled" }); }
    else if (m.type === "get_last_assistant_text") { ok({ text: mode.empty ? "" : `Here it is:\n${plain(prompt)}` }); }
    else ok({});
  });
  lines.on("close", () => { log({ said }); process.exit(0); }); process.on("SIGTERM", () => { log({ said }); process.exit(0); });
}
if (name === "muse") {
  const said = []; let session = 0, turn;
  lines.on("line", (l) => {
    const m = JSON.parse(l); said.push(m); const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result }), note = (method, params) => send({ jsonrpc: "2.0", method, params });
    if (m.method === "initialize") ok({ schema: { fingerprint: "f", version: 1 }, serverInfo: { name: "muse", version: "1" } });
    else if (m.method === "model/list") ok({ providerId: "meta", models: [{ providerId: "meta", modelId: "muse-large", displayLabel: "Muse Large", isDefault: true, variants: ["low", "high"], defaultReasoningEffort: "high" }] });
    else if (m.method === "session/start") ok({ session: { sessionId: `s${++session}` } });
    else if (m.method === "turn/start") {
      turn = m.params.commandId ?? m.params.turnId; ok({ turnId: turn }); const sessionId = m.params.sessionId;
      if (mode.error) return note("turn/completed", { sessionId, turnId: turn, terminal: "failed", error: mode.error });
      note("item/completed", { sessionId, item: { itemId: "i1", kind: "agentMessage", revision: 1, turnId: turn, text: plain(m.params.input[0].text) } });
      note("turn/completed", { sessionId, turnId: turn, terminal: "completed" });
    } else if (m.id !== undefined) ok({});
  });
  const end = () => { log({ said }); process.exit(0); }; lines.on("close", end); process.on("SIGTERM", end);
}
if (name === "opencode" && argv[0] === "upgrade") { log({ home: process.env.HOME }); if (mode.next) writeFileSync(join(lab, "mode.json"), JSON.stringify({ hub: "ok", chatgpt: "ok", opencode: { ...mode, version: mode.next } })); process.exit(0); }
if (name === "opencode") {
  const own = argv.includes("--service"), at = own ? join(process.env.XDG_STATE_HOME, "opencode", "service.json") : "", old = own && existsSync(at) ? JSON.parse(readFileSync(at, "utf8")) : {}, note = `${at}.last`;
  log({ handoff: process.env.OPENCODE_PTY_HANDOFF }); const listeners = new Set(), pw = own ? "made-up" : process.env.OPENCODE_PASSWORD ?? process.env.OPENCODE_SERVER_PASSWORD, two = !(mode.version ?? "2").startsWith("1"); let n = 0;
  const tell = (type, data, extra) => { for (const r of listeners) r.write(`data: ${JSON.stringify({ id: `evt_${++n}`, created: Date.now(), type, ...(/^session\.(text\.ended|execution)/.test(type) ? { durable: { aggregateID: data.sessionID, seq: n, version: 1 } } : {}), data, ...extra })}\n\n`); };
  createServer((q, r) => { let body = ""; q.on("data", (b) => body += b); q.on("end", () => {
    const m = now(), [path] = q.url.split("?"), send = (v, code = 200) => { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
    if (q.headers.authorization !== "Basic " + Buffer.from("opencode:" + pw).toString("base64")) { r.writeHead(401); return r.end(); }
    if (!/health|info|event/.test(path)) log({ request: `${q.method} ${q.url}`, directory: q.headers["x-opencode-directory"], body: body ? JSON.parse(body) : undefined });
    if (/persistent-pty\/handoff$/.test(path)) return send({ handoff: m.pass ? { directory: "/x", instanceID: "i", ...(m.pass === "bad" ? {} : { ticket: "t" }), expiresAt: Date.now() + 60000 } : null });
    if (path === "/global/health") return two ? send({}, 404) : send({ healthy: true, version: m.version });
    if (path === "/api/info") return two ? send({ version: (own ? mode : m).version ?? "2.4.0", pid: process.pid, urls: [], paths: { tmp: "/tmp" } }) : send({}, 404);
    const model = { id: "gpt-x", name: "GPT X", variants: { low: {}, high: {} }, limit: { context: 1000, output: 100 } };
    if (path === "/provider") return send(m.providers ?? { connected: ["openai"], all: [{ id: "openai", name: "OpenAI", models: { "gpt-x": model } }] });
    if (["/agent", "/command", "/skill"].includes(path)) return send([]);
    if (path === "/session" && q.method === "POST") return m.noSession ? send({ name: "BadRequest", data: { message: "no" } }, 400) : send({ id: "ses_1" });
    if (/^\/session\/[^/]+\/message$/.test(path)) return send(m.error ? { info: { error: m.error }, parts: [] } : { info: {}, parts: m.empty ? [] : [{ type: "step-start" }, { type: "text", text: plain(JSON.parse(body).parts[0].text) }] });
    if (path === "/api/event") { r.writeHead(200, { "content-type": "text/event-stream" }); r.write(`data: ${JSON.stringify({ id: "evt_0", created: Date.now(), type: "server.connected", data: {} })}\n\n`); listeners.add(r); return r.on("close", () => listeners.delete(r)); }
    const at = "2026-01-01T00:00:00.000Z", where = { directory: process.cwd() };
    if (path === "/api/model") return send({ location: { directory: where.directory, project: { id: "p", directory: where.directory } }, data: m.catalog ?? [{ id: "gpt-x", modelID: "gpt-x", providerID: "openai", name: "GPT X", capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [{ id: "low" }, { id: "high" }], time: { released: 1767225600000 }, cost: [], status: "active", enabled: true, limit: { context: 1000, output: 100 } }] });
    if (path === "/api/session" && q.method === "POST") { const b = JSON.parse(body); return m.noSession ? send({ _tag: "InvalidRequestError", message: "no" }, 400) : send({ data: { id: "ses_1", projectID: "p", title: b.title ?? "x", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 }, location: b.location, model: b.model } }); }
    if (/\/prompt$/.test(path)) {
      const id = path.split("/")[3], b = JSON.parse(body); send({ data: { id: "msg_1", sessionID: id, time: { created: Date.now() }, type: "user", delivery: "steer", payload: { text: b.text } } });
      return setTimeout(() => {
        if (m.ask) tell("permission.asked", { id: "per_1", sessionID: id, action: "read", resources: ["*"] });
        if (m.error) return tell("session.execution.failed", { sessionID: id, error: m.error });
        if (m.stop) return tell("session.execution.interrupted", { sessionID: id, reason: "user" });
        if (!m.empty) tell("session.text.ended", { sessionID: id, assistantMessageID: "msg_2", ordinal: 0, text: plain(b.text) });
        tell("session.execution.succeeded", { sessionID: id });
      }, 100);
    }
    if (q.method === "DELETE") { r.writeHead(two ? 204 : 200, { "content-type": "application/json" }); return r.end(two ? undefined : "true"); }
    if (/reply$/.test(path)) { r.writeHead(204); return r.end(); }
    send(m.other?.[path] ?? { location: { directory: where.directory, project: { id: "p", directory: where.directory } }, data: [] });
  }); }).listen(own ? +readFileSync(note, "utf8") : +value2("--port"), "127.0.0.1", () => { const url = "http://127.0.0.1:" + (own ? readFileSync(note, "utf8") : value2("--port")); if (own) writeFileSync(at, JSON.stringify({ id: `s${process.pid}`, version: mode.version, url, pid: process.pid, password: pw })); console.log("opencode server listening on " + url); });
  let told = now().tell?.n; setInterval(() => { const t = now().tell; if (t && t.n !== told) { told = t.n; tell(t.type, {}, t.extra); } }, 100).unref();
  process.on("SIGTERM", () => process.exit(0));
}
function value2(k) { return argv.find((a) => a.startsWith(k + "=")).slice(k.length + 1); }
if (name === "acp" && argv.includes("login")) {
  process.stdout.write(`\x1b[1mSign in to the lab\x1b[0m ${process.stdout.columns}x${process.stdout.rows} ${process.env.TERM} ${process.env.ACP_LAB_WAY ?? "-"}\r\nCode: `);
  process.stdout.on("resize", () => process.stdout.write(`\r\nnow ${process.stdout.columns}x${process.stdout.rows}\r\n`));
  lines.on("line", (l) => { log({ typed: l }); console.log(`got ${l}`); if (l === "more") return; if (l === "long") { for (let k = 0; k < 400; k++) console.log("x".repeat(60) + k); return; } if (l === "bad") { console.log("That code\r\n  is \x1b[31mwrong\x1b[0m."); process.exit(3); } setTimeout(() => process.exit(0), 100); });
} else if (name === "acp") {
  if (argv.includes("--help")) process.exit(0);
  const said = []; const model = { id: "model", name: "Model", category: "model", type: "select", currentValue: "one", options: [{ value: "one", name: "One" }, { value: "two", name: "Two" }] };
  if (argv.includes("--learn")) model.options.push(...["three", "four", "five"].map((v) => ({ value: v, name: v })));
  const opts = () => mode.noOptions ? [] : argv.includes("--learn") ? [model, ...(model.currentValue === "three" ? [] : [{ id: `depth`, name: "Depth", category: "thought_level", type: "select", currentValue: "low", options: [{ value: "low", name: "Low" }, { value: model.currentValue, name: model.currentValue }] }])] : [model];
  lines.on("line", (l) => {
    const m = JSON.parse(l); said.push(m); const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result }), no = (code, message) => send({ jsonrpc: "2.0", id: m.id, error: { code, message } }), up = (update) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "5b7b1c1e-7c1f-4d5e-9b63-1f0a4a9c0a01", update } });
    if (m.method === "initialize") ok(mode.initialize ?? { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { delete: {} } }, agentInfo: { name, version: "1.0.0" }, authMethods: mode.authMethods ?? [] });
    else if (m.method === "session/new") mode.signedOut ? no(-32000, "Authentication required") : ok({ sessionId: "5b7b1c1e-7c1f-4d5e-9b63-1f0a4a9c0a01", configOptions: opts(), ...(mode.models ? { models: mode.models } : {}) });
    else if (m.method === "session/set_config_option") { if (mode.refuse) return no(-32602, "no"); model.currentValue = m.params.value; ok({ configOptions: opts() }); }
    else if (m.method === "session/prompt") {
      if (mode.error) return no(mode.error.code, mode.error.message);
      if (mode.tool) up({ sessionUpdate: "tool_call", toolCallId: "t", title: "x", kind: "read", status: "pending" });
      if (mode.permission) send({ jsonrpc: "2.0", id: 900, method: "session/request_permission", params: { sessionId: "5b7b1c1e-7c1f-4d5e-9b63-1f0a4a9c0a01", toolCall: { toolCallId: "t" }, options: [{ optionId: "a", name: "Allow", kind: "allow_once" }] } });
      if (!mode.empty) for (const part of plain(m.params.prompt[0].text).match(/.{1,40}/gs)) up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: part } });
      setTimeout(() => ok({ stopReason: mode.stop ?? "end_turn" }), 50);
    } else if (m.method && m.id !== undefined) ok({});
  });
  const patch = value("--patch"), end = () => { log({ said, ...(patch ? { patch: JSON.parse(readFileSync(patch, "utf8")) } : {}) }); process.exit(0); }; lines.on("close", end); process.on("SIGTERM", end);
}
if (name === "op") { log({}); if (mode.fail) { console.error(mode.fail); process.exit(1); } const bad = /missing/, val = (r) => bad.test(r) ? "" : "made-up-secret"; if (argv.includes("read")) { process.stdout.write(val(argv.at(-1))); process.exit(0); } if (argv.includes("inject")) { const t = readFileSync(argv[argv.indexOf("-i") + 1], "utf8"); if (bad.test(t)) process.exit(1); process.stdout.write(t.replace(/\{\{ (.*?) \}\}/g, (_, r) => val(r))); process.exit(0); } console.log("[]"); process.exit(0); }
if (name === "glab") { if (argv[0] === "api") log({}); const n = argv.at(-1).split("/").at(-1); if (argv[0] !== "api" || n === "9") { console.error("glab: not signed in"); process.exit(1); } console.log(JSON.stringify(n === "7" ? { title: "Seven", description: null } : { title: "Eight", description: "It is eight" })); process.exit(0); }
