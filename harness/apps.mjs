// Compares the mcpApps.* methods on both servers of a lab, with the fake agents' made-up MCP server "cards".
//   node harness/apps.mjs LAB [codex|claude]
import { connect, labs } from "./t3.mjs"; import { randomUUID } from "node:crypto"; import { existsSync, readdirSync, readFileSync } from "node:fs"; import { DatabaseSync } from "node:sqlite";
const [lab, only] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), project = "11111111-1111-4111-8111-111111111111";
// Key order is not part of the answer: the original's Codex client sorts keys, a fake's own order comes through elsewhere.
const order = (v) => Array.isArray(v) ? v.map(order) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, order(v[k])])) : v;
const clean = (v, ids) => { let t = JSON.stringify(order(v)) ?? "undefined"; for (const [k, id] of Object.entries(ids)) if (id) t = t.replaceAll(id, k); return t.replace(/"stack":"(?:[^"\\]|\\.)*"/g, '"stack":""').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "UUID"); };
async function prompt(x, text, freshContext) {
  const had = x.runs.length; const r = await x.s.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: `m:${randomUUID()}`, threadId: x.ids.THREAD, messageId: randomUUID(), text, attachments: [], dispatchMode: { type: "start_immediately" }, createdBy: "user", creationSource: "web", ...(freshContext ? { freshContext } : {}) });
  if (r._tag !== "Success") throw new Error(JSON.stringify(r));
  for (let i = 0; i < 80; i++) { await sleep(100); const p = (await x.s.call("orchestration.getThreadProjection", { threadId: x.ids.THREAD })).value; x.runs = p.runs; x.projection = p; if (p.runs.length > had && p.runs.at(-1).status === "completed") return p; }
}
function heard(x) {
  const home = `${labs}/${lab}/home/.claude/projects`, id = x.projection?.providerThreads.at(-1)?.nativeThreadRef?.nativeId;
  for (const d of readdirSync(home)) if (existsSync(`${home}/${d}/${id}.jsonl`)) return readFileSync(`${home}/${d}/${id}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.type === "user").at(-1)?.message.content;
}
let same = 0, differ = 0;
const show = (name, a, b) => { if (process.env.SHOW) console.log(`${name}: ${a.slice(0, 700)}`); if (a === b) return same++; differ++; let i = 0; while (a[i] === b[i]) i++; console.log(`DIFFERS ${name}\n  orig  ${a.slice(Math.max(0, i - 200), i + 400)}\n  blood ${b.slice(Math.max(0, i - 200), i + 400)}`); };
async function app(w, instance, model, text = "app") {
  const s = await connect(lab, w), thread = randomUUID(), x = { s, w, ids: { THREAD: thread } };
  let r = await s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId: thread, title: "App", modelSelection: { instanceId: instance, model }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text, attachments: [] } });
  if (r._tag !== "Success") throw new Error(JSON.stringify(r));
  for (let i = 0; i < 100 && !x.item; i++) { await sleep(100); r = await s.call("orchestration.getThreadProjection", { threadId: thread }); const p = r.value; x.session = p?.providerSessions?.at(-1)?.id; x.runs = p?.runs; if (x.runs?.some((y) => y.status === "completed")) { x.items = p.turnItems ?? []; x.item = x.items.find((t) => t.output?.t3McpApp); x.say = x.items.find((t) => t.type === "assistant_message"); if (x.item || i > 60 || text !== "app") break; } }
  if (!x.item && text === "app") console.log(w, "no app:", JSON.stringify((x.items ?? []).slice(2)).slice(0, 2500));
  x.ids.ITEM = x.item?.id; x.ids.SAY = x.say?.id; x.ids.ATT = x.item?.output.t3McpApp.attachmentId; return x;
}
for (const [name, instance, model] of [["codex", "codex", "gpt-5.4"], ["claude", "claudeAgent", "claude-sonnet-4-6"]]) {
  if (only && only !== name) continue;
  const both = await Promise.all(["orig", "blood"].map((w) => app(w, instance, model)));
  show(`${name} item`, ...both.map((x) => clean(x.item?.output, x.ids)));
  const ask = async (label, tag, payload) => show(`${name} ${label}`, ...(await Promise.all(both.map(async (x) => clean(await x.s.call(tag, payload(x)), x.ids)))));
  const at = (x) => ({ threadId: x.ids.THREAD, itemId: x.ids.ITEM });
  for (const t of ["show", "flip", "hidden", "nothing"]) await ask(`info ${t}`, "mcpApps.toolInfo", (x) => ({ ...at(x), name: t }));
  for (const t of ["show", "flip", "hidden", "nothing", "sad", "broken", "plain"]) await ask(`call ${t}`, "mcpApps.callTool", (x) => ({ ...at(x), name: t, arguments: { a: [1, "é"] } }));
  for (const u of ["ui://cards/view", "ui://cards/none"]) await ask(`read ${u}`, "mcpApps.readResource", (x) => ({ ...at(x), uri: u }));
  await ask("not an app", "mcpApps.toolInfo", (x) => ({ threadId: x.ids.THREAD, itemId: x.ids.SAY, name: "show" }));
  await ask("no item", "mcpApps.callTool", (x) => ({ threadId: x.ids.THREAD, itemId: "none", name: "show", arguments: {} }));
  await ask("no thread", "mcpApps.readResource", () => ({ threadId: "none", itemId: "none", uri: "ui://x" }));
  await ask("bad input", "mcpApps.callTool", (x) => ({ ...at(x), name: " ", arguments: {} }));
  await ask("bad arguments", "mcpApps.callTool", (x) => ({ ...at(x), name: "show", arguments: [] }));
  const note = (label, more) => ask(`note ${label}`, "mcpApps.updateModelContext", (x) => ({ ...at(x), conversationThreadId: x.ids.THREAD, ...more }));
  await note("text", { content: [{ type: "text", text: "one" }, { type: "text", text: "two" }], structuredContent: { b: 1, a: "é" } });
  await note("image", { content: [{ type: "image", data: "" }] }); await note("long", { content: [{ type: "text", text: "é".repeat(8193) }] }); await note("elsewhere", { conversationThreadId: "other", content: [] });
  const rows = (x) => { const db = new DatabaseSync(`${labs}/${lab}/${x.w}/userdata/statev2.sqlite`, { readOnly: true }); const r = db.prepare("select thread_id,item_id,server,tool,text from mcp_app_model_context where thread_id=?").all(x.ids.THREAD); db.close(); return clean(r, x.ids); };
  show(`${name} stored`, ...both.map(rows));
  // The agent hears the note with its next prompt, unless that starts afresh. The fake Claude keeps what it was told.
  if (name === "claude") for (const fresh of [false, true, false]) {
    show(`${name} heard${fresh ? " afresh" : ""}`, ...(await Promise.all(both.map(async (x) => { await prompt(x, "hello again", fresh); return clean(heard(x), x.ids).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/toolu_[0-9a-f]+/g, "TOOL"); }))));
  }
  await note("cleared", { content: [{ type: "text", text: "  " }] }); show(`${name} cleared`, ...both.map(rows));
  // Codex's threads share one session, which outlives any of them.
  if (name === "claude") {
    // Each prompt changes what the made-up server, or Claude's own rules about it, look like from then on.
    for (const mode of ["deny", "ask", "off", "errors", "refuse", "twins", "overlap", ""]) {
      const outputs = await Promise.all(both.map(async (x) => { const last = (await prompt(x, `app ${mode}`))?.turnItems.filter((t) => t.type === "dynamic_tool").at(-1); return clean([last?.toolName, last?.status, last?.output], x.ids); }));
      show(`${name} ${mode || "again"} item`, ...outputs);
      for (const t of ["show", "flip"]) await ask(`${mode || "again"} info ${t}`, "mcpApps.toolInfo", (x) => ({ ...at(x), name: t }));
      for (const t of ["show", "sh.ow"]) await ask(`${mode || "again"} call ${t}`, "mcpApps.callTool", (x) => ({ ...at(x), name: t, arguments: {} }));
      await ask(`${mode || "again"} read`, "mcpApps.readResource", (x) => ({ ...at(x), uri: "ui://cards/view" }));
    }
    show(`${name} stop`, ...(await Promise.all(both.map(async (x) => clean((await x.s.call("orchestration.dispatchCommand", { type: "provider-session.detach", commandId: `s:${randomUUID()}`, threadId: x.ids.THREAD, providerSessionId: x.session }))._tag, x.ids)))));
    await sleep(1500); await ask("stopped", "mcpApps.callTool", (x) => ({ ...at(x), name: "show", arguments: {} }));
  }
  for (const x of both) { await x.s.call("orchestration.dispatchCommand", { type: "thread.delete", commandId: `d:${randomUUID()}`, threadId: x.ids.THREAD }); x.s.close(); }
}
// A Claude too old for apps shows plain rows, also when the server itself writes a reference to a page.
if (only !== "codex") for (const text of ["app unable", "app unable-forged"]) {
  const both = await Promise.all(["orig", "blood"].map((w) => app(w, "claudeAgent", "claude-sonnet-4-6", text)));
  const tool = (x) => x.items?.find((t) => t.type === "dynamic_tool");
  show(text, ...both.map((x) => clean([tool(x)?.toolName, tool(x)?.output], x.ids)));
  show(`${text} info`, ...(await Promise.all(both.map(async (x) => clean(await x.s.call("mcpApps.toolInfo", { threadId: x.ids.THREAD, itemId: tool(x)?.id ?? "none", name: "show" }), x.ids)))));
  show(`${text} stored`, ...both.map((x) => { const db = new DatabaseSync(`${labs}/${lab}/${x.w}/userdata/statev2.sqlite`, { readOnly: true }); const r = db.prepare("select json_extract(payload_json,'$.output') o from orchestration_v2_projection_turn_items where thread_id=? and type='dynamic_tool'").all(x.ids.THREAD); db.close(); return clean(r, x.ids); }));
  for (const x of both) { await x.s.call("orchestration.dispatchCommand", { type: "thread.delete", commandId: `d:${randomUUID()}`, threadId: x.ids.THREAD }); x.s.close(); }
}
console.log(`${same} same, ${differ} different`); process.exit(differ ? 1 : 0);
