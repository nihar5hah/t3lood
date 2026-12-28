// How a tool's question to the person goes to the client and back (`pull_request_create` in a repository with push hooks):
//   node harness/elicit.mjs LAB orig|blood
// Prints the raw answers: without sessions (asked, declined, accepted),
// then sessions: one declines, one accepts, one cancels its call, one takes only pages, one cannot ask. A client that cannot ask pushes without the hooks, so those come last.
import { open } from "./tools.mjs"; import { labs } from "./t3.mjs"; import { writeFileSync, chmodSync, mkdirSync, existsSync } from "node:fs"; import { execFileSync } from "node:child_process";
const x = await open(process.argv[2], process.argv[3]); setTimeout(() => { console.log("TIMEOUT"); process.exit(1); }, 100000).unref();
const r = await x.repo("hooks"), L = `${labs}/${process.argv[2]}`;
const env = { ...process.env, PATH: `${L}/bin:${process.env.PATH}`, HOME: `${L}/home` }, g = (...a) => execFileSync("git", a, { cwd: r.root, env, encoding: "utf8", timeout: 20000 });
mkdirSync(`${L}/remotes/acme`, { recursive: true }); if (!existsSync(`${L}/remotes/acme/widgets.git`)) execFileSync("git", ["init", "-q", "--bare", "-b", "main", `${L}/remotes/acme/widgets.git`]);
g("remote", "add", "origin", "git@github.com:acme/widgets.git"); g("push", "-q", "-f", "-u", "origin", "main");
g("checkout", "-q", "-b", `feat-${Date.now()}`); g("-c", "user.name=L", "-c", "user.email=l@l.invalid", "commit", "-q", "--allow-empty", "-m", "feat");
writeFileSync(`${r.root}/.git/hooks/pre-push`, "#!/bin/sh\nexit 0\n"); chmodSync(`${r.root}/.git/hooks/pre-push`, 0o755);
const a = await x.agent("A", { projectId: r.id, runtimeMode: "approval-required" });
const M = "io.modelcontextprotocol/", H = { ...a.headers, "content-type": "application/json", accept: "application/json, text/event-stream" };
const args = { title: "T", body: "B" };
const raw = async (h, body, show = true) => { const q = await fetch(a.url, { method: "POST", headers: { ...H, ...h }, body: JSON.stringify(body) }), t = await q.text(); if (show) console.log(q.status, q.headers.get("content-type"), t.slice(0, 1800)); return [q, t]; };
const call = (cap, more = {}) => raw({ "mcp-method": "tools/call", "mcp-name": "pull_request_create", "mcp-protocol-version": "2026-07-28" }, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "pull_request_create", arguments: args, ...more, _meta: { [`${M}protocolVersion`]: "2026-07-28", [`${M}clientCapabilities`]: cap, [`${M}clientInfo`]: { name: "x", version: "1" } } } });
const [, t] = await call({ elicitation: { form: {} } }); let st; try { st = JSON.parse(t).result.requestState; } catch {}
if (st) { await call({ elicitation: {} }, { inputResponses: { "push-hooks": { action: "decline" } }, requestState: st }); const [, t2] = await call({ elicitation: {} }); await call({ elicitation: {} }, { inputResponses: { "push-hooks": { action: "accept" } }, requestState: JSON.parse(t2).result.requestState }); }
// a session
for (const cap of [{ elicitation: {} }, { elicitation: { form: {} } }, { elicitation: { form: {}, url: {} }, sampling: {} }, { elicitation: { url: {} } }, {}]) {
const [i] = await raw({ "mcp-protocol-version": "2025-06-18" }, { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: cap, clientInfo: { name: "x", version: "1" } } }, false);
const sh = { "mcp-protocol-version": "2025-06-18", "mcp-session-id": i.headers.get("mcp-session-id") };
const q = await fetch(a.url, { method: "POST", headers: { ...H, ...sh }, body: JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "pull_request_create", arguments: args } }) });
console.log("SESSION", q.status, Object.fromEntries([...q.headers].filter(([k]) => /content|mcp|cache|transfer/.test(k)))); const rd = q.body.getReader(), dec = new TextDecoder();
for (;;) { const { done, value } = await rd.read(); if (done) break; const s = dec.decode(value); console.log("<<", JSON.stringify(s).slice(0, 1500)); const m = s.split("\n").find((l) => l.startsWith("data:")); if (m && m.includes("elicitation/create") && cap.sampling) await raw(sh, { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 5 } }); else if (m && m.includes("elicitation/create")) await raw(sh, { jsonrpc: "2.0", id: JSON.parse(m.slice(5)).id, result: { action: cap.elicitation.form ? "accept" : "decline" } }); }
}
await call({}); await call({ elicitation: { url: {} } });
await x.close(); process.exit(0);
