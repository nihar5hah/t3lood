// Runs `acp-mcp-bridge` and `acp-mcp-call` against a fake MCP endpoint and prints what the agent
// and the endpoint saw. Compare two programs: node harness/mcp-bridge.mjs build/t3b > a; node harness/mcp-bridge.mjs node …/bin.mjs > b
import { spawn } from "node:child_process";
import http from "node:http";

const command = process.argv.slice(2);
const seen = [];
const names = ["authorization", "content-type", "accept", "t3-tool-exposure", "mcp-session-id", "mcp-protocol-version", "mcp-method", "mcp-name"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  seen.push([req.method, Object.fromEntries(names.filter((n) => req.headers[n]).map((n) => [n, req.headers[n]])), body]);
  const m = body ? JSON.parse(body) : {};
  const json = (v, h = {}) => { res.writeHead(200, { "content-type": "application/json", ...h }); res.end(typeof v === "string" ? v : JSON.stringify(v)); };
  const ok = (result) => ({ jsonrpc: "2.0", id: m.id, result });
  if (req.method === "DELETE") { res.writeHead(204); return res.end(); }
  if (m.method === "initialize") { await sleep(150); return json(ok({ protocolVersion: "2025-06-18", capabilities: {} }), { "mcp-session-id": "sess-1" }); }
  if (m.id === undefined || m.result !== undefined) { res.writeHead(202); return res.end(); }
  const name = m.params?.name;
  if (name === "slow") { res.on("close", () => { if (!res.writableEnded) seen.push(["CLOSED", m.id]); }); await sleep(600); return json(ok({ slow: true })); }
  if (name === "sse") {
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
    res.write(`event: message\r\ndata: {"jsonrpc":"2.0","id":"srv-1","method":"ping"}\r\n\r\n: note\n\n`);
    await sleep(80);
    const text = JSON.stringify(ok({ big: "x".repeat(+m.params.arguments?.size || 10), u: "é\u2028" }));
    res.write(`data: ${text.slice(0, 20)}`); await sleep(30);
    return res.end(`${text.slice(20)}\n\ndata: {"unfinished":1}`);
  }
  if (name === "array") return json([ok({ a: 1 }), { jsonrpc: "2.0", method: "notifications/x" }]);
  if (name === "pretty") return json(JSON.stringify(ok({ a: [1, 2] }), null, 2));
  if (name === "broken") return json("not json");
  if (name === "http500") { res.writeHead(500); return res.end("no"); }
  if (name === "drop") return req.socket.destroy();
  if (name === "missing") return json({ jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "Tool 'missing' not found" } });
  if (name === "refused") return json({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "no\nway" } });
  if (name === "structured") return json(ok({ content: [{ type: "text", text: '{"a":1}' }, { type: "text", text: "more" }], structuredContent: { a: 1 }, isError: false }));
  json(ok({ echo: m.params ?? null }));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const env = { PATH: process.env.PATH, HOME: "/nonexistent", T3_ACP_MCP_ENDPOINT: `http://127.0.0.1:${server.address().port}/mcp`, T3_ACP_MCP_AUTHORIZATION: "Bearer fake", T3_ACP_MCP_TOOL_EXPOSURE: "deferred-proxy" };

async function run(title, args, input, extra = {}) {
  seen.length = 0;
  const child = spawn(command[0], [...command.slice(1), ...args], { env: { ...env, ...extra } });
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  child.stdin.on("error", () => {});
  const closed = new Promise((r) => child.on("close", r));
  for (const part of input) typeof part === "number" ? await sleep(part) : child.stdin.write(part);
  child.stdin.end();
  const code = await closed;
  await sleep(20);
  const short = (s) => s.replace(/x{100,}/g, (x) => `<${x.length} x>`).replace(/request failed: .*"\}\}/g, 'request failed: <why>"}}');
  console.log(`## ${title}\nexit ${code}\n${short(out)}${short(err)}`);
  for (const s of seen) console.log(short(JSON.stringify(s)));
}
const call = (id, name, args = {}, meta) => `${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args, ...(meta && { _meta: { "io.modelcontextprotocol/protocolVersion": meta } }) } })}\n`;
const hello = `${JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18" } })}\n${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`;

await run("handshake orders what follows", ["acp-mcp-bridge"], [hello, call(1, "echo", { a: 1 }), 400]);
await run("concurrent", ["acp-mcp-bridge"], [hello, 300, call("s", "slow"), 100, call("f", "echo")]);
await run("sse", ["acp-mcp-bridge"], [hello, 300, call(2, "sse", { size: 3_000_000 }), 300, `{"jsonrpc":"2.0","id":"srv-1","result":{}}\n`]);
await run("answers", ["acp-mcp-bridge"], [call(1, "array"), 60, call(2, "pretty"), 60, call(3, "broken"), 60, call(4, "http500"), 60, call(5, "drop"), 60, "\n", "{bad\n", 30, "[1,2]\n", "7\n", call(6, "naïve ")]);
await run("sessionless cancel", ["acp-mcp-bridge"], [call(9, "slow", {}, "2026-07-28"), 200, `{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":9}}\n`, 100, call(10, "echo", {}, "2026-07-28")]);
await run("split lines, last one unfinished", ["acp-mcp-bridge"], [call(1, "echo").slice(0, 30), 60, call(1, "echo").slice(30), 60, call(2, "echo").trimEnd()]);
await run("no endpoint", ["acp-mcp-bridge"], [], { T3_ACP_MCP_ENDPOINT: undefined });
await run("unreachable", ["acp-mcp-bridge"], [call(1, "echo")], { T3_ACP_MCP_ENDPOINT: "http://127.0.0.1:9/mcp" });
await run("call", ["acp-mcp-call", "structured", '{"b":2}'], []);
await run("call from stdin", ["acp-mcp-call", "echo", "-"], ['{"b":', '"two"}']);
await run("call over sse", ["acp-mcp-call", "sse", "{}"], []);
for (const t of ["missing", "refused", "http500"]) await run(`call ${t}`, ["acp-mcp-call", t, "{}"], []);
await run("call without arguments", ["acp-mcp-call", "echo"], []);
await run("call with bad JSON", ["acp-mcp-call", "echo", "{"], []);
await run("call with a list", ["acp-mcp-call", "echo", "[]"], []);
server.close();
