// Calls T3 Code's own agent tools the way an agent in a thread does.
//   node harness/tool.mjs LAB orig|blood|diff TOOL '{"json":1}'     one tool call: its whole result
//   node harness/tool.mjs LAB orig|blood list [NAME]                the tools listed, or one whole definition
//   node harness/tool.mjs LAB orig|blood rpc METHOD '{"json":1}'    any MCP method
// The first call starts a thread ("hello") with the fake Claude, which writes down the address and token it was given.
// As a library: const a = await agent("LAB", "blood"); await a.tool(name, args); a.thread
import { connect, labs } from "./t3.mjs"; import { existsSync, readFileSync, statSync } from "node:fs"; import { randomUUID } from "node:crypto"; import { fileURLToPath } from "node:url";
export async function agent(lab, which) {
  const port = readFileSync(`${labs}/${lab}/${which}.port`, "utf8").trim(), file = `${labs}/${lab}/agent.${port}.json`, kept = `${labs}/${lab}/${which}.pid`;
  // Kept, because another thread of the lab that starts working writes its own over the file.
  let sid, t3;
  const post = async (method, params) => {
    t3 ??= JSON.parse(readFileSync(file, "utf8"));
    const res = await fetch(t3.url, { method: "POST", headers: { ...t3.headers, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(sid ? { "mcp-session-id": sid } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    sid ??= res.headers.get("mcp-session-id") ?? undefined; const text = await res.text(); if (res.status === 401) return { status: 401 };
    const data = text.startsWith("{") ? text : text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("");
    const m = data ? JSON.parse(data) : {}; return m.result ?? m;
  };
  const init = () => post("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "harness", version: "1" } });
  // A token dies with its server, and an idle session is closed: then a new thread gets a new one.
  if (!existsSync(file) || (await init()).status === 401) {
    const before = existsSync(file) ? statSync(file).mtimeMs : 0, s = await connect(lab, which);
    let project; const w = s.stream("orchestration.subscribeShell", {}, (v) => { project ??= (v.snapshot ?? v).projects?.[0]?.id; });
    for (let i = 0; i < 50 && !project; i++) await new Promise((r) => setTimeout(r, 100));
    if (!project) throw new Error(`${which}: the lab has no project yet`);
    const r = await s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId: randomUUID(), title: "Agent", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text: process.env.T3_PROMPT ?? "hello", attachments: [] } });
    if (r._tag !== "Success") throw new Error(JSON.stringify(r));
    for (let i = 0; i < 100 && !(existsSync(file) && statSync(file).mtimeMs > before); i++) await new Promise((r) => setTimeout(r, 100));
    s.close(); t3 = sid = undefined; await init();
  }
  return { rpc: post, tool: (name, args = {}) => post("tools/call", { name, arguments: args }) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [lab, which, name, json] = process.argv.slice(2);
  for (const w of which === "diff" ? ["orig", "blood"] : [which]) {
    const a = await agent(lab, w); if (which === "diff") console.log(`--- ${w}`);
    if (name === "list") { const { tools } = await a.rpc("tools/list", {}); console.log(json ? JSON.stringify(tools.find((t) => t.name === json), null, 1) : tools.map((t) => t.name).join("\n")); }
    else if (name === "rpc") console.log(JSON.stringify(await a.rpc(json, JSON.parse(process.argv[6] ?? "{}")), null, 1));
    else console.log(JSON.stringify(await a.tool(name, JSON.parse(json ?? "{}")), null, 1));
  }
  process.exit(0);
}
