// The socket itself, on both servers: node harness/sockets.mjs LAB [orig|blood]
// Many at once, compressed messages, pings, fragments, a proper close, and requests sent with the upgrade.
import net from "node:net";
import { createInflateRaw, deflateRawSync } from "node:zlib";
import { connect, labs, session } from "./t3.mjs";
const lab = process.argv[2];
const mask = (op, data, { fin = true, rsv = 0, masked = true } = {}) => {
  const p = Buffer.from(data), len = p.length < 126 ? Buffer.from([p.length]) : p.length < 65536 ? Buffer.from([126, p.length >> 8, p.length & 255]) : (() => { const b = Buffer.alloc(9); b[0] = 127; b.writeBigUInt64BE(BigInt(p.length), 1); return b; })();
  if (masked) len[0] |= 128;
  const key = Buffer.from([1, 2, 3, 4]);
  return Buffer.concat([Buffer.from([(fin ? 128 : 0) | rsv | op]), len, ...(masked ? [key, p.map((b, i) => b ^ key[i & 3])] : [p])]);
};
async function raw(which, { headers = {}, first = Buffer.alloc(0), read = true } = {}) {
  const { base, cookie } = await session(lab, which), u = new URL(base), s = net.connect(Number(u.port), "127.0.0.1");
  await new Promise((r) => s.once("connect", r));
  s.write(Buffer.concat([Buffer.from([`GET /ws?orchestrationProtocol=2&ackWindow=4 HTTP/1.1`, `Host: ${u.host}`, "Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", `Cookie: ${cookie}`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "", ""].join("\r\n")), first]));
  const out = { s, head: "", frames: [], closed: false }; let buf = Buffer.alloc(0), inflate = null, wake = () => {}, chain = Promise.resolve();
  const more = (d) => {
    buf = Buffer.concat([buf, d]);
    if (!out.head) { const at = buf.indexOf("\r\n\r\n"); if (at < 0) return; out.head = buf.subarray(0, at).toString(); buf = buf.subarray(at + 4); if (/permessage-deflate/i.test(out.head)) inflate = createInflateRaw({ windowBits: 15 }); }
    while (buf.length >= 2) {
      let n = buf[1] & 127, at = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (buf.length < at + n) return;
      const f = { op: buf[0] & 15, rsv: (buf[0] >> 4) & 7, data: Buffer.from(buf.subarray(at, at + n)) }; buf = buf.subarray(at + n);
      chain = chain.then(async () => {
        if (f.rsv === 4) { f.small = f.data.length; const parts = []; const got = (c) => parts.push(c); inflate.on("data", got); await new Promise((r) => { inflate.write(f.data); inflate.write(Buffer.from([0, 0, 255, 255]), () => inflate.flush(r)); }); inflate.off("data", got); f.data = Buffer.concat(parts); }
        out.frames.push(f); wake();
      });
    }
    wake();
  };
  if (read) s.on("data", more);
  s.on("end", () => { out.closed = true; wake(); }); s.on("error", () => { out.closed = true; wake(); });
  out.until = async (ok, ms = 4000) => { const end = Date.now() + ms; while (!ok(out)) { const left = end - Date.now(); if (left <= 0) return false; await new Promise((r) => { wake = r; setTimeout(r, Math.min(left, 100)); }); } return true; };
  return out;
}
const ask = (id, tag, payload = {}) => JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] });
const exit = (o, id) => o.frames.filter((f) => f.op === 1).flatMap((f) => [JSON.parse(f.data)].flat()).find((m) => m._tag === "Exit" && m.requestId === id);
const rows = {};
for (const which of process.argv[3] ? [process.argv[3]] : ["orig", "blood"]) {
  const row = (name, v) => { (rows[name] ??= {})[which] = v; };
  const many = await Promise.all(Array.from({ length: 300 }, () => connect(lab, which)));
  row("300 sockets answer", (await Promise.all(many.map((c) => c.call("server.getSettings")))).filter((x) => x._tag === "Success").length);
  many.forEach((c) => c.close());
  let o = await raw(which, { first: mask(1, ask("1", "server.getSettings")) });
  row("request with the upgrade", await o.until((o) => exit(o, "1")));
  const plain = JSON.stringify(exit(o, "1"));
  o.s.write(mask(9, "hey")); row("ping", (await o.until((o) => o.frames.some((f) => f.op === 10))) && o.frames.find((f) => f.op === 10).data.toString());
  const m = Buffer.from(ask("2", "server.getSettings")); o.s.write(Buffer.concat([mask(1, m.subarray(0, 9), { fin: false }), mask(9, "mid"), mask(0, m.subarray(9, 20), { fin: false }), mask(0, m.subarray(20))]));
  row("fragments", await o.until((o) => exit(o, "2")));
  // Subscriptions given up in the instant they are asked for: each is told so, and none goes on.
  for (let i = 100; i < 120; i++) o.s.write(Buffer.concat([mask(1, ask(String(i), "subscribeVcsStatus", { cwd: `${labs}/${lab}/proj` })), mask(1, JSON.stringify({ _tag: "Interrupt", requestId: String(i) }))]));
  row("given up at once", (await o.until((o) => Array.from({ length: 20 }, (_, i) => exit(o, String(100 + i))).every((e) => JSON.stringify(e)?.includes('"Interrupt"')))) && !o.frames.some((f) => f.data.includes('"Chunk"')));
  o.s.write(mask(8, Buffer.from([3, 232, 98, 121, 101]))); row("close answered", (await o.until((o) => o.closed)) && o.frames.at(-1).op + " " + o.frames.at(-1).data.toString("hex"));
  o = await raw(which); o.s.write(mask(1, ask("1", "server.getSettings"), { masked: false })); row("unmasked: closed", (await o.until((o) => o.closed)) && !exit(o, "1"));
  o = await raw(which); o.s.write(mask(3, "x")); row("unknown opcode: closed", await o.until((o) => o.closed));
  o = await raw(which); o.s.write(mask(1, "{nonsense")); await o.until((o) => o.closed, 700); row("not JSON", o.closed ? "closed" : o.frames.map((f) => f.data.toString()).join()); o.s.destroy();
  o = await raw(which, { headers: { "Sec-WebSocket-Extensions": "permessage-deflate; client_max_window_bits", "X-Forwarded-For": "8.8.8.8" } });
  await o.until((o) => o.head); row("extension", o.head.match(/extensions: (.*)/i)?.[1]);
  for (let i = 1; i < 40; i++) o.s.write(mask(1, deflateRawSync(ask(String(i), i % 2 ? "server.getSettings" : "server.getConfig"), { finishFlush: 2 }).subarray(0, -4), { rsv: 64 }));
  row("compressed answers", (await o.until((o) => Array.from({ length: 39 }, (_, i) => exit(o, String(i + 1))).every(Boolean))) && JSON.stringify(exit(o, "1")) === plain);
  const z = o.frames.filter((f) => f.small); row("compressed to", (z.reduce((a, f) => a + f.small, 0) / z.reduce((a, f) => a + f.data.length, 0)).toFixed(3)); o.s.destroy();
  o = await raw(which); await o.until((o) => o.head); const t = Date.now(); row("heartbeat after s", (await o.until((o) => o.frames.length, 32000)) && Math.round((Date.now() - t) / 1000) + " " + o.frames[0].data); o.s.destroy();
}
console.table(rows); process.exit(0);
