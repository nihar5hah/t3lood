// The labs' internet. Both servers of a lab send every request that leaves this machine here instead, as plain HTTP:
// the original through net-hook.mjs, Blood through T3_LAB_NET (src/web.blood). Nothing real is ever reached.
//   node harness/net.mjs LABDIR     started by lab.sh; writes LABDIR/net.orig.port and net.blood.port
// A site is a file harness/net/NAME.mjs: export default { hosts: ["api.github.com"], async handle(req, state) { return { status, headers, body } } }
//   req = { side, host, method, path, query (URLSearchParams), headers, body (string), json() }; state is an object kept per side.
//   { status, headers, open(res) } leaves the answer open: the site writes to res and ends it (event streams); { drop: true } hangs up without one.
//   { stream(res) { ... } } instead writes the answer itself, to Node's response: slowly, or not to its end.
//   A site may also have upgrade(req, socket, head, state) for WebSockets.
//   Several sites may share a host: the first that answers with something other than a 404 wins.
//   hosts may hold "*.example.com". Return an object as body and it is sent as JSON. No site or no answer: 404.
// Every exchange is logged in LABDIR/net.orig.jsonl and net.blood.jsonl, so what both servers ask for can be compared.
import http from "node:http"; import { readdirSync, writeFileSync, appendFileSync, rmSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const lab = process.argv[2], here = join(dirname(fileURLToPath(import.meta.url)), "net"), sites = [];
for (const f of readdirSync(here)) if (f.endsWith(".mjs")) sites.push((await import(join(here, f))).default);
const fits = (rule, host) => rule === host || (rule.startsWith("*.") && host.endsWith(rule.slice(1)));
for (const side of ["orig", "blood"]) {
  const state = {}, log = join(lab, `net.${side}.jsonl`); rmSync(log, { force: true });
  http.createServer((q, s) => {
    const parts = []; q.on("data", (d) => parts.push(d)); q.on("end", async () => {
      const host = String(q.headers["x-lab-host"] ?? q.headers.host ?? "").replace(/:443$|:80$/, ""), url = new URL(q.url, `http://${host}`), body = Buffer.concat(parts);
      const { "x-lab-host": _, ...headers } = q.headers, req = { side, host, method: q.method, path: url.pathname, query: url.searchParams, headers: { ...headers, host }, body: body.toString("utf8"), bytes: body, json: () => JSON.parse(body.toString("utf8")) };
      let r; try { for (const x of sites) if ((r?.status ?? 404) === 404 && !r?.stream && x.hosts.some((h) => fits(h, host))) { const own = await x.handle(req, state); if (own && !(r && own.status === 404)) r = { status: 200, ...own }; } } catch (e) { r = { status: 599, body: { fake: String(e.stack) } }; }
      r ??= { status: 404, body: { message: "Not Found" } };
      if (r.drop) return q.socket.destroy();
      if (typeof r.open === "function") { appendFileSync(log, JSON.stringify({ at: Date.now(), method: q.method, host, path: q.url, headers, body: "", status: r.status ?? 200 }) + "\n"); s.writeHead(r.status ?? 200, r.headers); s.flushHeaders(); return r.open(s); }
      const out = Buffer.isBuffer(r.body) || typeof r.body === "string" ? r.body : r.body === undefined ? "" : JSON.stringify(r.body);
      appendFileSync(log, JSON.stringify({ at: Date.now(), method: q.method, host, path: q.url, headers, body: body.toString("utf8").slice(0, 20000), ...(/proto|octet/.test(headers["content-type"] ?? "") ? { b64: body.toString("base64") } : {}), status: r.status ?? 200 }) + "\n");
      if (r.stream) return r.stream(s);
      s.writeHead(r.status ?? 200, { "content-type": typeof r.body === "object" && !Buffer.isBuffer(r.body) ? "application/json; charset=utf-8" : "text/plain", ...([204, 304].includes(r.status) ? {} : { "content-length": Buffer.byteLength(out) }), ...r.headers }); s.end(out);
    });
  }).on("upgrade", (q, socket, head) => {
    const host = String(q.headers["x-lab-host"] ?? q.headers.host ?? "").replace(/:443$|:80$/, ""), url = new URL(q.url, `http://${host}`), site = sites.find((x) => x.upgrade && x.hosts.some((h) => fits(h, host)));
    appendFileSync(log, JSON.stringify({ at: Date.now(), method: "UPGRADE", host, path: q.url, headers: q.headers, status: site ? 101 : 404 }) + "\n");
    site ? site.upgrade({ side, host, path: url.pathname, query: url.searchParams, headers: q.headers, key: q.headers["sec-websocket-key"] }, socket, head, state) : socket.end("HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n");
  }).listen(0, "127.0.0.1", function () { writeFileSync(join(lab, `net.${side}.port`), String(this.address().port)); });
}
