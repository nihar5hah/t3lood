// Runs one scenario of tool calls, made by agents in fresh threads, on a lab server, and prints every answer with ids
// and times made stable.
//   node harness/tools.mjs LAB orig|blood SCENARIO...
//   node harness/tools.mjs LAB diff SCENARIO...           both, and where they differ
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync } from "node:fs"; import { createHash, createHmac, randomUUID } from "node:crypto"; import { createServer } from "node:http"; import { fileURLToPath } from "node:url";
import { join } from "node:path"; import { stable, world } from "./runs.mjs"; import { labs, session } from "./t3.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Git in a folder of the lab; what it prints. */
export const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", timeout: 20000 }).trim();
export async function open(lab, which) {
  const w = await world(lab, which), port = readFileSync(`${labs}/${lab}/${which}.port`, "utf8").trim(), file = `${labs}/${lab}/agent.${port}.json`, out = [], opened = [], repos = [];
  /** A client of /mcp with these headers; each call's answer is noted under its name. */
  const client = (url, headers, name) => {
    let sid, n = 0;
    const post = async (method, params, note = true) => {
      const res = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(sid ? { "mcp-session-id": sid } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }), signal: AbortSignal.timeout(70000) });
      sid ??= res.headers.get("mcp-session-id") ?? undefined; const text = await res.text();
      const m = text.startsWith("{") ? JSON.parse(text) : JSON.parse(text.split("\n").filter((l) => l.startsWith("data:")).at(-1)?.slice(5) ?? `{"status":${res.status}}`);
      return m.result ?? m;
    };
    const a = {
      rpc: post, init: () => post("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "harness", version: "1" } }),
      /** One call: noted, and its structured answer returned. */
      async tool(tool, args = {}, quiet) {
        const r = await post("tools/call", { name: tool, arguments: args }), v = r.structuredContent ?? (() => { try { return JSON.parse(r.content?.[0]?.text); } catch { return r; } })();
        const same = r.structuredContent && r.content?.length === 1 && r.content[0].text === JSON.stringify(r.structuredContent);
        if (!quiet) out.push(`${name} ${tool} ${JSON.stringify(args)}\n  ${r.isError ? "ERROR " : ""}${same ? "=" : "?"} ${JSON.stringify(same ? v : r)}`);
        return v;
      },
    };
    return a;
  };
  return {
    ...w, w, out, client, port, repos, lab, which,
    /** A thread whose Claude is in a turn that lasts, and that agent's tools. */
    async agent(name = "A", o = {}, text = "hold") {
      const before = existsSync(file) ? statSync(file).mtimeMs : 0, t = await w.thread({ title: `Agent ${name}`, ...o });
      opened.push(t); w.log.length = 0; await w.send(t, text); await w.until("the agent", () => existsSync(file) && statSync(file).mtimeMs > before); if (text === "hold") await w.running(t);
      const t3 = JSON.parse(readFileSync(file, "utf8")), a = client(t3.url, t3.headers, name); await a.init(); return { ...a, thread: t, run: w.runs(t).at(-1)?.id, headers: t3.headers, url: t3.url };
    },
    /** A client outside T3 that signed in with OAuth, or with `peer` another environment's link; `headers` go with every call. */
    async outside(name, access, headers = {}, peer = false) {
      const { base, cookie } = await session(lab, which), post = async (path, body, form) => { const r = await fetch(base + path, { method: "POST", headers: { cookie, "content-type": form ? "application/x-www-form-urlencoded" : "application/json" }, body: form ? new URLSearchParams(body).toString() : JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(`${path} ${r.status} ${t}`); return JSON.parse(t); };
      const back = "http://127.0.0.1:5555/cb", verifier = "v".repeat(50), { client_id } = await post("/oauth/mcp/register", { client_name: name, redirect_uris: [back], ...(peer ? { software_id: "t3code-peer-link" } : {}) });
      const { credential } = await post("/api/auth/pairing-token", access === "read-only" ? { scopes: ["orchestration:read"] } : {}), authorization = { response_type: "code", client_id, redirect_uri: back, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "s", resource: `${base}/mcp`, scope: "orchestration:read" };
      const { redirectTo } = await post("/oauth/mcp/decision", { authorization, decision: { _tag: "pairing-code", access, code: credential } }), { access_token } = await post("/oauth/mcp/token", { grant_type: "authorization_code", client_id, redirect_uri: back, code_verifier: verifier, resource: `${base}/mcp`, code: new URL(redirectTo).searchParams.get("code") }, true);
      const h = { authorization: `Bearer ${access_token}`, ...headers }, c = client(`${base}/mcp`, h, name); await c.init(); return { ...c, headers: h, url: `${base}/mcp`, with: async (n, more) => { const d = client(`${base}/mcp`, { ...h, ...more }, n); await d.init(); return d; } };
    },
    note: (s) => out.push(s),
    /** The stateless protocol's events for a client: `ask` one answer, `stream` what arrives, `said` both noted. */
    events(c) {
      const M = "io.modelcontextprotocol/", post = (method, params, more = {}, signal = AbortSignal.timeout(20000), id = 7) => fetch(c.url, { method: "POST", signal, headers: { ...c.headers, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}), ...more }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: { [`${M}protocolVersion`]: "2026-07-28", [`${M}clientCapabilities`]: { extensions: { [`${M}events`]: {} } }, [`${M}clientInfo`]: { name: "bot", version: "1" } } } }) });
      const ask = async (...a) => { const r = await post(...a), t = await r.text(); return { status: r.status, ...JSON.parse(t.startsWith("{") ? t : t.split("\n").filter((l) => l.startsWith("data:")).at(-1).slice(5)) }; };
      return { post, ask, async said(method, params, more) { const r = await ask(method, params, more); out.push(`${method} ${JSON.stringify(params)}\n  = ${JSON.stringify(r)}`); return r.result ?? r; },
        /** Everything the stream sends, as it comes; `stop` ends it. */
        async stream(params, more) { const end = new AbortController(), got = [], r = await post("events/stream", params, more, end.signal), o = { got, status: r.status, type: r.headers.get("content-type"), done: false, stop: () => end.abort() }; (async () => { let b = ""; const d = new TextDecoder(); try { for await (const p of r.body) { b += d.decode(p, { stream: true }); for (let i; (i = b.indexOf("\n\n")) >= 0; b = b.slice(i + 2)) got.push(b.slice(0, i)); } } catch {} o.done = true; if (b) got.push(b); })(); return o; } };
    },
    /** The tools of the agent that `start` sets going, such as a delegated child. */
    async child(name, start) { const before = existsSync(file) ? statSync(file).mtimeMs : 0, r = await start(); await w.until("the child", () => existsSync(file) && statSync(file).mtimeMs > before); const t3 = JSON.parse(readFileSync(file, "utf8")), c = client(t3.url, t3.headers, name); await c.init(); return { ...c, started: r }; },
    /** A new repository with branches `main`, `other` and `used` (checked out elsewhere), and its project. */
    async repo(name, o = {}) {
      const root = `${labs}/${lab}/repos-${which}/${name}-${randomUUID().slice(0, 8)}`; mkdirSync(root, { recursive: true }); for (const c of [["init", "-q", "-b", "main"], ["-c", "user.name=Lab", "-c", "user.email=lab@lab.invalid", "commit", "-q", "--allow-empty", "-m", "first"], ["branch", "other"], ["worktree", "add", "-q", "-b", "used", `${root}-used`]]) git(root, ...c);
      const id = randomUUID(); await w.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: id, title: name, workspaceRoot: root, ...o }); repos.push(root.split("/").at(-1)); return { root, id };
    },
    async close() { for (const t of opened) await w.cmd("thread.stop", { threadId: t }); w.s.close(); },
  };
}
const id = () => randomUUID();
/** What the original calls `canonicalJsonDigest`, of a list of strings. */
const digest = (v) => { let h = 0xcbf29ce484222325n; const step = (b) => { h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn; }; for (let i = 0, t = JSON.stringify(v); i < t.length; i++) { step(t.charCodeAt(i) & 255); step(t.charCodeAt(i) >> 8); } return h.toString(16).padStart(16, "0"); };
export const scenarios = {
  async capabilities(x) { const a = await x.agent(); for (const i of [{}, { search: "sonnet" }, { search: "claude" }, { search: "codex zzz" }, { refresh: true }]) await a.tool("orchestrator_capabilities", i); },
  async delegate(x) {
    const a = await x.agent(), key = id();
    const r = await a.tool("delegate_task", { task: "hello there", title: "  Say hello\nsecond line", clientRequestId: key }); await x.idle(r.childThreadId);
    await a.tool("task_status", { taskId: r.taskId }); await a.tool("task_status", { taskId: r.taskId }); await a.tool("delegate_task", { task: "hello there", clientRequestId: key });
    const w = await a.tool("delegate_task", { task: "bash", mode: "wait", role: "review" }); await a.tool("task_status", { taskId: w.taskId });
    await a.tool("delegate_task", { task: "fail", mode: "wait" }); await a.tool("delegate_task", { task: "slow", mode: "wait", timeoutMs: 700 });
  },
  async delegate_refused(x) {
    const a = await x.agent(), p = await x.agent("P", { runtimeMode: "approval-required", interactionMode: "plan" });
    for (const i of [{}, { task: "" }, { task: "hello", nope: 1 }, { task: "hello", target: { providerInstanceId: "none" } }, { task: "hello", target: { driverKind: "none" } }, { task: "hello", target: { providerInstanceId: "codex", driverKind: "claudeAgent" } }, { task: "hello", target: { model: "nope" } }, { task: "hello", target: { options: [{ id: "zip", value: "x" }] } }, { task: "hello", target: { projectId: "other" } }, { task: "hello", target: { environmentId: "other" } }, { task: "hello", timeoutMs: 0, mode: "wait" }, { task: "hello", mode: "maybe" }]) await a.tool("delegate_task", i);
    await p.tool("delegate_task", { task: "hello", runtimeMode: "full-access" }); await p.tool("delegate_task", { task: "hello", interactionMode: "default" });
    await a.tool("task_status", { taskId: "nope" }); await a.tool("task_status", {}); await a.tool("task_cancel", { taskId: "nope" });
    const r = await a.tool("delegate_task", { task: "slow", title: "Mine" }); await p.tool("task_status", { taskId: r.taskId }); await a.tool("task_status", { taskId: "nope" }); await a.tool("task_cancel", { taskId: r.taskId });
  },
  /** Turns that began in broader modes than the caller has, in a thread its user has narrowed since. */
  async limits(x) {
    const p = await x.agent("P", { interactionMode: "plan" }), t = await x.agent("T", {}), q = await x.agent("Q", { interactionMode: "plan" }), n = t.thread;
    await p.tool("t3_thread_send", { threadId: n, message: "hello" }); await x.w.cmd("thread.interaction-mode.set", { threadId: n, interactionMode: "plan" }); await sleep(500);
    for (const mode of ["steer", "auto", "queue"]) await p.tool("t3_thread_send", { threadId: n, message: "hello", mode });
    const r = await p.tool("t3_queue", { threadId: n, action: "list" }); for (const m of r.items ?? []) await p.tool("t3_queue", { threadId: n, action: "promote_to_steer", queuedRunId: m.queuedRunId, targetRunId: t.run });
    await p.tool("t3_thread_send", { threadId: n, message: "hello", mode: "restart" }); await x.idle(n); await p.tool("t3_thread_update", { threadId: n, action: "rename", title: "New" }); await q.tool("t3_thread_send", { threadId: p.thread, message: "slow", mode: "steer" });
  },
  async cancel(x) {
    const a = await x.agent(), r = await a.tool("delegate_task", { task: "slow", title: "Long" }); await x.running(r.childThreadId); await a.tool("task_status", { taskId: r.taskId });
    await x.w.send(r.childThreadId, "hello", { dispatchMode: { type: "queue_after_active" } });
    await a.tool("task_cancel", { taskId: r.taskId, reason: "changed my mind" }); await sleep(1500); await a.tool("task_status", { taskId: r.taskId }); await a.tool("task_cancel", { taskId: r.taskId });
    const d = await a.tool("delegate_task", { task: "hello" }); await x.idle(d.childThreadId); await a.tool("task_cancel", { taskId: d.taskId }); await a.tool("task_status", { taskId: d.taskId });
  },
  async list(x) {
    const a = await x.agent(), k = id();
    const b = await a.tool("create_threads", { threads: [{ prompt: "hello there\nmore", title: "  First \n two" }, { prompt: "bash ".padEnd(120, "word ") }, {}, { target: { model: "claude-sonnet-4-6" }, runtimeMode: "approval-required", interactionMode: "plan" }], clientRequestId: k });
    for (const t of b.threads ?? []) await x.idle(t.threadId); await a.tool("create_threads", { threads: [{ prompt: "hello there\nmore", title: "  First \n two" }, { prompt: "bash" }, {}], clientRequestId: k }); await sleep(300);
    for (const t of [a.thread, ...b.threads.map((t) => t.threadId)]) { await x.w.cmd("thread.metadata.update", { threadId: t, title: t === a.thread ? "Agent again" : `First ${b.threads.findIndex((o) => o.threadId === t)}` }); await sleep(5); }
    const mine = { titleContains: "first" }; const all = await a.tool("t3_thread_list", { limit: 3 }); await a.tool("t3_thread_list", { limit: 2, cursor: 2, includeSubagents: false }); x.note(String(all.total > 3));
    for (const i of [{ statuses: ["running"], limit: 1 }, { statuses: [], limit: 1 }, { settled: true, limit: 2 }, { settled: false, limit: 1 }, { snoozed: true }, { snoozed: false, limit: 1 }, { archived: true, limit: 1 }, { allProjects: true, limit: 1 }, { projectId: "nope" }, { clientRequestId: "zz" }, { limit: 0 }, { cursor: -1 }, { cursor: 100000 }, { ...mine, limit: 1 }]) await a.tool("t3_thread_list", i);
    for (const i of [{ threads: [] }, { threads: [{ target: { model: "zip" } }] }, { threads: [{ prompt: "" }] }]) await a.tool("create_threads", i);
    const p = await x.agent("P", { runtimeMode: "approval-required", interactionMode: "plan" }); await p.tool("create_threads", { threads: [{ runtimeMode: "full-access" }] }); await p.tool("create_threads", { threads: [{ interactionMode: "default" }] });
  },
  async read(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Reads" }); for (const m of ["hello", "bash", "todo", "plan", "edit", "fail"]) { await x.w.send(t, m); await x.idle(t); }
    const all = await a.tool("t3_thread_read", { threadId: t, view: "activity", limit: 50, runLimit: 10 }); await a.tool("t3_thread_read", { threadId: t });
    for (const i of [{ limit: 2 }, { limit: 2, beforePosition: 5 }, { limit: 2, afterPosition: 3 }, { afterPosition: 100 }, { beforePosition: 0 }, { beforePosition: 100, limit: 1 }, { view: "activity", limit: 3, maxCharsPerItem: 5 }, { runLimit: 0, limit: 1 }, { limit: 0 }, { itemId: "nope" }]) await a.tool("t3_thread_read", { threadId: t, ...i });
    for (const i of all.items.slice(0, 8)) await a.tool("t3_thread_read", { threadId: t, itemId: i.itemId, textOffset: 3, maxCharsPerItem: 4 });
    await a.tool("t3_thread_read", { threadId: a.thread }); await a.tool("t3_thread_read", { threadId: "nope" }); await a.tool("t3_thread_read", { threadId: `https://app.t3.codes/threads/x/${t}` }); await a.tool("t3_thread_read", { threadId: `t3-thread://v1/${t}` }); await a.tool("t3_thread_read", {});
    const d = await a.tool("delegate_task", { task: "hello" }); await x.idle(d.childThreadId); await a.tool("t3_thread_read", { threadId: d.childThreadId.replaceAll("%3A", ":").replaceAll("%253A", "%3A") }); await a.tool("t3_thread_read", { threadId: d.childThreadId }); await sleep(300); await a.tool("task_status", { taskId: d.taskId });
  },
  /** A steer its agent never confirmed reading: Stop tells the thread that sent it. */
  async dropped(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Drops", modelSelection: { instanceId: "codex", model: "gpt-5.4" } }); await x.w.send(t, "brief one"); await x.running(t);
    await a.tool("t3_thread_send", { threadId: t, message: "change course", mode: "steer" }); await a.tool("t3_thread_interrupt", { threadId: t }); await sleep(4500);
    for (const [n, id] of [["sender", a.thread], ["target", t]]) x.note(`${n} ${JSON.stringify(x.w.rows("select json_extract(payload_json,'$.role') r, json_extract(payload_json,'$.text') t, json_extract(payload_json,'$.notification') n from orchestration_v2_projection_messages where thread_id = ? order by rowid", id))} ${JSON.stringify(x.w.rows("select status s, json_extract(payload_json,'$.type') k, json_extract(payload_json,'$.message') m from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal", id))}`);
  },
  /** Runs stopped while their agent still starts: the queue goes on, and the thread that gave the work hears of it. */
  async early(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Early" }), states = (id) => x.w.runs(id).map((r) => r.status).join();
    await x.w.send(t, "hold"); await x.running(t); await a.tool("t3_thread_send", { threadId: t, message: "later", mode: "queue" }); await a.tool("t3_thread_send", { threadId: t, message: "hold", mode: "restart" });
    await sleep(60); await a.tool("t3_thread_interrupt", { threadId: t }); await sleep(3000); x.note(`runs ${states(t)}`);
    for (const type of ["thread.stop", "run.interrupt"]) { const d = await a.tool("delegate_task", { task: "hold" }); await x.w.cmd(type, { threadId: d.childThreadId, ...(type === "run.interrupt" ? { runId: `run:${d.childThreadId}:ordinal:1` } : {}) }); await sleep(1500); await a.tool("task_status", { taskId: d.taskId }); }
  },
  async send(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Gets (messages)" }), k = id();
    await a.tool("t3_thread_send", { threadId: t, message: "hello", clientRequestId: k }); await x.idle(t); await a.tool("t3_thread_send", { threadId: t, message: "hello", clientRequestId: k });
    await a.tool("t3_thread_send", { threadId: t, message: "steer", mode: "steer" }); await a.tool("t3_thread_send", { threadId: t, message: "again", mode: "restart" });
    await a.tool("t3_thread_send", { threadId: t, message: "hold" }); await x.running(t); await a.tool("t3_thread_send", { threadId: t, message: "and this" }); await a.tool("t3_thread_send", { threadId: t, message: "later", mode: "queue" }); await a.tool("t3_thread_send", { threadId: t, message: "fresh", freshContext: true, mode: "steer" });
    await a.tool("t3_thread_wait", { threadId: t, timeoutMs: 200 }); await a.tool("t3_thread_read", { threadId: t, limit: 5 });
    await a.tool("t3_thread_send", { threadId: t, message: "hello", mode: "restart" }); await sleep(800); await a.tool("t3_thread_interrupt", { threadId: t, reason: "enough" }); await sleep(800); await a.tool("t3_thread_interrupt", { threadId: t, stop: true, reason: "enough" });
    for (const i of [{ threadId: "nope", message: "x" }, { threadId: t }, { threadId: t, message: "" }, { threadId: t, message: "/compact", outputSchema: { type: "object" } }, { threadId: t, message: "x", outputSchema: { type: "string", pattern: "a" } }, { threadId: a.thread, message: "to myself" }]) await a.tool("t3_thread_send", i);
    await x.w.cmd("thread.archive", { threadId: t }); await a.tool("t3_thread_send", { threadId: t, message: "x" });
  },
  /** A thread's worktree is gone and cannot come back: the sender hears it instead of "sent". */
  async lost(x) {
    const p = await x.w.repo([]), root = x.rows("select workspace_root r from projection_projects where project_id = ?", p)[0].r, t = await x.w.launch(p); await x.idle(t); const at = x.w.row(t).worktreePath, a = await x.agent(), said = () => x.note(`runs ${x.w.runs(t).map((r) => r.status)} there ${existsSync(at)}`);
    rmSync(at, { recursive: true }); await a.tool("t3_thread_send", { threadId: t, message: "back" }); await x.idle(t); said();
    rmSync(at, { recursive: true }); renameSync(`${root}/.git`, `${root}/.gone`); for (const mode of ["auto", "queue", "steer"]) await a.tool("t3_thread_send", { threadId: t, message: "x", mode }); await a.tool("t3_thread_send", { threadId: t, message: "/compact" }); await sleep(1500); said();
  },
  async wait(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Waited" }); await a.tool("t3_thread_wait", { threadId: t });
    const s = await a.tool("t3_thread_send", { threadId: t, message: "slow" }), w = a.tool("t3_thread_wait", { threadId: t, runId: s.runId, timeoutMs: 20000 }, true); await x.running(t); const s2 = await a.tool("t3_thread_send", { threadId: t, message: "hello", mode: "queue" }); await a.tool("t3_thread_interrupt", { threadId: t, runId: s2.runId }); await a.tool("t3_thread_wait", { threadId: t, runId: s2.runId }); x.note(JSON.stringify(await w)); await x.idle(t);
    await a.tool("t3_thread_wait", { threadId: t, runId: s.runId, untilDelegatedWorkSettled: true }); await a.tool("t3_thread_wait", { threadId: t, untilDelegatedWorkSettled: true });
    for (const i of [{ threadId: "nope" }, { threadId: t, runId: "nope" }, { threadId: t, timeoutMs: 0 }, { threadId: t, timeoutMs: 99999 }, { threadId: t, timeoutMs: 1.5 }]) await a.tool("t3_thread_wait", i);
    await a.tool("t3_thread_interrupt", { threadId: t, runId: s.runId }); await a.tool("t3_thread_interrupt", { threadId: t, runId: "nope" }); await a.tool("t3_thread_interrupt", { threadId: t }); await a.tool("t3_thread_interrupt", { threadId: "nope" }); await a.tool("t3_thread_interrupt", { threadId: t, stop: true });
    const d = await a.tool("delegate_task", { task: "slow" }); await a.tool("t3_thread_wait", { threadId: d.childThreadId, timeoutMs: 300 });
    const h = await a.tool("t3_thread_send", { threadId: t, message: "hold" }); await x.running(t); await a.tool("t3_thread_interrupt", { threadId: t, runId: s.runId }); await a.tool("t3_thread_interrupt", { threadId: t, stop: true, clientRequestId: "stop-1" }); await a.tool("t3_thread_interrupt", { threadId: t, stop: true, clientRequestId: "stop-1" }); await a.tool("t3_thread_wait", { threadId: t, runId: h.runId, timeoutMs: 5000 });
  },
  async edit(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Edited one" }), k = id(); await x.w.send(t, "hello"); await x.idle(t);
    for (const i of [{ threadId: t, action: "rename", title: "  New name\nmore", clientRequestId: k }, { threadId: t, action: "rename", title: "Other", clientRequestId: k }, { action: "rename", title: "Myself" }, { threadId: t, action: "rename" }, { threadId: "nope", action: "rename", title: "x" }, { threadId: t, action: "zip" }]) await a.tool("t3_thread_update", i);
    for (const action of ["pin", "pin", "mark_unread", "snooze", "unsnooze", "unpin", "archive", "archive", "unarchive", "settle", "unsettle", "zip"]) { await a.tool("t3_thread_organize", { threadId: t, action }); const r = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", t)[0].p); x.note(JSON.stringify([r.pinOrderKey ? "key" : null, !!r.pinnedAt, r.snoozedUntil, r.settledOverride, !!r.archivedAt, !!r.lastVisitedAt])); }
    await a.tool("t3_thread_organize", { threadId: t, action: "snooze", snoozedUntil: "2099-01-01T00:00:00.000Z" }); await a.tool("t3_thread_organize", { threadId: t, action: "snooze", snoozedUntil: "soon" }); await a.tool("t3_thread_organize", { threadId: "nope", action: "pin" });
    await a.tool("t3_thread_configure", { threadId: t }); await a.tool("t3_thread_configure"); await a.tool("t3_thread_configure", { threadId: "nope" });
    for (const m of [{ instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, { instanceId: "codex", model: "gpt-5.4" }, { instanceId: "none", model: "x" }, { instanceId: "claudeAgent", model: "claude-sonnet-4-6", options: [{ id: "effort", value: "low" }] }]) { await a.tool("t3_thread_configure", { threadId: t, modelSelection: m }); await a.tool("t3_thread_configure", { threadId: t }); }
    await a.tool("t3_thread_transfer", { threadId: t, action: "status" }); const f = await a.tool("t3_thread_transfer", { threadId: t, action: "fork", title: "Forked\nx" }); await a.tool("t3_thread_transfer", { threadId: f.targetThreadId, action: "status" }); await a.tool("t3_thread_transfer", { threadId: t, action: "fork" });
    await a.tool("t3_thread_transfer", { threadId: f.targetThreadId, action: "merge_back" }); await a.tool("t3_thread_transfer", { threadId: f.targetThreadId, action: "merge_back", targetThreadId: "nope" }); await a.tool("t3_thread_transfer", { threadId: f.targetThreadId, action: "merge_back", targetThreadId: t }); await a.tool("t3_thread_transfer", { threadId: t, action: "status" }); await a.tool("t3_thread_transfer", { threadId: t, action: "fork", sourcePoint: { type: "run", runId: "nope" } });
    await a.tool("t3_thread_organize", { action: "settle" }); await a.tool("t3_thread_group", { action: "group", group: { id: "g", name: "G" } });
    const p = await x.agent("P", { runtimeMode: "approval-required", interactionMode: "plan" }); for (const [n, i] of [["t3_thread_organize", { action: "pin" }], ["t3_thread_update", { action: "rename", title: "x" }], ["t3_thread_transfer", { action: "fork" }], ["t3_thread_configure", { modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" } }], ["t3_queue", { action: "cancel", queuedRunId: "x" }]]) await p.tool(n, { threadId: t, ...i });
  },
  async settle_own(x) {
    const a = await x.agent("S", {}, "slow"); await a.tool("t3_thread_organize", { action: "settle" }); await x.idle(a.thread); await sleep(1500); const r = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", a.thread)[0].p); x.note(JSON.stringify([r.settledOverride, !!r.settledAt]));
  },
  /** Stops a workflow of Claude's own that still runs in another thread. */
  async workflow_stop(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Audits" }), subs = () => x.rows("select payload_json p from orchestration_v2_projection_subagents where thread_id = ?", t).map((r) => JSON.parse(r.p)), told = () => x.note(JSON.stringify(subs().map((s) => [s.title, s.status, s.result, s.workflow?.status, s.workflow?.agents?.map((g) => [g.label, g.status, g.state])])));
    await x.w.send(t, "workflow"); await x.until("the workflow", () => subs().some((s) => s.workflow && s.status === "running")); const one = subs().find((s) => s.workflow); await sleep(500); told();
    await a.tool("t3_workflow_stop", { threadId: t }); await a.tool("t3_workflow_stop", { threadId: t, subagentId: "nope" }); await a.tool("t3_workflow_stop", { threadId: "nope", subagentId: one.id }); await a.tool("t3_workflow_stop", { threadId: a.thread, subagentId: one.id });
    await a.tool("t3_workflow_stop", { threadId: t, subagentId: one.id }); await x.until("its end", () => subs().every((s) => s.status !== "running")); await x.idle(t); told(); await a.tool("t3_workflow_stop", { threadId: t, subagentId: one.id });
  },
  async stop_hard(x) {
    const a = await x.agent(), said = () => x.note(JSON.stringify(x.rows("select payload_json p from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal", a.thread).map((r) => JSON.parse(r.p)).map((i) => [i.type, i.text ?? i.message, i.status])));
    await a.tool("send_to_user", { message: "**Hi** there\n\n```sh\nls\n```" }); await a.tool("send_to_user", { message: "" }); await a.tool("send_to_user", { message: "é".repeat(4001) }); await a.tool("send_to_user"); said();
    const t = await x.w.thread({ title: "Deaf" }); await x.w.send(t, "hold"); await x.running(t); const runId = x.w.runs(t).at(-1).id, c = await x.outside("C", "full-access");
    for (const i of [{ threadId: t }, { threadId: t, runId: "nope" }, { threadId: "nope", runId }, { threadId: a.thread, runId: a.run }, { threadId: t, runId }]) await c.tool("t3_thread_force_stop", i);
    await x.idle(t); x.note(JSON.stringify(x.w.runs(t).map((r) => r.status))); await c.tool("t3_thread_force_stop", { threadId: t, runId });
  },
  async queue(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Queued" }); await x.w.send(t, "hold"); await x.running(t); const ids = []; for (const m of ["one", "two ".repeat(400), "three"]) ids.push((await a.tool("t3_thread_send", { threadId: t, message: m, mode: "queue" })).runId); const run = x.w.runs(t)[0].id;
    for (const i of [{ action: "list" }, { action: "list", limit: 1 }, { action: "list", cursor: 1, limit: 1 }, { action: "list", cursor: 9 }, { action: "list", limit: 0 }, { action: "read" }, { action: "read", queuedRunId: ids[1] }, { action: "read", queuedRunId: "nope" }, { action: "edit", queuedRunId: ids[0], text: "uno" }, { action: "edit", queuedRunId: ids[0] }, { action: "edit", text: "x" }, { action: "edit", queuedRunId: ids[0], text: "/logout" }, { action: "edit", queuedRunId: "nope", text: "x" }, { action: "reorder", queuedRunId: ids[2], beforeRunId: ids[0] }, { action: "list" }, { action: "reorder", queuedRunId: ids[2], beforeRunId: null }, { action: "reorder", queuedRunId: ids[2] }, { action: "list" }, { action: "cancel", queuedRunId: ids[1] }, { action: "cancel", queuedRunId: ids[1] }, { action: "promote_to_steer", queuedRunId: ids[0] }, { action: "promote_to_steer", queuedRunId: ids[0], targetRunId: run }, { action: "promote_to_steer", queuedRunId: ids[0], targetRunId: "nope" }, { action: "list" }]) await a.tool("t3_queue", { threadId: t, ...i });
    await a.tool("t3_queue", { action: "list" }); await a.tool("t3_queue", { threadId: "nope", action: "list" });
  },
  async asks(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Asks" }); await a.tool("t3_pending_request", { threadId: t, action: "list" }); await x.w.send(t, "ask"); await x.until("a question", () => x.rows("select 1 from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t).length > 0);
    const l = await a.tool("t3_pending_request", { threadId: t, action: "list" }), requestId = l.requestIds?.[0]; const q = await a.tool("t3_pending_request", { threadId: t, action: "read", requestId }); await a.tool("t3_thread_wait", { threadId: t, timeoutMs: 100 }); await a.tool("t3_thread_send", { threadId: t, message: "x", mode: "steer" });
    for (const i of [{ action: "read" }, { action: "read", requestId: "nope" }, { action: "respond", requestId }, { action: "respond", answers: {} }, { action: "respond", requestId, answers: Object.fromEntries((q.questions ?? []).map((o) => [JSON.stringify(o.id), o.options?.[0]?.label ?? "x"])) }]) await a.tool("t3_pending_request", { threadId: t, ...i });
    await x.idle(t); await a.tool("t3_pending_request", { threadId: t, action: "read", requestId }); await a.tool("t3_pending_request", { threadId: t, action: "respond", requestId, answers: { x: "y" } });
  },
  async output(x) {
    const a = await x.agent(), schema = { type: "object", properties: { n: { type: "integer", minimum: 2 }, s: { type: "string", enum: ["a", "b"] }, l: { type: "array", items: { type: "number" } } }, required: ["n"], additionalProperties: false };
    await a.tool("t3_submit_output", { json: "{}" }); const t = await x.w.thread({ title: "Owes" }), s = await a.tool("t3_thread_send", { threadId: t, message: "hello", outputSchema: schema }); await x.idle(t); await a.tool("t3_thread_wait", { threadId: t, runId: s.runId, untilOutput: true, timeoutMs: 200 }); await a.tool("t3_thread_read", { threadId: t, limit: 2 });
    const b = await x.agent("B", {}, "hello"); await x.idle(b.thread); const r = await a.tool("t3_thread_send", { threadId: b.thread, message: "hold", outputSchema: schema }); await x.running(b.thread);
    for (const json of ["{", "{}", '{"n":1}', '{"n":"x","s":"c","l":[1,"y"],"z":1}', "[]", "null", '{"n":2.5}', '{"n":3,"s":"a","l":[1,2.5]}', '{"n":4}']) await b.tool("t3_submit_output", { json }); await a.tool("t3_thread_wait", { threadId: b.thread, runId: r.runId, untilOutput: true, timeoutMs: 200 });
    for (const taskIds of [["nope"], []]) await a.tool("t3_background_wait", { taskIds }); await a.tool("t3_background_wait", { taskIds: ["nope"], waiting: false });
  },
  async find(x) {
    const a = await x.agent(), n = "quokka" + (process.env.T3_WORD ?? "zed"), made = []; for (const [title, m] of [[`${n} habitat`, "hello"], ["Fixing things", `tell me about the ${n} now`], [`About ${n}s and more`, `${n}`]]) { const t = await x.w.thread({ title }); made.push(t); await x.w.send(t, m); await x.idle(t); }
    for (const i of [{ query: n }, { query: n, limit: 1 }, { query: "habitat" }, { query: "q" }, { query: `${n} zzzz` }, { query: n, projectId: "nope" }, { query: n, limit: 0 }]) await a.tool("t3_thread_search", i); for (const t of made) await x.w.cmd("thread.delete", { threadId: t }); await a.tool("t3_thread_search", { query: n });
  },
  async worktree(x) {
    const a = await x.agent(), r = await a.tool("delegate_task", { task: "hello", isolation: "worktree" }); await x.idle(r.childThreadId); await a.tool("task_status", { taskId: r.taskId });
    const t = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", r.childThreadId)[0].p); x.note(`branch ${t.branch?.replace(/[0-9a-f]{8}/, "HEX")} ${/worktrees/.test(t.worktreePath)}`);
  },
};
Object.assign(scenarios, {
  // A handoff does not wait for the setup script, which runs in a terminal of its own.
  async handsetup(x) {
    const projectId = await x.w.repo([{ id: "up", name: "Up", command: "sleep 1; echo made > made.txt", icon: "configure", runOnWorktreeCreate: true }]), a = await x.agent("A", { projectId });
    await a.tool("t3_worktree_handoff", { branch: "new/one", continuationPrompt: "hello" }); await sleep(4000); await x.idle(a.thread);
    const at = x.w.row(a.thread).worktreePath; x.note(`made ${existsSync(at + "/made.txt")}`);
  },
  async handoff(x) {
    const { root, id: projectId } = await x.repo("moves"), a = await x.agent("A", { projectId }), g = (...c) => git(root, ...c);
    await a.tool("t3_worktree_status"); await a.tool("t3_worktree_list", { includeMatchingRemoteRefs: true }); for (const i of [{ limit: 1 }, { limit: 1, cursor: 1 }, { query: "oth" }, { refKind: "tag" }, { refKind: "remote" }, { refKind: "zip" }, { threadId: "nope" }, { limit: 0 }]) await a.tool("t3_worktree_list", i);
    for (const i of [{}, { branch: "" }, { branch: "other" }, { branch: "used" }, { branch: "new/one", baseRef: "nope" }, { branch: "bad..name" }, { branch: "x", zip: 1 }]) await a.tool("t3_worktree_handoff", i);
    await sleep(1000); await a.tool("t3_worktree_handoff", { branch: "new/one", continuationPrompt: "hello" }); await sleep(1500); await x.idle(a.thread); const b = await x.agent("A2", { projectId }); await sleep(1000); await a.tool("t3_worktree_status"); await a.tool("t3_worktree_handoff", { branch: "new/two" });
    await b.tool("t3_worktree_handoff", { branch: "new/two", baseRef: "other", runSetupScript: false }); await sleep(2000); const c = await x.agent("P", { projectId, runtimeMode: "approval-required" }, "hello"); await x.idle(c.thread); await c.tool("t3_worktree_handoff", { branch: "new/three", startFromOrigin: true }); await c.tool("t3_worktree_status"); await c.tool("t3_worktree_list", { query: "new/" });
    const f = await x.agent("F", { projectId, interactionMode: "plan" }); await f.tool("t3_worktree_handoff", { branch: "new/four" });
    x.note(g("worktree", "list").split("\n").length + " " + g("branch", "--list", "new/*")); for (const t of [a, b, c]) x.note(JSON.stringify(x.w.runs(t.thread).map((r) => [r.status, r.ordinal]))); for (const m of x.rows("select payload_json p from orchestration_v2_projection_messages where thread_id in (?,?) order by created_at, message_id", a.thread, b.thread)) { const v = JSON.parse(m.p); x.note(JSON.stringify([v.role, v.text.slice(0, 200), v.notification])); }
  },
});
// Projects that hold several repositories: their worktree is a folder with a worktree of each.
scenarios.folders = async (x) => {
  const born = (root) => { mkdirSync(root, { recursive: true }); for (const c of [["init", "-q", "-b", "main"], ["-c", "user.name=Lab", "-c", "user.email=lab@lab.invalid", "commit", "-q", "--allow-empty", "-m", "first"]]) git(root, ...c); };
  for (const [name, plain] of [["mixed", false], ["plain", true]]) {
    const { root, id: projectId } = await x.repo(name);
    if (plain) rmSync(join(root, ".git"), { recursive: true, force: true });
    for (const n of ["api", "tools/web"]) born(join(root, n)); mkdirSync(join(root, "empty")); git(join(root, "empty"), "init", "-q"); writeFileSync(join(root, "notes.txt"), "hi\n");
    await sleep(500); const a = await x.agent("A", { projectId });
    await a.tool("t3_worktree_handoff", { branch: "all/one", continuationPrompt: "hello" }); await sleep(2500); await x.idle(a.thread); await a.tool("t3_worktree_status");
    const b = await x.agent("B", { projectId }); for (const i of [{ branch: "all/one" }, { branch: "all/two", baseRef: "main", startFromOrigin: true, runSetupScript: false }]) await b.tool("t3_worktree_handoff", i);
    for (const n of ["api", "tools/web"]) x.note(`${n} ${git(join(root, n), "branch", "--list", "all*")} ${git(join(root, n), "worktree", "list").split("\n").length}`);
  }
};

Object.assign(scenarios, {
  async projects(x) {
    const a = await x.agent(), root = (await x.repo("seen")).root, m = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, script = { id: "one", name: "One", command: "true", icon: "play", runOnWorktreeCreate: false };
    const all = await a.tool("t3_project_list", { limit: 100 }, true), at = all.projects.length - 1; for (const c of [at, at + 1]) { const r = await a.tool("t3_project_list", { cursor: c }, true); x.note(JSON.stringify({ ...r, projects: r.projects.map((p) => Object.keys(p)) })); } const l = await a.tool("t3_project_list", { cursor: at - 1, limit: 1 }, true); x.note(`${l.projects.length} ${l.nextCursor === at}`); await a.tool("t3_project_list", { limit: 0 });
    const p = await a.tool("t3_project_create", { title: "Made", workspaceRoot: `${root}/sub/one`, createWorkspaceRootIfMissing: true, scripts: [script] }), id = p.id; await a.tool("t3_project_read", { projectId: id });
    for (const i of [{ title: "Again", workspaceRoot: `${root}/sub/one` }, { title: "Nowhere", workspaceRoot: `${root}/none` }, { title: "Model", workspaceRoot: root, defaultModelSelection: m }, { title: "T", scripts: [script] }, { title: "" }, {}]) await a.tool("t3_project_create", i);
    for (const i of [{ title: "Renamed" }, { defaultModelSelection: m, autoPull: true }, { scripts: [] }, { projectIcon: { kind: "emoji", emoji: "x" } }, { projectIcon: { kind: "monogram", text: "abc", color: "red" } }, { workspaceRoot: root }, { workspaceRoot: `${root}/nope` }, { pinned: true, archived: true }, { defaultThreadEnvMode: "worktree" }, { defaultModelSelection: null }]) await a.tool("t3_project_update", { projectId: id, ...i });
    await a.tool("t3_project_update", { projectId: "nope", title: "x" }); await a.tool("t3_project_read", { projectId: "nope" }); const t = await x.w.thread({ projectId: id }); await a.tool("t3_project_delete", { projectId: id }); await a.tool("t3_project_delete", { projectId: id, force: true }); await a.tool("t3_project_read", { projectId: id }); await a.tool("t3_project_delete", { projectId: "nope" });
    const n = await a.tool("t3_project_create", { title: "From a title" }); await a.tool("t3_project_delete", { projectId: n.id });
    const P = await x.agent("P", { runtimeMode: "approval-required" }); for (const [t, i] of [["t3_project_create", { title: "x" }], ["t3_project_update", { projectId: id, title: "x" }], ["t3_project_delete", { projectId: id }]]) await P.tool(t, i);
  },
  async launch(x) {
    const a = await x.agent(), { root, id: projectId } = await x.repo("starts"), k = id(), m = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, shape = (t) => { const p = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", t)[0].p); x.note(JSON.stringify([p.title, p.titleRenamed, p.branch?.replace(/[0-9a-f]{8}/, "HEX"), p.worktreePath?.replace(/.*(worktrees|scratch(?=\/[\d-]+\/))/, "").replace(/(made-by)-\w+/, "$1").replace(/[0-9a-f-]{8,}/g, "HEX"), p.runtimeMode, p.interactionMode, p.createdBy, p.creationSource])); };
    const go = async (i, wait = true) => { const r = await a.tool("t3_thread_launch", { title: "Launched", ...i }); if (r.threadId) { if (wait && r.runId) await x.idle(r.threadId); shape(r.threadId); } return r; };
    await go({ title: "  First\nline", message: "hello", projectId, clientRequestId: k }); await go({ message: "hello", projectId, clientRequestId: k }); await go({ message: "hello", clientRequestId: k }); await go({}); await go({ message: "hello", generateTitle: true, title: "Seed", modelSelection: m });
    await go({ message: "hello", projectId, workspaceStrategy: { type: "worktree", baseRef: "main", branch: "made/by" } }); await go({ message: "hello", projectId, workspaceStrategy: { type: "worktree" } }); await go({ message: "hello", projectId, workspaceStrategy: { type: "existing_worktree", worktreePath: `${root}-used` } }); await go({ message: "hello", scratch: true, runtimeMode: "approval-required", interactionMode: "plan" });
    for (const i of [{ generateTitle: true }, { outputSchema: { type: "object" } }, { message: "/compact", outputSchema: { type: "object" } }, { scratch: true, projectId }, { projectId: "nope" }, { title: "" }, { projectId, workspaceStrategy: { type: "worktree", baseRef: "nope" } }, { projectId, workspaceStrategy: { type: "worktree", baseRef: "nope", startFromOrigin: true } }, { projectId, workspaceStrategy: { type: "worktree", baseRef: "main", branch: "other" } }, { projectId, workspaceStrategy: { type: "worktree", baseRef: "main", branch: "other/x" } }, { projectId, workspaceStrategy: { type: "worktree", baseRef: "main", branch: "made" } }, { projectId, workspaceStrategy: { type: "existing_worktree", worktreePath: "/tmp" } }, { modelSelection: { instanceId: "claudeAgent", model: "zip" } }, { modelSelection: { instanceId: "none", model: "zip" }, message: "x" }, { modelSelection: { ...m, options: [{ id: "zip", value: "x" }] } }, { modelSelection: { ...m, options: [{ id: "effort", value: "low" }] } }, { reviewPullRequest: "https://git.example.invalid/x" }, { attachments: [{ type: "file", id: "pending-11111111-1111-4111-8111-111111111111-txt", name: "a.txt", mimeType: "text/plain", sizeBytes: 3 }] }]) await a.tool("t3_thread_launch", { title: "Bad", ...i });
    const n = await go({ message: "hello", notifyOnCompletion: true, projectId }); await x.until("a notice", () => x.rows("select 1 from orchestration_v2_projection_messages where thread_id = ? and payload_json like '%launchedThreadId%'", a.thread).length); const v = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_messages where thread_id = ? and payload_json like '%launchedThreadId%'", a.thread)[0].p); x.note(JSON.stringify([v.text, v.notification, v.createdBy, v.creationSource]));
    const P = await x.agent("P", { runtimeMode: "approval-required", interactionMode: "plan" }); await P.tool("t3_thread_launch", { title: "x", runtimeMode: "full-access" }); await P.tool("t3_thread_launch", { title: "x", interactionMode: "default" }); const r = await P.tool("t3_thread_launch", { title: "x" }); shape(r.threadId);
  },
  async attach(x) {
    const a = await x.agent(), t = await x.w.thread({ title: "Takes files" }), up = async (u, body) => { const r = await a.tool("t3_attachment_prepare_upload", { upload: u }); if (r.uploadUrl) x.note(String((await fetch(r.uploadUrl, { method: "POST", body })).status)); return { ...u, id: r.attachmentId }; }, f = (n) => ({ type: "file", name: n, mimeType: "text/plain", sizeBytes: 5 });
    const one = await up(f("one.txt"), "12345"), two = await up(f("two.txt"), "12345"), lost = await a.tool("t3_attachment_prepare_upload", { upload: f("lost.txt") }), k = id();
    for (const u of [{}, { type: "image", name: "x", mimeType: "image/tiff", sizeBytes: 4 }, { type: "file", name: "x", mimeType: "a/b", sizeBytes: 0 }, { name: "p.png", mimeType: "image/png", sizeBytes: 4 }]) await a.tool("t3_attachment_prepare_upload", { upload: u });
    await a.tool("t3_thread_send_attachments", { threadId: t, message: "hello", attachments: [one], clientRequestId: k }); await x.idle(t); await a.tool("t3_thread_send_attachments", { threadId: t, message: "hello", attachments: [one], clientRequestId: k }); await a.tool("t3_thread_send_attachments", { threadId: t, message: "other", attachments: [one], clientRequestId: k });
    const m = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_messages where thread_id = ? and json_extract(payload_json,'$.role') = 'user'", t)[0].p); x.note(JSON.stringify(m.attachments)); await a.tool("t3_thread_send_attachments", { threadId: t, attachments: [m.attachments[0]] }); await x.idle(t);
    for (const i of [{ attachments: [] }, { attachments: [{ ...one, id: "agent-11111111-1111-4111-8111-111111111111-txt" }] }, { attachments: [{ ...f("lost.txt"), id: lost.attachmentId }] }, { attachments: [{ ...two, sizeBytes: 6 }] }, { attachments: [two, two] }, { attachments: [{ ...two, type: "image", mimeType: "image/png" }] }, { threadId: "nope", attachments: [two] }]) await a.tool("t3_thread_send_attachments", { threadId: t, ...i });
    const l = await a.tool("t3_thread_launch", { title: "With a file", message: "hello", attachments: [two] }); await x.idle(l.threadId); await a.tool("t3_attachment_discard", { attachmentId: two.id }); await a.tool("t3_attachment_discard", { attachmentId: two.id }); await a.tool("t3_attachment_discard", { attachmentId: "nope" }); await a.tool("t3_thread_send_attachments", { threadId: t, attachments: [two] });
    await x.w.cmd("thread.archive", { threadId: t }); await a.tool("t3_thread_send_attachments", { threadId: t, attachments: [one] });
  },
});
Object.assign(scenarios, {
  async environment(x) {
    const a = await x.agent(), show = (v) => x.note(JSON.stringify({ ...v, environmentId: typeof v.environmentId, label: typeof v.label, machine: v.machine && Object.fromEntries(Object.entries(v.machine).map(([k, m]) => [k, typeof m === "object" && m ? Object.keys(m) : /Percent|Available|Free/.test(k) ? typeof m : m])) }));
    await a.tool("t3_environment_preferences_update", { defaultThreadEnvMode: null }); show(await a.tool("t3_environment_read", {}, true)); const was = (await a.tool("t3_environment_read", {}, true)).preferences;
    for (const i of [{ environmentName: "  Lab  " }, { defaultThreadEnvMode: "worktree", newWorktreesStartFromOrigin: true }, { enableProviderUpdateChecks: false, backgroundActivity: { profile: "battery-saver" } }, { sourceControlWritingStyle: { mode: "custom", customInstructions: ` ${"ab\u{1F468}\u{200D}\u{1F469}".repeat(1200)} ` } }, { sourceControlWritingStyle: { followChangeRequestTemplates: false } }, { environmentName: "x".repeat(65) }, {}, { nope: 1 }]) await a.tool("t3_environment_preferences_update", i);
    const { truncated, ...style } = was.sourceControlWritingStyle; await a.tool("t3_environment_preferences_update", { defaultThreadEnvMode: null, ...was, sourceControlWritingStyle: style }, true);
    const P = await x.agent("P", { runtimeMode: "approval-required" }); show(await P.tool("t3_environment_read", {}, true)); await P.tool("t3_environment_preferences_update", { environmentName: "x" });
  },
  async servers(x) {
    const a = await x.agent(), { id: projectId } = await x.repo("serves"), up = (i) => a.tool("t3_mcp_server_update", i), n = "lab-one", u = "http://127.0.0.1:9/mcp";
    await a.tool("t3_mcp_servers_read"); await a.tool("t3_mcp_servers_read", { projectId }); await a.tool("t3_mcp_servers_read", { projectId: "nope" });
    for (const s of [{ command: "true", args: ["a", "b"], env: { A: "1", B: "two" } }, { command: "true", env: { A: { stored: true } } }, { url: u, headers: { "X-A": "v" }, enabled: false }, { url: u, oauth: { clientId: "c", clientSecret: "s" } }, { url: u, oauth: { clientId: "c", clientSecret: { stored: true } } }, {}, { command: "a", url: u }, { command: "a", headers: {} }, { url: u, args: [] }, { command: "a", oauth: { clientId: "c" } }, { command: "a", env: { K: { secretRef: "nope" } } }, { url: u, oauth: { clientId: "c", clientSecret: { secretRef: "nope" } } }]) await up({ name: n, server: s });
    for (const s of [{ enabled: false }, { enabled: true }, { args: ["x"] }, { command: "mine", env: { Z: "1" } }]) await up({ projectId, name: n, server: s }); await up({ projectId, name: "other", server: { enabled: true } }); await up({ projectId, name: n, server: null }); await up({ projectId, name: n, server: null }); await up({ projectId: "nope", name: n, server: null }); await up({ name: n, server: null }); await up({ name: "t3-code", server: { command: "x" } }); await up({ name: "Bad Name", server: { command: "x" } });
  },
  async theme(x) {
    const a = await x.agent(), set = (i) => a.tool("t3_theme_set", i), me = { name: "Mine", appearance: "dark", canvas: "#112233", accent: "#445566" }, dir = (await a.tool("t3_theme_read", {}, true)).themesDir;
    await a.tool("t3_theme_read"); await set({ themeId: "mine", theme: { ...me, css: ".a{color:red}", colors: { canvas: "#000" } } }); x.note(readFileSync(`${dir}/mine.json`, "utf8")); await a.tool("t3_theme_read", { themeId: "mine" }); await set({ themeId: "mine", appearance: "light" }); await set({ themeId: "ocean" }); await a.tool("t3_theme_read"); await a.tool("t3_theme_read", { themeId: "nope" });
    for (const i of [{}, { theme: me }, { themeId: "nope" }, { themeId: "ocean", theme: me }, { themeId: "none", theme: { name: "x", appearance: "dark" } }, { themeId: "web", theme: { ...me, css: "@import 'x';" } }, { themeId: "web", theme: { ...me, css: "a{b:url(http://x)}" } }, { themeId: "Bad" }, { themeId: "dark" }, { appearance: "blue" }]) await set(i);
    const all = { top: ["projectIcon", "projectName", "spacer", "time"], middle: ["title:wrap"], bottom: ["environment:compact", "spacer", "terminals", "subagents", "pullRequest", "issues", "agents"], hidden: ["branch"] };
    for (const l of [all, { ...all, keep: ["middle", "bottom"] }, { ...all, keep: ["middle"] }, { ...all, side: [] }, { ...all, top: ["nope"] }, { ...all, middle: ["title:wide"] }, { ...all, top: ["time:wide"] }, { ...all, hidden: ["spacer"] }, { ...all, middle: Array(7).fill("spacer") }, { hidden: ["title"] }, { ...all, middle: ["title", "time"] }, { top: ["title"] }, {}]) await set({ sidebarRowLayout: l });
    await set({ themeId: "t3-code", appearance: "system" }); await a.tool("t3_theme_read"); for (let n = 0; n < 31; n++) writeFileSync(`${dir}/fill-${String(n).padStart(2, "0")}.json`, JSON.stringify(me)); await set({ themeId: "zz", theme: me }); await set({ themeId: "aa", theme: me }); for (let n = 0; n < 31; n++) unlinkSync(`${dir}/fill-${String(n).padStart(2, "0")}.json`); unlinkSync(`${dir}/mine.json`); x.note(readdirSync(dir).join());
  },
});
Object.assign(scenarios, {
  async exposure(x) {
    const a = await x.agent();
    for (const [n, h] of [["direct", { "t3-direct-tools": "0" }], ["deferred", { "t3-tool-exposure": "deferred" }], ["proxy", { "t3-tool-exposure": "deferred-proxy" }], ["both", { "t3-tool-exposure": "deferred-proxy", "t3-direct-tools": "1" }]]) {
      const c = x.client(a.url, { ...a.headers, ...h }, n); await c.init(); x.note(`${n} ${JSON.stringify(((await c.rpc("tools/list", {})).tools ?? []).map((t) => t.name))}`);
      for (const q of [{ query: "select:t3_thread_wait,t3_queue" }, { query: "select:nope" }, { query: "thread" }, { query: "archive a chat", limit: 3 }, { query: "+worktree handoff" }, { query: "preview screenshot page" }, { query: "" }, { query: "  " }, { query: "zzzz qqqq" }, { query: "PULL request, merge!" }, { query: "t3_environment_read" }, { query: "SELECT: t3_queue , t3_theme_set" }, { query: "schedule", limit: 100 }, { query: "pull", limit: 0 }, {}]) await c.tool("tool_search", q);
      for (const i of [{ name: "t3_project_list", arguments: { limit: 1, cursor: 100000 } }, { name: "t3_project_list" }, { name: "nope", arguments: {} }, { name: "tool_search", arguments: { query: "queue" } }, { name: "t3_queue", arguments: { bad: 1 } }, { name: "t3_queue", arguments: "{\"action\":\"list\"}" }, { name: "t3_queue", arguments: "{" }, { name: "tool_call", arguments: {} }, { arguments: {} }, { name: "send_to_user", arguments: { message: "hi" } }]) await c.tool("tool_call", i.name === "t3_project_list" && !i.arguments ? { name: "t3_worktree_status" } : i);
    }
  },
});
Object.assign(scenarios, {
  async groups(x) {
    const set = (v) => x.w.call("server.updateSettings", { patch: { threadGroupsEnabled: v } }); await set(true); try {
      const a = await x.agent(), show = (t) => x.note(JSON.stringify(JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", t)[0].p).group?.name ?? null)), g = { id: "11111111-1111-4111-8111-111111111111", name: "  Rockets ", icon: { kind: "lucide", name: "rocket", color: "red" } }, t = await x.w.thread({ title: "Loose" });
      x.note(String(((await a.rpc("tools/list", {})).tools ?? []).some((v) => v.name === "t3_thread_group"))); const m = await a.tool("create_threads", { threads: [{ prompt: "hello", title: "One" }, { prompt: "hello", title: "Two" }] }); for (const v of m.threads ?? []) { await x.idle(v.threadId); show(v.threadId); } show(a.thread);
      const l = await a.tool("t3_thread_launch", { title: "Launched", message: "hello" }); await x.idle(l.threadId); show(l.threadId);
      for (const i of [{ action: "group" }, { action: "group", group: g }, { action: "ungroup" }, { action: "ungroup" }, { action: "group", group: g }, { threadId: t, action: "group", group: g }, { threadId: t, action: "group", group: { ...g, name: "Moons" } }, { threadId: t, action: "group", group: { ...g, id: "other" } }, { threadId: t, action: "ungroup" }, { threadId: "nope", action: "ungroup" }]) await a.tool("t3_thread_group", i); show(t); show(a.thread);
      await a.tool("create_threads", { threads: [{ prompt: "hello", title: "Three" }] }); const all = await a.tool("t3_thread_list", { limit: 5 }, true); x.note(JSON.stringify(all.threads.map((v) => JSON.stringify([v.title, v.group?.name, v.group?.icon])).sort()));
    } finally { await set(false); }
  },
  async nested(x) {
    const a = await x.agent(), b = await x.child("B", () => a.tool("delegate_task", { task: "hold", title: "Outer" })), c = await x.child("C", () => b.tool("delegate_task", { task: "hold", title: "Inner" })), D = await x.child("D", () => c.tool("delegate_task", { task: "hold", title: "Third" })).catch((e) => { x.note(e.message); return null; });
    await a.tool("task_status", { taskId: c.started.taskId }); await b.tool("task_status", { taskId: b.started.taskId }); await b.tool("task_cancel", { taskId: b.started.taskId }); await b.tool("t3_thread_read", { threadId: a.thread }, true); await b.tool("create_threads", { threads: [{ prompt: "hello" }] }); await b.tool("t3_thread_interrupt", { threadId: a.thread });
    await a.tool("task_cancel", { taskId: b.started.taskId }); await a.tool("task_status", { taskId: b.started.taskId }); for (const v of [b, c, D]) if (v) { await x.idle(v.started.childThreadId); x.note(JSON.stringify(x.w.runs(v.started.childThreadId).map((r) => r.status))); } await a.tool("task_cancel", { taskId: b.started.taskId });
  },
  async background(x) {
    const a = await x.agent("A", {}, "background"); let ids = [], t; await x.until("a shell", () => (t = JSON.stringify(ids = x.rows("select payload_json p from orchestration_v2_projection_turn_items where thread_id = ? and type = 'command_execution'", a.thread).map((r) => JSON.parse(r.p))).match(/\bb[0-9a-f]{8}\b/)?.[0])); x.note(JSON.stringify(ids.map((v) => Object.keys(v)))); x.note(typeof t);
    if (t) for (const i of [{ taskIds: [t] }, { taskIds: [t, "nope"] }, { taskIds: [t], needsUserAction: true }, { taskIds: [t], waiting: false }]) { const r = await a.tool("t3_background_wait", i, true); x.note(JSON.stringify([i.needsUserAction, i.waiting, r]).replaceAll(t, "TASK")); }
  },
  async cursor(x) {
    const c = await x.outside("Outside", "full-access", { "t3-question-cursor": digest([]) }, true), t = await x.w.thread({ title: "Asks" }); await x.w.send(t, "ask"); await c.tool("t3_thread_wait", { threadId: t, timeoutMs: 5000 }); await c.tool("t3_thread_read", { threadId: t }); const ids = x.rows("select json_extract(payload_json,'$.id') id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t).map((r) => r.id);
    for (const q of [digest(ids), "zz"]) await (await c.with("Seen", { "t3-question-cursor": q })).tool("t3_thread_wait", { threadId: t, timeoutMs: 400 });
  },
});
const OUTSIDE = async (x, c) => {
  const m = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
  const t = await x.w.thread({ title: "Full" }), low = await x.w.thread({ title: "Low", runtimeMode: "approval-required" }), plan = await x.w.thread({ title: "Plan", interactionMode: "plan" }); await x.w.send(t, "hello"); await x.idle(t);
  x.note(JSON.stringify(((await c.rpc("tools/list", {})).tools ?? []).map((v) => v.name)));
  await c.tool("t3_thread_read", { threadId: t }); await c.tool("t3_thread_read", { threadId: "nope" }); await c.tool("t3_thread_list", { limit: 1 }, true); await c.tool("t3_thread_list", {}, true); await c.tool("t3_thread_search", { query: "zzzzqq" });
  for (const id of [t, low, plan]) { await c.tool("t3_thread_send", { threadId: id, message: "hello" }); await x.idle(id); await c.tool("t3_thread_update", { threadId: id, action: "rename", title: "Renamed" }); await c.tool("t3_thread_wait", { threadId: id }); await c.tool("t3_thread_configure", { threadId: id }); await c.tool("t3_thread_interrupt", { threadId: id }); await c.tool("t3_thread_organize", { threadId: id, action: "pin" }); await c.tool("t3_queue", { threadId: id, action: "list" }); }
  await c.tool("t3_thread_transfer", { action: "status", threadId: t }); await c.tool("t3_thread_force_stop", { threadId: t, runId: x.w.runs(t).at(-1).id }); await x.w.send(t, "hold"); await x.running(t); await c.tool("t3_thread_wait", { threadId: t, timeoutMs: 300 }); await c.tool("t3_thread_send", { threadId: t, message: "and this" }); await c.tool("t3_thread_force_stop", { threadId: t, runId: "nope" }); const live = x.w.runs(t).find((r) => r.status === "running"); await c.tool("t3_thread_interrupt", { threadId: low }); await c.tool("t3_thread_force_stop", { threadId: t, runId: live.id }); await x.w.cmd("thread.stop", { threadId: t }); await c.tool("t3_pending_request", { action: "list", threadId: t });
  const l = await c.tool("t3_thread_launch", { title: "Out", message: "hello", projectId: x.w.project, modelSelection: m }); if (l.threadId) { await x.idle(l.threadId); const p = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", l.threadId)[0].p); x.note(JSON.stringify([p.runtimeMode, p.interactionMode, p.createdBy, p.creationSource, p.modelSelection, p.linkOrigin && { ...p.linkOrigin, sessionId: "s" }])); const m = JSON.parse(x.rows("select payload_json p from orchestration_v2_projection_messages where thread_id = ? and json_extract(payload_json,'$.role') = 'user'", l.threadId)[0].p); x.note(JSON.stringify([m.createdBy, m.creationSource, m.senderThreadId, m.linkedSender])); await c.tool("t3_thread_send", { threadId: l.threadId, message: "hello" }); await x.idle(l.threadId); await c.tool("t3_thread_organize", { threadId: l.threadId, action: "archive" }); }
  await c.tool("t3_thread_launch", { title: "Out" }); await c.tool("t3_thread_launch", { title: "Out", projectId: x.w.project, runtimeMode: "full-access", modelSelection: m }); await c.tool("create_threads", { threads: [{ prompt: "hello" }] }); await c.tool("delegate_task", { task: "hello" }); await c.tool("orchestrator_capabilities", { search: "sonnet" }); await c.tool("send_to_user", { message: "hi" }); await c.tool("t3_worktree_status"); await c.tool("t3_worktree_list", { projectId: x.w.project }, true);
  await c.tool("t3_project_create", { title: "x", workspaceRoot: "/nope/nope" }); await c.tool("t3_project_update", { projectId: "nope", title: "x" }); await c.tool("t3_environment_preferences_update", {}); await c.tool("t3_theme_set", {}); await c.tool("t3_mcp_server_update", { name: "x", server: { command: "x", env: { A: { secretRef: "secret-ref:1" } } } }); await c.tool("t3_attachment_prepare_upload", { upload: { type: "file", name: "a.txt", mimeType: "text/plain", sizeBytes: 3 } }); await c.tool("t3_submit_output", { output: {} }); await c.tool("t3_background_wait", { taskIds: ["x"] }); await c.tool("tool_search", { query: "queue" });
};
for (const [n, access, h, peer] of [["full", "full-access"], ["auto", "auto"], ["supervised", "approval-required"], ["readonly", "read-only"], ["capped", "full-access", { "t3-mode-limit": "auto/plan" }], ["linkfull", "full-access", { "t3-link-label": "Studio" }, true], ["link", "auto", { "t3-link-label": "Studio%20two", "t3-sender-thread": "env-9/thread-9/Their%20chat" }, true], ["linkcapped", "full-access", { "t3-mode-limit": "approval-required/default" }, true]]) scenarios[`out_${n}`] = async (x) => OUTSIDE(x, await x.outside("Outside", access, h, peer));
/** What the agent of a thread that a linked environment started may do here. */
for (const access of ["auto", "full-access"]) scenarios[`fenced_${access.slice(0, 4)}`] = async (x) => {
  const c = await x.outside("Outside", access, { "t3-link-label": "Studio" }, true), m = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, t = await x.w.thread({ title: "Mine", runtimeMode: "approval-required" }); let l;
  const f = await x.child("F", async () => { l = await c.tool("t3_thread_launch", { title: "Theirs", message: "hold", projectId: x.w.project, modelSelection: m }); return { childThreadId: l.threadId }; }); await x.running(l.threadId);
  for (const [n, i] of [["t3_thread_read", { threadId: t }], ["t3_thread_send", { threadId: t, message: "hello" }], ["t3_thread_update", { threadId: t, action: "rename", title: "N" }], ["t3_thread_organize", { threadId: t, action: "pin" }], ["t3_thread_interrupt", { threadId: t }], ["t3_thread_wait", { threadId: t }], ["t3_queue", { threadId: t, action: "list" }], ["t3_thread_transfer", { threadId: t, action: "fork" }], ["t3_thread_transfer", { action: "fork" }], ["t3_thread_update", { action: "rename", title: "N" }],
    ["t3_project_create", { title: "x", workspaceRoot: "/nope/nope" }], ["t3_project_update", { projectId: "nope", title: "x" }], ["t3_project_delete", { projectId: "nope" }], ["t3_environment_preferences_update", {}], ["t3_theme_set", {}], ["t3_mcp_server_update", { name: "x", server: { command: "x" } }], ["t3_worktree_status", {}], ["schedule_task", { title: "x", prompt: "x", intervalSeconds: 3600 }], ["t3_thread_launch", { title: "More", message: "hello", modelSelection: m }], ["create_threads", { threads: [{ prompt: "hello" }] }], ["delegate_task", { task: "hello", mode: "wait" }], ["send_to_user", { message: "hi" }]]) if (n !== "schedule_task") await f.tool(n, i);
  const r = await f.tool("delegate_task", { task: "hello" }); await x.idle(r.childThreadId); for (const row of x.rows("select payload_json p from orchestration_v2_projection_threads where json_extract(payload_json,'$.linkOrigin.label') = 'Studio' and thread_id = ?", r.childThreadId)) x.note(JSON.stringify({ ...JSON.parse(row.p).linkOrigin, sessionId: "s" }));
  await c.tool("t3_thread_send", { threadId: r.childThreadId, message: "hello" }); await x.idle(r.childThreadId); await c.tool("t3_thread_interrupt", { threadId: l.threadId, stop: true });
};
/** A webhook receiver on this machine. `reply(body, headers, url)` gives `{ status, body, open, wait }`, else the challenge is echoed and 200 said. */
async function receiver(reply = () => undefined) {
  const got = [], s = createServer((q, r) => { const p = []; q.on("data", (d) => p.push(d)); q.on("end", async () => { const raw = Buffer.concat(p).toString(), body = JSON.parse(raw); const g = { at: Date.now(), url: q.url, headers: q.headers, raw, body }; got.push(g); const a = reply(body, q.headers, q.url, got) ?? (body.type === "verification" ? { body: JSON.stringify({ challenge: body.challenge }) } : {}); if (a.wait) await sleep(a.wait); r.writeHead(a.status ?? 200, a.headers); r.write(a.body ?? ""); if (!a.open) r.end(); }); });
  await new Promise((d) => s.listen(0, "127.0.0.1", d)); const port = s.address().port;
  return { got, url: (path = "/hook") => `http://127.0.0.1:${port}${path}`, close: () => { s.closeAllConnections(); s.close(); }, until: async (n, ms = 9000) => { for (const end = Date.now() + ms; got.length < n && Date.now() < end; ) await sleep(50); if (got.length < n) throw new Error(`the receiver heard ${got.length} of ${n}`); return got[n - 1]; } };
}
/** Which of these secrets signed a delivery. */
const signedBy = (g, ...secrets) => secrets.map((s) => (g.headers["webhook-signature"] ?? "").split(" ").indexOf("v1," + createHmac("sha256", Buffer.from(s.slice(6), "base64")).update(`${g.headers["webhook-id"]}.${g.headers["webhook-timestamp"]}.${g.raw}`).digest("base64")));
const heard = (g) => JSON.stringify([g.url.replace(/\?.*/, "?"), Object.entries(g.headers).filter(([k]) => !["host", "webhook-signature", "webhook-timestamp", "content-length", "user-agent", "connection", "accept", "accept-encoding", "transfer-encoding"].includes(k)), g.body]).replace(/(verification_|gap_|terminated_|"challenge":")[\w-]+/g, "$1?").replace(/evt_[\w-]{22}/g, "evt_?").replace(/sub_[0-9a-f]{32}/g, "sub_?").replace(/"cursor":"[0-9a-z]+\.\d+"/g, '"cursor":"C"');
const cursors = (x, from) => { for (let i = from; i < x.out.length; i++) x.out[i] = x.out[i].replace(/(\\?"cursor\\?":\\?")[0-9a-z]{8}\.\d+/g, "$1C").replace(/evt_[\w-]{22}/g, "evt_?").replace(/sub_[0-9a-f]{32}/g, "sub_?").replace(/127\.0\.0\.1:\d+/g, "HOOK"); };
const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", ROTATED = "whsec_" + Buffer.alloc(32, 7).toString("base64");
scenarios.events = async (x) => {
  const c = await x.outside("Bot", "read-only"), e = x.events(c), a = await x.agent(), s = "thread.run_settled", set = (v) => x.w.call("server.updateSettings", { patch: { workflowsEnabled: v } });
  await e.said("events/list", {}); await set(true); await e.said("events/list", {}); await e.said("events/poll", { name: "workflow.run_ended", cursor: null, arguments: { workflows: ["a"] } }); await set(false); await e.said("events/poll", { name: "workflow.run_ended" }); await x.events(a).said("events/list", {}); await x.events(a).said("events/poll", { name: s }); await e.said("server/discover", {});
  for (const p of [{ name: "nope" }, {}, { name: 3 }, { name: s, cursor: 3 }, { name: s, maxAgeMs: -1 }, { name: s, maxAgeMs: 1.5 }, { name: s, maxEvents: 0 }, { name: s, maxEvents: "3" }, { name: s, arguments: [] }, { name: s, arguments: null }, { name: s, cursor: "zz", arguments: { threadIds: ["none"] } }, { name: s, maxEvents: null }, ...[{ projectIds: "a" }, { projectIds: [3] }, { projectIds: [""] }, { threadIds: [" "] }, { threadIds: null }, { workflowRunIds: ["", "a"] }, { includeSubagentChildren: "x" }, { nope: 1 }, { projectIds: [" proj-1 "] }].map((v) => ({ name: s, arguments: v }))]) await e.said("events/poll", p);
  await e.said("events/poll", { name: s }, { "mcp-name": "other" }); await e.said("events/list", { cursor: "a" });
  const from = await e.said("events/poll", { name: s, cursor: null }), t = await x.w.thread({ title: "Watched" }), live = await e.stream({ name: s, cursor: null, arguments: { threadIds: [t] }, heartbeatMs: 10 }), all = await e.stream({ name: s, arguments: { threadIds: ["none"] }, heartbeatMs: 1000 });
  for (let i = 0; i < 3; i++) { await x.w.send(t, "hello"); await x.idle(t); } await sleep(2600); live.stop(); all.stop();
  const mine = { threadIds: [t] }, one = await e.said("events/poll", { name: s, cursor: from.cursor, maxEvents: 1, arguments: mine }); await e.said("events/poll", { name: s, cursor: one.cursor, arguments: mine }); await e.said("events/poll", { name: s, cursor: one.cursor, arguments: { threadIds: ["none"] } }); await e.said("events/poll", { name: s, cursor: from.cursor, maxAgeMs: 0, arguments: mine }); await e.said("events/poll", { name: s, cursor: "old.3", arguments: mine }); await e.said("events/poll", { name: s, cursor: from.cursor, arguments: { projectIds: ["other"] } });
  const kinds = (l) => l.map((g) => g.replace(/"heartbeat".*/s, '"heartbeat"')).filter((g, i, v) => g !== v[i - 1]); x.note(JSON.stringify([live.status, live.type, kinds(live.got).filter((g) => !g.includes('heartbeat"'))])); x.note(JSON.stringify([all.status, [...new Set(all.got.map((g) => JSON.parse(g.replace(/^data: /, "")).method))], all.got.at(-1)]));
  const back = await e.stream({ name: s, cursor: from.cursor, arguments: mine }); await sleep(500); back.stop(); x.note(JSON.stringify(back.got));
  await x.w.send(t, "ask"); await sleep(1500); for (const n of ["thread.needs_input", "thread.input_resolved"]) await e.said("events/poll", { name: n, cursor: from.cursor, arguments: mine }); for (const p of [{ name: "nope" }, { name: s, heartbeatMs: -1 }, { name: s, arguments: { projectIds: 3 } }]) { const r = await e.stream(p); await sleep(150); r.stop(); x.note(JSON.stringify([p, r.status, r.type, r.got])); }
  const gone = await e.stream({ name: s, cursor: null }), kept = JSON.parse(JSON.stringify(x.rows("select session_id id from auth_sessions where revoked_at is null order by issued_at desc limit 1")))[0]?.id; x.w.log.length = 0; await fetch(`http://127.0.0.1:${x.port}/api/auth/clients/revoke`, { method: "POST", headers: { cookie: (await session(x.lab, x.which)).cookie, "content-type": "application/json" }, body: JSON.stringify({ sessionId: kept }) }).then(async (r) => x.note(`${r.status}`)); await sleep(1800); x.note(JSON.stringify([gone.got, gone.done])); gone.stop(); cursors(x, 0);
};
scenarios.hooks = async (x) => {
  const c = await x.outside("Hook", "read-only"), e = x.events(c), a = await x.agent(), s = "thread.run_settled", r = await receiver((b, h, url) => url.includes("wrong") ? { body: '{"challenge":"not-it"}' } : url.includes("text") ? { body: "hi" } : url.includes("five") ? { status: 503 } : url.includes("four") ? { status: 404 } : url.includes("moved") ? { status: 302, headers: { location: "/hook" } } : url.includes("exact") ? { body: JSON.stringify({ challenge: b.challenge, padding: "" }).replace('""', (v) => `"${"x".repeat(8192 - JSON.stringify({ challenge: b.challenge, padding: "" }).length)}"`) } : url.includes("long") ? { open: true, body: JSON.stringify({ challenge: b.challenge, padding: "" }).replace('""', () => `"${"x".repeat(8193 - JSON.stringify({ challenge: b.challenge, padding: "" }).length)}"`) } : undefined);
  const d = (more = {}) => ({ mode: "webhook", url: r.url(), secret: SECRET, ...more }), sub = (delivery, more = {}, h) => e.said("events/subscribe", { name: s, delivery, ...more }, h), times = (v) => JSON.stringify(v);
  await x.events(a).said("events/subscribe", { name: s, delivery: d() }); for (const v of [{ mode: "push" }, { url: undefined }, { url: 3 }, { url: "nope" }, { url: "http://hooks.invalid/x" }, { url: "ftp://hooks.invalid/x" }, { url: "https://a:b@hooks.invalid/x" }, { url: "https://a@hooks.invalid/x" }, { url: "https://10.0.0.1/hook" }, { url: "https://[::1]/hook" }, { url: "https://hooks.invalid/hook" }, { url: "https://192.168.1/x" }, { url: "https://localhost/x" }, { secret: undefined }, { secret: "whsec_c2hvcnQ=" }, { secret: "x" }, { secret: { a: 1 } }, { secret: "whsec_" + Buffer.alloc(65).toString("base64") }]) await sub(d(v));
  await sub(undefined); await sub(3); await sub(d(), { arguments: { projectIds: "a" } }); await sub(d(), { ttlMs: -1 }); await sub(d(), {}, { "mcp-name": "other" }); await e.said("events/subscribe", { name: "nope", delivery: d() }); await e.said("events/subscribe", { name: "workflow.run_ended", delivery: d({ url: "nope" }) }); await e.said("events/unsubscribe", { name: s, delivery: d() }); await e.said("events/unsubscribe", { name: s, delivery: { url: "nope" } }); await e.said("events/unsubscribe", { name: s });
  for (const p of ["wrong", "wrong", "text", "five", "four", "moved", "exact", "long"]) await sub(d({ url: r.url(`/${p}`) })); await sub(d({ url: "http://127.0.0.1:1/x" })); await e.said("events/unsubscribe", { name: s, delivery: { url: r.url("/exact") } }); x.note(JSON.stringify(r.got.map((g) => heard(g)))); r.got.length = 0;
  const t = await x.w.thread({ title: "Hooked" }), mine = { arguments: { threadIds: [t] } }, first = await sub(d(), { ...mine, ttlMs: 600000 }); x.note(JSON.stringify([r.got.map(heard), r.got.map((g) => signedBy(g, SECRET))])); const again = await sub(d({ url: r.url() + "#frag" }), { ...mine, ttlMs: 1 }); x.note(JSON.stringify([again.id === first.id, r.got.length, Math.round((Date.parse(again.refreshBefore) - Date.now()) / 1000)]));
  for (const ttlMs of [undefined, null, 9e9]) { const v = await sub(d(), { ...mine, ttlMs }); x.note(String(Math.round((Date.parse(v.refreshBefore) - Date.now()) / 1000))); } await x.w.send(t, "hello"); await x.idle(t); const one = await r.until(2); x.note(JSON.stringify([heard(one), one.headers["webhook-id"] === one.body.eventId, one.headers["x-mcp-subscription-id"] === first.id, signedBy(one, SECRET, ROTATED)])); await sleep(1200);
  const seen = await sub(d(), mine); x.note(String(seen.cursor === one.body.cursor)); await sub(d({ secret: ROTATED }), mine); await x.w.send(t, "hello"); await x.idle(t); const two = await r.until(3); x.note(JSON.stringify([signedBy(two, SECRET, ROTATED), heard(two)])); await sleep(1200); await e.said("events/unsubscribe", { name: s, delivery: { url: r.url() }, ...mine }); await e.said("events/unsubscribe", { name: s, delivery: { url: r.url() }, ...mine });
  await x.w.send(t, "hello"); await x.idle(t); await sleep(1500); x.note(String(r.got.length)); const late = await sub(d(), { ...mine, cursor: two.body.cursor }); const three = await r.until(4); x.note(JSON.stringify([heard(three), late.cursor === two.body.cursor])); await e.said("events/unsubscribe", { name: s, delivery: { url: r.url() }, ...mine }); r.close(); cursors(x, 0);
};
/** What goes wrong at the endpoint: a retry after 30 s, a refusal for good, a revoked client, too many hosts. */
scenarios.hooks_slow = async (x) => {
  const c = await x.outside("Slow", "read-only"), e = x.events(c), s = "thread.run_settled", fail = [503, 410], r = await receiver((b) => b.type === "verification" ? undefined : { status: fail.shift() ?? 200, body: "thanks, got it" }), t = await x.w.thread({ title: "Slow" }), mine = { arguments: { threadIds: [t] } }, d = { url: r.url(), secret: SECRET };
  await e.said("events/subscribe", { name: s, delivery: d, ...mine }); for (let i = 0; i < 3; i++) { await x.w.send(t, "hello"); await x.idle(t); } await sleep(1500); x.note(String(r.got.length)); await e.said("events/subscribe", { name: s, delivery: d, ...mine }); await r.until(5, 40000); await sleep(1500); const [, a, b, g, h] = r.got;
  x.note(JSON.stringify([r.got.length, a.headers["webhook-id"] === b.headers["webhook-id"], a.raw === b.raw, Math.round((b.at - a.at) / 1000), signedBy(b, SECRET), heard(g), heard(h)])); await e.said("events/subscribe", { name: s, delivery: d, ...mine });
  for (let i = 0; i < 11; i++) await e.said("events/subscribe", { name: s, delivery: { ...d, url: r.url("/hook?" + i) } });
  const mineId = x.rows("select session_id id from auth_sessions where revoked_at is null order by issued_at desc limit 1")[0].id; await fetch(`http://127.0.0.1:${x.port}/api/auth/clients/revoke`, { method: "POST", headers: { cookie: (await session(x.lab, x.which)).cookie, "content-type": "application/json" }, body: JSON.stringify({ sessionId: mineId }) }); await sleep(3500); x.note(JSON.stringify(r.got.filter((v) => v.body.type === "terminated").map(heard))); r.close(); cursors(x, 0);
};
/** Where two answers differ, by path. */
function differ(a, b) {
  const parse = (l) => { const m = /^( {2}(?:ERROR )?[=?] )(\{.*)$/.exec(l ?? ""); try { return { head: m[1], v: JSON.parse(m[2], (k, v) => k === "text" && typeof v === "string" && v.startsWith("{") ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v) }; } catch { return { head: "", v: l }; } }, out = [], A = parse(a), B = parse(b), show = (v) => (JSON.stringify(v) ?? "-").slice(0, 400);
  if (A.head !== B.head) out.push(`    ${JSON.stringify(A.head)} / ${JSON.stringify(B.head)}`);
  const walk = (x, y, at) => { if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) { const n = out.length; for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${at}.${k}`); if (out.length === n) out.push(`    ${at}: order ${Object.keys(x)} / ${Object.keys(y)}`); } else out.push(`    ${at}: ${show(x)}\n      but ${show(y)}`); };
  walk(A.v, B.v, ""); return out;
}
export async function record(lab, which, name) {
  const x = await open(lab, which); try { await scenarios[name](x); } finally { await x.close(); }
  return stable(x.repos.reduce((s, r) => s.replaceAll(r, r.replace(/-[0-9a-f]{8}$/, "")), x.out.join("\n")), x.w).replaceAll(`repos-${which}`, "repos").replaceAll(x.port, "PORT").replaceAll(`/${which}/scratch/`, "/SIDE/scratch/").replaceAll(`One ${which}`, "One").replace(/task%3Aw[0-9a-f]{8}/g, "task%3AW").replace(/"?(environmentId|t3-thread:\/\/v2\/)[^/"]*/g, "$1").replace(/<id\d+>/g, "<id>").replace(/"resultContextTransferId":(null|"[^"]*")/g, '"resultContextTransferId":"?"').replace(/"status\\?":\\?"(starting|preparing)/g, (m, v) => m.replace(v, "running")).replace(/(<(?:msg|toolu)\d*>)[0-9a-f]{12}/g, "$1").replace(/((?:new|made)-[\w-]+-|worktrees\/[^"]*-)[0-9a-f]{16}/g, "$1HEX").replace(/pending-[0-9a-f-]{36}/g, "pending-ID").replace(/from-a-title-\d+/g, "from-a-title").replace(/upload\/[\w.-]+/g, "upload/TOKEN").replace(/attachments:[0-9a-f]{64}/g, "attachments:SHA").replace(/launch(:|%3A)[0-9a-f]{64}/g, "launch:SHA").replace(/"expiresAt\\?":\d+/g, "\"expiresAt\":0").replace(/run-attempt%25+3A[\w-]{21,22}/g, "run-attempt").replace(name === "list" ? /"total\\?":\d+/g : /$^/, '"total":0').split("\n");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [lab, which, ...names] = process.argv.slice(2);
  for (const n of names) {
    for (const w of which === "diff" ? ["orig", "blood"] : [which]) { const l = await record(lab, w, n), f = `${labs}/${lab}/tools-${n}.${w}.txt`; writeFileSync(f, l.join("\n") + "\n"); if (which !== "diff") console.log(l.join("\n")); }
    if (which === "diff") {
      const [o, b] = ["orig", "blood"].map((w) => readFileSync(`${labs}/${lab}/tools-${n}.${w}.txt`, "utf8").trimEnd().split("\n")), said = [];
      for (let i = 0; i < Math.max(o.length, b.length); i++) if (o[i] !== b[i]) said.push(`${i % 2 ? `${(o[i - 1] ?? "").slice(0, 300)}\n` : ""}${differ(o[i], b[i]).slice(0, 12).join("\n")}`);
      console.log(said.length ? `${n}: ${said.length} of ${o.length} lines DIFFER\n${said.join("\n").slice(0, 9000)}` : `${n}: SAME`);
    }
  }
  process.exit(0);
}
