// Recording proxy: node record.mjs LISTEN UPSTREAM OUT.jsonl. Logs every HTTP exchange and socket frame.
import http from "node:http"; import net from "node:net"; import fs from "node:fs";
const [listen, upstream, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const log = fs.createWriteStream(out, { flags: "a" }); const t0 = Date.now();
const put = (o) => log.write(JSON.stringify({ t: Date.now() - t0, ...o }) + "\n");
const secret = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, /cookie|authorization/i.test(k) ? "<redacted>" : v]));
const server = http.createServer((req, res) => {
  const body = []; req.on("data", (c) => body.push(c)).on("end", () => {
    const up = http.request({ port: upstream, host: "127.0.0.1", method: req.method, path: req.url, headers: { ...req.headers, "accept-encoding": "identity" } }, (r) => {
      const got = []; r.on("data", (c) => got.push(c)).on("end", () => {
        const text = Buffer.concat(got); res.writeHead(r.statusCode, r.headers); res.end(text);
        if (!req.url.startsWith("/assets/")) put({ http: `${req.method} ${req.url}`, status: r.statusCode, reqHeaders: secret(req.headers), resHeaders: secret(r.headers), req: Buffer.concat(body).toString().slice(0, 20000), res: /json/.test(r.headers["content-type"] ?? "") ? text.toString().slice(0, 400000) : `<${text.length} bytes>` });
      });
    }); up.on("error", () => res.destroy()); up.end(Buffer.concat(body));
  });
});
// Decodes frames for the log only; the bytes themselves pass straight through.
const tap = (dir, id) => { let buf = Buffer.alloc(0), parts = [];
  return (chunk) => { buf = Buffer.concat([buf, chunk]);
    for (;;) { if (buf.length < 2) return; const op = buf[0] & 15, fin = buf[0] & 128, masked = buf[1] & 128; let len = buf[1] & 127, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      const key = masked ? buf.subarray(at, at + 4) : null; if (masked) at += 4; if (buf.length < at + len) return;
      const p = Buffer.from(buf.subarray(at, at + len)); if (key) for (let i = 0; i < len; i++) p[i] ^= key[i & 3]; buf = buf.subarray(at + len);
      if (op === 8) { put({ ws: id, dir, close: true }); continue; } if (op > 2) continue; parts.push(p); if (fin) { put({ ws: id, dir, text: Buffer.concat(parts).toString() }); parts = []; } } }; };
let ids = 0;
server.on("upgrade", (req, sock, head) => { const id = ++ids; const up = net.connect(upstream, "127.0.0.1", () => {
    const h = Object.entries(req.headers).filter(([k]) => k !== "sec-websocket-extensions").map(([k, v]) => `${k}: ${v}`).join("\r\n");
    up.write(`GET ${req.url} HTTP/1.1\r\n${h}\r\n\r\n`); if (head.length) up.write(head);
    put({ ws: id, open: req.url.replace(/(wsTicket=)[^&]+/, "$1<redacted>") });
    let started = false, pre = Buffer.alloc(0); const s2c = tap("s>c", id), c2s = tap("c>s", id);
    up.on("data", (c) => { if (started) s2c(c); else { pre = Buffer.concat([pre, c]); const e = pre.indexOf("\r\n\r\n"); if (e >= 0) { started = true; put({ ws: id, upgrade: pre.subarray(0, e).toString().split("\r\n")[0] }); if (pre.length > e + 4) s2c(pre.subarray(e + 4)); } } sock.write(c); });
    sock.on("data", (c) => { c2s(c); up.write(c); }); });
  for (const [a, b] of [[up, sock], [sock, up]]) { a.on("close", () => b.destroy()); a.on("error", () => b.destroy()); } });
server.listen(listen, "127.0.0.1");
