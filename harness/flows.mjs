// What the scripts for secret cards, feedback, guests, triage and workflows share.
//   const w = await world(process.env.LAB ?? "flows", "orig"); const a = await w.agent("long"); await a.tool("request_secret", {...})
import { connect, labs } from "./t3.mjs"; import { DatabaseSync } from "node:sqlite"; import { existsSync, readFileSync, readdirSync, statSync, rmSync } from "node:fs"; import { randomUUID } from "node:crypto";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sel = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
export const until = async (what, f, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) { console.log("TIMEOUT waiting for " + what); return; } await sleep(50); } };
/** Ids, times, hosts and paths replaced by stable names, so two servers' answers can be compared. */
export const stable = (labels = new Map()) => (x) => {
  const name = (kind) => (m) => { if (!labels.has(m)) labels.set(m, `<${kind}${[...labels.values()].filter((v) => v.startsWith(`<${kind}`)).length + 1}>`); return labels.get(m); };
  return (typeof x === "string" ? x : JSON.stringify(x) ?? "undefined").replace(/\/labs\/[\w-]+\/(orig|blood)\b/g, "/labs/flows/W").replace(/\b1(4[89]|5\d)\d\d\b/g, "PORT").replace(/"answeredBy":"(T3 Code client|t3 pair)"/g, '"answeredBy":"the lab"')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, name("id")).replace(/20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, "<time>").replace(/(durationMs\\*":)\d+/g, "$1N").replace(/\b[0-9a-f]{32}\b/g, name("hex"))
    .replace(/\b(msg|toolu)_[0-9a-f]{20}/g, name("native")).replace(/("(?:s|snapshotS)equence\\*":)\d+/g, "$1N").replace(/(?<=checkpoints\/)\w{40,}/g, name("ref"))
    .replace(/(?<=node:run:|provider-thread:|attempt%3A|run-attempt:)[\w-]{22}/g, name("digest"));
};
export async function world(lab, which) {
  const s = await connect(lab, which), dir = `${labs}/${lab}/${which}`, port = readFileSync(`${dir}.port`, "utf8").trim();
  const rows = (sql, ...a) => { const d = new DatabaseSync(`${dir}/userdata/statev2.sqlite`, { readOnly: true }); try { return d.prepare(sql).all(...a); } finally { d.close(); } };
  const w = { s, which, dir, port, rows, base: `http://127.0.0.1:${port}` };
  w.call = (tag, p = {}, ms = 20000) => Promise.race([s.call(tag, p), sleep(ms).then(() => "TIMEOUT")]);
  w.cmd = (type, body = {}) => w.call("orchestration.dispatchCommand", { type, commandId: `cmd-${randomUUID()}`, ...body });
  w.project = rows("select project_id from projection_projects where workspace_root = ? and deleted_at is null", `${labs}/${lab}/proj`)[0]?.project_id;
  if (!w.project) { w.project = randomUUID(); await w.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: w.project, title: "proj", workspaceRoot: `${labs}/${lab}/proj` }); }
  w.item = (id) => { const r = rows("select payload_json p from orchestration_v2_projection_turn_items where turn_item_id = ?", id)[0]; return r && JSON.parse(r.p); };
  w.items = (thread, type) => rows("select payload_json p from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal", thread).map((r) => JSON.parse(r.p)).filter((i) => !type || i.type === type);
  w.threadRow = (id) => { const r = rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", id)[0]; return r && JSON.parse(r.p); };
  w.runs = (t) => rows("select payload_json p from orchestration_v2_projection_runs where thread_id = ? order by ordinal", t).map((r) => JSON.parse(r.p));
  // Workflow files a script that broke off left behind.
  w.tidy = async () => { const old = existsSync(`${dir}/workflows`) ? readdirSync(`${dir}/workflows`).filter((f) => f.endsWith(".ts")) : []; for (const f of old) rmSync(`${dir}/workflows/${f}`); if (old.length) await sleep(4000); };
  w.launch = async (text, more = {}) => { const threadId = randomUUID(); const r = await w.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: w.project, threadId, title: "Agent", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text, attachments: [] }, ...more }); if (r._tag !== "Success") throw new Error(JSON.stringify(r)); return threadId; };
  // An agent in a new thread that plays the fake CLI's scenario `text`, with its own token for /mcp.
  // The turns `before` it have ended by then.
  w.send = (threadId, text) => w.cmd("message.dispatch", { threadId, messageId: randomUUID(), text, attachments: [], dispatchMode: { type: "queue_after_active" }, createdBy: "user", creationSource: "web" });
  w.idle = (thread, n) => until(`${n} ended turns`, () => { const r = w.runs(thread); return r.length >= n && r.every((x) => !["queued", "preparing", "starting", "running", "waiting"].includes(x.status) && (x.status !== "completed" || x.checkpointId)); });
  w.agent = async (text = "long", before = []) => {
    const file = `${labs}/${lab}/agent.${port}.json`; let thread; rmSync(file, { force: true });
    for (const [i, t] of before.entries()) { if (thread) { const r = await w.send(thread, t); if (r._tag !== "Success") throw new Error(JSON.stringify(r)); } else thread = await w.launch(t); await w.idle(thread, i + 1); }
    if (thread) await w.send(thread, text); else thread = await w.launch(text); await until("the agent's token", () => existsSync(file) && statSync(file).size > 0); await sleep(150);
    const t3 = JSON.parse(readFileSync(file, "utf8")); let sid;
    const rpc = async (method, params, signal) => {
      const res = await fetch(t3.url, { signal, method: "POST", headers: { ...t3.headers, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(sid ? { "mcp-session-id": sid } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      sid ??= res.headers.get("mcp-session-id") ?? undefined; const body = await res.text(), data = body.startsWith("{") ? body : body.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("");
      const m = data ? JSON.parse(data) : { status: res.status }; return m.result ?? m;
    };
    await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "harness", version: "1" } });
    await until("a running turn", () => w.runs(thread).at(-1)?.status === "running" && w.items(thread, "assistant_message").some((i) => i.runId === w.runs(thread).at(-1).id));
    return { thread, rpc, tool: async (name, args = {}, signal) => { const r = await rpc("tools/call", { name, arguments: args }, signal); return r.structuredContent ?? (r.content ? { error: r.isError, text: r.content.map((c) => c.text).join("\n") } : r); } };
  };
  return w;
}
export const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
/** Runs `play(w, say)` on both servers and prints the lines that differ (all of them with ALL=1). */
export async function both(lab, play, only = process.argv[2] ?? "diff") {
  const out = {};
  for (const which of only === "diff" ? ["orig", "blood"] : [only]) { const w = await world(lab, which), st = stable(), lines = (out[which] = []); await play(w, (label, x) => { const l = `${label}: ${st(sorted(x))}`; lines.push(l); if (only !== "diff") console.log(l); }); w.s.close(); }
  if (only === "diff") { let bad = 0; const n = Math.max(out.orig.length, out.blood.length); for (let i = 0; i < n; i++) if (out.orig[i] !== out.blood[i]) { bad++; const a = out.orig[i] ?? "", b = out.blood[i] ?? ""; let at = 0; while (at < a.length && a[at] === b[at]) at++; at = process.env.FULL ? 0 : Math.max(0, at - 60); console.log(`DIFF ${a.slice(0, 40)} at ${at}\n  orig  ${a.slice(at, at + (process.env.FULL ? 1e6 : 260))}\n  blood ${b.slice(at, at + (process.env.FULL ? 1e6 : 260))}`); } else if (process.env.ALL) console.log(`same ${out.orig[i]}`); console.log(`${n - bad} of ${n} the same`); }
  process.exit(0);
}
