// The same raw HTTP requests to both servers of a lab: node harness/raw.mjs LAB [all]
import net from "node:net";
import { session } from "./t3.mjs";
const lab = process.argv[2], all = process.argv[3] === "all";
const ask = (base, text) => new Promise((done) => {
  const { hostname, port } = new URL(base), s = net.connect(Number(port), hostname), got = [];
  s.on("data", (d) => got.push(d)); s.on("error", () => {});
  const end = () => done(Buffer.concat(got).toString("latin1"));
  s.on("close", end); setTimeout(() => s.destroy(), 1500);
  s.write(text);
});
const servers = [await session(lab, "orig"), await session(lab, "blood")];
const form = (t) => { const at = t.indexOf("\r\n\r\n"), head = t.slice(0, at).split("\r\n"), h = {}; for (const l of head.slice(1)) { const i = l.indexOf(":"); h[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim(); }
  let body = t.slice(at + 4); if (h["transfer-encoding"] === "chunked") body = body.replace(/^[0-9a-f]+\r\n/i, "").replace(/\r\n0\r\n\r\n$/, "");
  return { status: head[0].split(" ")[1] ?? "none", type: h["content-type"] ?? "", allow: h.allow ?? "", cache: h["cache-control"] ?? "", length: h["content-length"] === "0" ? "0" : "", www: (h["www-authenticate"] ?? "").replace(/:\d+/, ""), body: body.trim().replaceAll(/[0-9a-f]{32}|t3_session_\w+|[0-9a-f]{8}-[0-9a-f-]{27}|\d{4}-\d\d-\d\dT[\d:.]+Z|localhost:\d+|127\.0\.0\.1:\d+/g, "*").slice(0, 200) }; };
const paths = ["/", "/index.html", "/nothing", "/assets/none.js", "/favicon.ico", "/manifest.webmanifest", "/sw.js", "/pair", "/settings/general", "/.well-known/t3/environment", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server", "/api/auth/session", "/api/nothing", "/api/auth/pairing-links", "/api/auth/clients", "/api/links/thread/abc", "/api/links/thread/", "/api/links/thread/%20", "/api/hooks/none", "/mcp", "/mcp/", "/ws", "/ws/voice", "/api/voice/models", "/api/project-favicon?cwd=/tmp", "/api/assets/x", "/attachments/none", "/api/device-hub/x", "/api/device-hub/x?hostId=", "/api/preview-stream/none", "/api/guest/none", "/api/observability/v1/traces", "/API/auth/session", "/api/auth/session/", "/api//auth/session", "/api/%61uth/session", "//api/auth/%73ession", "/api/auth/session;x", "/api/auth%2Fsession", "/%6dcp", "/%zz", "/api/%zz", "/a%00b", "/..%2f..%2fetc/passwd", "/a%2fb", "/a\\b", "/oauth/token", "/api/connect/link-state", "/api/connect/health", "/.well-known/t3/", "/robots.txt"];
let same = 0, off = 0;
for (const method of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "DELETE", "PATCH", "TRACE"]) for (const path of paths) for (const signed of [true, false]) {
  if (method !== "GET" && method !== "HEAD" && !signed && !path.startsWith("/mcp")) continue;
  const [a, b] = await Promise.all(servers.map(async (s) => form(await ask(s.base, `${method} ${path} HTTP/1.1\r\nHost: ${new URL(s.base).host}\r\nConnection: close\r\n${signed ? `Cookie: ${s.cookie}\r\n` : ""}${method === "POST" ? "Content-Length: 2\r\nContent-Type: application/json\r\n" : ""}\r\n${method === "POST" ? "{}" : ""}`))));
  const diff = Object.keys(a).filter((k) => a[k] !== b[k]);
  if (diff.length === 0) { same++; continue; }
  off++;
  if (all || diff.some((k) => k !== "body" || method === "GET")) console.log(`${method} ${path}${signed ? "" : " (no session)"}\n${diff.map((k) => `    ${k}: ${JSON.stringify(a[k])}\n    ${" ".repeat(k.length)}  ${JSON.stringify(b[k])}`).join("\n")}`);
}
console.log(`${same} same, ${off} different`);
