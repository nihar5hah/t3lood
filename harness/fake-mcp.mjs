// Made-up MCP servers for the labs; nothing leaves this machine.
//   node harness/fake-mcp.mjs                      one over stdio, with a tool that shows its arguments and environment
//   const m = await serve({ expires: 3600 })       one over HTTP that asks for an OAuth sign-in: m.url, m.approve(url), m.asked, m.close()
// `opts` can be changed while it runs: open (no sign-in), lost (no metadata), register: false, expires, rotate, refuse (token endpoint error),
// old/events (greets with an old version, or in an event stream), issuer/token (other addresses in the metadata), basic (only client_secret_basic), clients ({id: secret}), strict (refuses every token).
import { createServer } from "node:http"; import { createHash, randomUUID } from "node:crypto"; import { createInterface } from "node:readline"; import { fileURLToPath } from "node:url";
const answer = (m, tools) => m.method === "initialize" ? { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1", icons: [{ src: "data:image/png;base64,iVBORw0KGgo=", mimeType: "image/png" }] } } : m.method === "tools/list" ? { tools } : { content: [{ type: "text", text: "ok" }] };
const tools = [{ name: "hello", inputSchema: { type: "object" } }];
if (process.argv[1] === fileURLToPath(import.meta.url)) createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l); if (m.id === undefined) return;
  console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: m.method === "tools/call" ? { content: [{ type: "text", text: JSON.stringify({ args: process.argv.slice(2), env: process.env.FAKE_VALUE ?? null }) }] } : answer(m, tools) }));
});
export async function serve(opts = {}) {
  const asked = [], open = new Set(), codes = new Map(), good = new Map(), renew = new Map(); let base, n = 0;
  const server = createServer(async (q, a) => {
    let body = ""; for await (const c of q) body += c;
    const url = new URL(q.url, base), json = (status, v, headers = {}) => { a.writeHead(status, { "content-type": "application/json", ...headers }); a.end(JSON.stringify(v)); };
    asked.push({ method: q.method, path: q.url, headers: q.headers, body });
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) return opts.lost || opts.open ? json(404, {}) : json(200, { resource: `${base}/mcp`, authorization_servers: [opts.issuer ?? base], scopes_supported: ["read", "write"] });
    if (url.pathname.startsWith("/.well-known/oauth-authorization-server")) return opts.lost || opts.open ? json(404, {}) : json(200, { issuer: opts.issuer ?? base, authorization_endpoint: `${base}/authorize`, token_endpoint: opts.token ?? `${base}/token`, ...(opts.register === false ? {} : { registration_endpoint: `${base}/register` }), code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: opts.basic ? ["client_secret_basic"] : ["none", "client_secret_post"] });
    if (url.pathname === "/register") return opts.refuseClient ? json(400, { error: "invalid_client_metadata" }) : json(201, { client_id: `client-${++n}`, ...(opts.issue ? { client_secret: "issued" } : {}) });
    if (url.pathname === "/token") {
      const f = new URLSearchParams(body), basic = q.headers.authorization?.startsWith("Basic ") ? Buffer.from(q.headers.authorization.slice(6), "base64").toString().split(":").map(decodeURIComponent) : [];
      if (opts.refuse) return json(opts.refuseStatus ?? 400, { error: opts.refuse });
      if (opts.clients && opts.clients[f.get("client_id") ?? basic[0]] !== (f.get("client_secret") ?? basic[1])) return json(401, { error: "invalid_client" });
      if (f.get("grant_type") === "authorization_code") { const c = codes.get(f.get("code")); if (!c || c.challenge !== createHash("sha256").update(f.get("code_verifier")).digest("base64url") || c.redirect !== f.get("redirect_uri")) return json(400, { error: "invalid_grant" }); codes.delete(f.get("code")); }
      else if (!renew.has(f.get("refresh_token"))) return json(400, { error: "invalid_grant" });
      const access = `access-${++n}`, refresh = f.get("grant_type") === "refresh_token" && !opts.rotate ? undefined : `refresh-${n}`;
      if (!opts.keep) good.clear(); good.set(access, 1); if (refresh) { renew.clear(); renew.set(refresh, 1); }
      return json(200, { access_token: access, token_type: "Bearer", ...(opts.expires ? { expires_in: opts.expires } : {}), ...(refresh && opts.forever !== true ? { refresh_token: refresh } : {}) });
    }
    if (url.pathname !== "/mcp") return json(404, {});
    if (!opts.open && (opts.strict || !good.has(q.headers.authorization?.slice(7)))) return json(401, { error: "invalid_token" }, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
    const stream = () => { a.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": q.headers["mcp-session-id"] ?? "" }); open.add(a); a.on("close", () => open.delete(a)); return (v) => a.write(`data: ${JSON.stringify(v)}\n\n`); };
    if (q.method === "GET") { const send = stream(); send({ method: "hello" }); return; }
    if (q.method === "DELETE") return a.writeHead(opts.keepSessions ? 405 : 204).end();
    let m; try { m = JSON.parse(body); } catch { return json(400, { error: "not JSON" }); }
    if (m.method === "initialize" || m.method === "server/discover") { const id = randomUUID(); if (opts.old) m.params = {}; if (opts.events) { a.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": id }); return a.end(`data: {"jsonrpc":"2.0","method":"notifications/x"}\n\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result: answer(m) })}\n\n`); } return json(200, { jsonrpc: "2.0", id: m.id, result: answer(m) }, { "mcp-session-id": id, "x-other": "kept out" }); }
    if (m.method === "echo") { const { host, connection, authorization, ...h } = q.headers; for (const k of ["user-agent", "accept-language", "accept-encoding", "sec-fetch-mode", "content-length"]) delete h[k]; return json(200, { method: q.method, headers: Object.fromEntries(Object.entries(h).sort()), authorized: authorization?.startsWith("Bearer access-"), body }); }
    if (m.method === "redirect") return a.writeHead(302, { location: `${base}/elsewhere` }).end();
    if (m.method === "accepted") return a.writeHead(202).end();
    if (m.method === "nothing") return a.writeHead(204, { "mcp-extra": "yes" }).end();
    if (m.method === "bare") { a.writeHead(200); return a.end("raw"); }
    if (m.method === "boom") return json(500, { jsonrpc: "2.0", id: m.id, error: { code: -1, message: "boom" } });
    if (m.method === "cut") { stream()({ method: "one" }); return setTimeout(() => a.destroy(), 100); }
    if (m.method === "slow") { const send = stream(); send({ method: "one" }); return; }
    if (m.method === "hang") { open.add(a); a.on("close", () => open.delete(a)); return; }
    if (m.id === undefined) return a.writeHead(202).end();
    const send = stream(); send({ jsonrpc: "2.0", method: "notifications/progress" }); setTimeout(() => { send({ jsonrpc: "2.0", id: m.id, result: answer(m, tools) }); a.end(); }, 150);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${server.address().port}`;
  // What the browser would be sent to once the user approved the page at `url`.
  const approve = (at, over = {}) => { const p = new URL(at).searchParams, code = `code-${++n}`; codes.set(code, { challenge: p.get("code_challenge"), redirect: p.get("redirect_uri") }); return `${p.get("redirect_uri")}?${new URLSearchParams({ code, state: p.get("state"), ...over })}`; };
  return { base, url: `${base}/mcp`, opts, asked, open, good, renew, approve, revoke: () => good.clear(), close: () => { server.closeAllConnections(); server.close(); } };
}
