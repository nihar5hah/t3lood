// Compares how both lab servers speak HTTP and WebSocket, byte by byte: node harness/front.mjs LAB
import net from "node:net";
import zlib from "node:zlib";
import { randomBytes } from "node:crypto";

import { session } from "./t3.mjs";

const lab = process.argv[2];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(side) {
  const { base, cookie } = await session(lab, side), port = Number(new URL(base).port), log = [];
  const H = `Host: 127.0.0.1:${port}\r\n`, J = "Content-Type: application/json\r\n", P = "/api/auth/browser-session";
  // Framing is each server's own choice, so the length and the chunked marks are left out.
  const show = (raw) => {
    const at = raw.indexOf("\r\n\r\n"), head = raw.subarray(0, at < 0 ? raw.length : at).toString("latin1").split("\r\n");
    const lines = head.slice(1).map((l) => l.replace(/^[^:]+/, (m) => m.toLowerCase())).filter((l) => !/^(date|content-length|transfer-encoding|keep-alive):/.test(l)).sort();
    let body = at < 0 ? Buffer.alloc(0) : raw.subarray(at + 4);
    if (/transfer-encoding: chunked/i.test(head.join("\n"))) { const parts = []; for (let i = 0; ;) { const e = body.indexOf("\r\n", i), n = parseInt(body.subarray(i, e), 16); if (!n) break; parts.push(body.subarray(e + 2, e + 2 + n)); i = e + n + 4; } body = Buffer.concat(parts); }
    const coding = lines.find((l) => l.startsWith("content-encoding"))?.slice(18);
    if (body.length && coding) body = { gzip: zlib.gunzipSync, zstd: zlib.zstdDecompressSync, deflate: zlib.inflateSync }[coding](body);
    return [head[0].replace("Payload Too Large", "Content Too Large"), ...lines, `> ${body.length} ${body.subarray(0, 250).toString("latin1").replace(/"traceId":"\w+"/, "T").replace(/[0-9a-f-]{36}/g, "UUID").replace(/t3_session_\w+/, "COOKIE")}`].join("\n    ").replaceAll(String(port), "PORT");
  };
  const go = (name, parts, ms = 700) => new Promise((done) => {
    const s = net.connect(port, "127.0.0.1"), got = []; let over = false;
    const end = () => { if (over) return; over = true; s.destroy(); log.push([name, show(Buffer.concat(got))]); done(); };
    s.on("data", (d) => got.push(d)); s.on("close", end); s.on("error", end); setTimeout(end, ms);
    (async () => { for (const p of [parts].flat()) { s.write(p); await pause(20); } })();
  });
  const post = (h, b) => [`POST ${P} HTTP/1.1\r\n${H}${J}${h}Content-Length: ${b.length}\r\n\r\n`, b];
  const cred = JSON.stringify({ credential: "NOPE" }), big = JSON.stringify({ credential: "x".repeat(2e6) });
  const chunked = `POST ${P} HTTP/1.1\r\n${H}${J}Transfer-Encoding: chunked\r\n\r\n`;
  await go("chunked", [chunked, `5\r\n${cred.slice(0, 5)}\r\n1`, `${(cred.length - 5).toString(16).slice(1)}\r\n${cred.slice(5)}\r\n0\r\n`, "\r\n"].flatMap((x) => x.startsWith?.("5\r\n") && (cred.length - 5).toString(16).length === 1 ? [x.slice(0, -1)] : [x]));
  await go("bad chunk", [chunked, "zz\r\nabc\r\n0\r\n\r\n"]);
  await go("identity", post("Content-Encoding: identity\r\n", cred));
  await go("gzip where the original takes none", post("Content-Encoding: gzip\r\n", zlib.gzipSync(cred)));
  const traces = JSON.stringify({ resourceSpans: [] });
  for (const [n, b] of [["gzip", zlib.gzipSync(traces)], ["deflate", zlib.deflateSync(traces)], ["identity", traces], ["br", zlib.brotliCompressSync(traces)]]) await go(`traces ${n}`, [`POST /api/observability/v1/traces HTTP/1.1\r\n${H}${J}Cookie: ${cookie}\r\nContent-Encoding: ${n}\r\nContent-Length: ${b.length}\r\n\r\n`, b]);
  await go("2 MB", post("", big));
  await go("no host", "GET /api/auth/session HTTP/1.1\r\n\r\n");
  await go("HTTP/1.0", "GET /favicon.ico HTTP/1.0\r\n\r\n");
  await go("junk", "GARBAGE\r\n\r\n");
  await go("unknown method", `FOO / HTTP/1.1\r\n${H}\r\n`);
  for (const p of ["/../../etc/passwd", "/%2e%2e/%2e%2e/etc/passwd", "/assets/..%2f..%2fpackage.json", "/a%00b", "/.vite/manifest.json", "/assets", "/..x/y", "/epub-preview.html", "//index.html"]) await go(`GET ${p}`, `GET ${p} HTTP/1.1\r\n${H}\r\n`);
  const js = (await (await fetch(base)).text()).match(/src="(\/assets\/[^"]+\.js)"/)[1];
  for (const e of ["gzip", "deflate", "zstd", "gzip;q=0.5, zstd;q=0", "*", "gzip;q=9", "identity"]) for (const p of ["/", js, "/favicon-16x16.png"]) await go(`${p} as ${e}`, `GET ${p} HTTP/1.1\r\n${H}Accept-Encoding: ${e}\r\n\r\n`);
  await go("HEAD, compressed", `HEAD ${js} HTTP/1.1\r\n${H}Accept-Encoding: gzip\r\n\r\n`);
  await go("HEAD", `HEAD / HTTP/1.1\r\n${H}\r\n`);
  await go("HEAD session", `HEAD /api/auth/session HTTP/1.1\r\n${H}\r\n`);
  await go("range", `GET ${js} HTTP/1.1\r\n${H}Range: bytes=0-9\r\n\r\n`);
  const A = "/favicon-16x16.png", r = await fetch(base + A), tag = r.headers.get("etag"), when = r.headers.get("last-modified");
  for (const h of [`If-None-Match: ${tag}`, `If-None-Match: "zz", ${tag.slice(2)}`, "If-None-Match: *", `If-None-Match: "x"\r\nIf-Modified-Since: ${when}`, `If-Modified-Since: ${when}`, "If-Modified-Since: Tue, 01 Jan 2019 00:00:00 GMT", "If-Modified-Since: soon"]) await go(h.replace("\r\n", ", "), `GET ${A} HTTP/1.1\r\n${H}${h}\r\n\r\n`);
  await go("/ws without a protocol", `GET /ws HTTP/1.1\r\n${H}\r\n`);
  await go("/ws signed out", `GET /ws?orchestrationProtocol=2 HTTP/1.1\r\n${H}\r\n`);
  await go("/ws without an upgrade", `GET /ws?orchestrationProtocol=2 HTTP/1.1\r\n${H}Cookie: ${cookie}\r\n\r\n`);
  await go("two requests in one write", `GET /api/auth/session HTTP/1.1\r\n${H}\r\nGET /nothing HTTP/1.1\r\n${H}Connection: close\r\n\r\n`);

  // WebSocket frames
  const socket = async (query) => {
    const s = net.connect(port, "127.0.0.1"), frames = []; let buf = Buffer.alloc(0), up = false, closed = false;
    s.on("close", () => (closed = true)); s.on("error", () => {});
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      if (!up) { const i = buf.indexOf("\r\n\r\n"); if (i < 0) return; up = true; buf = buf.subarray(i + 4); }
      for (;;) {
        if (buf.length < 2) return; let n = buf[1] & 127, at = 2;
        if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; }
        if (buf.length < at + n) return; frames.push([buf[0], buf.subarray(at, at + n)]); buf = buf.subarray(at + n);
      }
    });
    s.write(`GET /ws?orchestrationProtocol=2${query} HTTP/1.1\r\n${H}Cookie: ${cookie}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\n\r\n`);
    const send = (op, text, fin = true) => { const b = Buffer.from(text), m = randomBytes(4), h = b.length < 126 ? Buffer.from([op | (fin ? 128 : 0), b.length | 128]) : Buffer.from([op | (fin ? 128 : 0), 254, b.length >> 8, b.length & 255]); s.write(Buffer.concat([h, m, Buffer.from(b.map((x, i) => x ^ m[i & 3]))])); };
    await pause(200);
    return { send, frames, end: () => s.destroy(), closed: () => closed };
  };
  const seen = (w) => w.frames.map(([op, b]) => `${op.toString(16)}:${b.subarray(0, 90).toString()}`).join(" | ") + (w.closed() ? " | closed" : "");
  let w = await socket(""); w.send(9, "hey"); await pause(150); log.push(["protocol ping", seen(w)]);
  w.frames.length = 0; w.send(1, '{"_tag":"Pi', false); w.send(9, "mid"); w.send(0, 'ng"}'); await pause(150); log.push(["message in two frames around a ping", seen(w)]);
  w.frames.length = 0; w.send(8, Buffer.from([3, 232])); await pause(200); log.push(["close", seen(w)]); w.end();
  w = await socket("&frameParts=1"); w.send(1, JSON.stringify({ _tag: "Request", id: "1", tag: "server.getConfig", payload: {}, headers: [] })); await pause(4000);
  // Contents differ between the servers, so only the cutting is compared.
  const parts = w.frames.filter(([op]) => op === 0x81).map(([, b]) => b), last = parts.findIndex((p) => p[0] !== 0x1e), first = parts.slice(0, last + 1);
  let kind; try { kind = JSON.parse(Buffer.concat(first.map((p) => (p[0] === 0x1e ? p.subarray(1) : p))))._tag; } catch (e) { kind = `${e.message} after ${parts.length}`; }
  log.push(["frame parts", `${parts.every((p) => p.length <= 48 * 1024)} ${first.slice(0, -1).every((p) => p.length > 48 * 1024 - 4)} ${kind}`]);
  w.frames.length = 0; await pause(21000); log.push(["a quiet socket's heartbeat", seen(w)]); w.end();
  return log;
}

const [a, b] = await Promise.all([run("orig"), run("blood")]);
let off = 0;
a.forEach(([name, text], i) => { if (text !== b[i]?.[1]) { off++; console.log(`x ${name}\n  orig  ${text}\n  blood ${b[i]?.[1]}`); } });
console.log(`${a.length - off} same, ${off} different`);
process.exit(off ? 1 : 0);
