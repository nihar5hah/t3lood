// Calls one of T3's own tools over its MCP server in a session, the way an agent's CLI does (fake-claude, fake-codex).
// `asked(message, schema)` answers the tool's questions with `{ action, content? }`; without it the client cannot ask.
export async function t3tool({ url, headers }, name, args, asked) {
  let sid;
  const post = async (body) => {
    const r = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(sid ? { "mcp-session-id": sid } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", ...body }) });
    sid ??= r.headers.get("mcp-session-id"); return r;
  };
  await (await post({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: asked ? { elicitation: {} } : {}, clientInfo: { name: "fake", version: "1" } } })).text();
  await (await post({ method: "notifications/initialized" })).text();
  const r = await post({ id: 2, method: "tools/call", params: { name, arguments: args } }), dec = new TextDecoder();
  let text = "", at;
  const line = async (l) => {
    const m = JSON.parse(l.replace(/^data: ?/, ""));
    if (m.method === "elicitation/create") { const answer = await asked(m.params.message, m.params.requestedSchema); await (await post({ id: m.id, result: answer })).text(); return; }
    if (m.id === 2) return m.result ?? { isError: true, content: [{ type: "text", text: m.error.message }] };
  };
  if (/json/.test(r.headers.get("content-type"))) return line(await r.text());
  for await (const part of r.body) { text += dec.decode(part, { stream: true }); while ((at = text.indexOf("\n")) >= 0) { const l = text.slice(0, at).trim(); text = text.slice(at + 1); if (l.startsWith("data:") && l.length > 6) { const got = await line(l); if (got) return got; } } }
}
