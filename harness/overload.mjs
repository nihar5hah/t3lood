// Order, overload and stopping: node harness/overload.mjs LAB orig|blood
// Two changes sent in the same instant keep their order; one client's flood does not hold up another; many slow requests at once are all answered.
import { connect } from "./t3.mjs";
import net from "node:net";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
const [lab, which] = process.argv.slice(2);
const want = (name, ok, got = "") => { console.log(ok ? "ok  " : "FAIL", name, got); if (!ok) process.exitCode = 1; };
const s = await connect(lab, which);
const value = (e) => { if (e._tag !== "Success") throw new Error(JSON.stringify(e)); return e.value; };
const before = value(await s.call("server.getSettings"));

let wrong = 0;
for (let i = 0; i < 200; i++) {
  const asked = [1, 2, 3, 4].map((k) => s.call("server.updateSettings", { patch: { textGenerationInstructions: `${i}-${k}`, addProjectBaseDirectory: `/tmp/${i}-${k}` } }));
  for (const e of await Promise.all(asked)) value(e);
  const now = value(await s.call("server.getSettings"));
  if (now.addProjectBaseDirectory !== `/tmp/${i}-4`) wrong++;
}
want("200 times four changes at once: the last one stays", wrong === 0, `${wrong} wrong`);
value(await s.call("server.updateSettings", { patch: { addProjectBaseDirectory: before.addProjectBaseDirectory ?? "" } }));

// A client that asks 40,000 things and reads on, while another works.
const pid = Number(execFileSync("lsof", ["-nP", `-iTCP:${new URL(s.base).port}`, "-sTCP:LISTEN", "-t"]).toString().trim().split("\n")[0]);
const mem = () => { const m = execFileSync("footprint", ["-p", String(pid)], { stdio: ["ignore", "pipe", "ignore"] }).toString().match(/Footprint: ([\d.]+) (\w+)/); return m ? Math.round(Number(m[1]) / ({ KB: 1024, MB: 1, GB: 1 / 1024 }[m[2]])) : 0; };
const at = mem(), flood = await connect(lab, which), other = await connect(lab, which);
const all = Array.from({ length: 40000 }, () => flood.call("server.getSettings"));
let slowest = 0;
for (let i = 0; i < 50; i++) { const t = performance.now(); await other.call("server.getSettings"); slowest = Math.max(slowest, performance.now() - t); }
const answers = await Promise.all(all);
want("40,000 requests of one socket are answered", answers.every((e) => e._tag === "Success"));
console.log(`     slowest answer for another client meanwhile ${slowest.toFixed(0)} ms; memory ${at} -> ${mem()} MB`);

// Asks on and never reads.
const { host, port } = new URL(s.base), raw = net.connect(Number(port), "127.0.0.1");
raw.on("error", () => {});
raw.write(`GET /ws?orchestrationProtocol=2 HTTP/1.1\r\nHost: ${host}\r\nCookie: ${s.cookie}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n`);
await new Promise((r) => raw.once("data", r));
raw.pause();
const frame = (t) => { const b = Buffer.from(t), h = b.length < 126 ? Buffer.from([0x81, 0x80 | b.length, 0, 0, 0, 0]) : Buffer.from([0x81, 0xfe, b.length >> 8, b.length & 255, 0, 0, 0, 0]); return Buffer.concat([h, b]); };
let peak = 0;
for (let i = 0; i < 20; i++) {
  raw.write(Buffer.concat(Array.from({ length: 5000 }, (_, k) => frame(JSON.stringify({ _tag: "Request", id: String(i * 5000 + k), tag: "server.getConfig", payload: {}, headers: [] })))));
  await new Promise((r) => setTimeout(r, 300)); peak = Math.max(peak, mem());
}
raw.destroy();
console.log(`     100,000 requests of a client that never reads: at most ${peak} MB`);

// Many connections at once.
for (const n of [200, 600]) {
  const got = await Promise.all(Array.from({ length: n }, () => fetch(s.base + "/api/auth/session", { headers: { cookie: s.cookie, connection: "close" } }).then(async (r) => (await r.json()).authenticated, (e) => e.cause?.code ?? e.message)));
  want(`${n} connections at once`, got.every((x) => x === true), JSON.stringify(got.filter((x) => x !== true).slice(0, 3)));
}
// Clients that begin a request and never end it.
for (const [what, half] of [["a head", "GET / HTTP/1.1\r\nHost: x\r\n"], ["a body", "POST /api/auth/browser-session HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{"]]) {
  const stuck = Array.from({ length: 200 }, () => net.connect(Number(port), "127.0.0.1", function () { this.write(half); }).on("error", () => {}));
  await new Promise((r) => setTimeout(r, 300));
  const t = performance.now(), r = await fetch(s.base + "/.well-known/t3/environment", { headers: { connection: "close" }, signal: AbortSignal.timeout(20000) }).then((r) => r.status, (e) => e.name);
  want(`200 clients that never end ${what} hold nobody up`, r === 200 && performance.now() - t < 1000, r);
  stuck.forEach((c) => c.destroy());
}
// Clients that were refused already and go on by a byte a second: by length, and with a hook's body in chunks. A larger body of another must still get in.
const most = "x".repeat(1100000), larger = () => fetch(s.base + "/api/x", { method: "POST", body: "x".repeat(2000000), headers: { connection: "close" }, signal: AbortSignal.timeout(5000) }).then((r) => r.status, (e) => e.name);
for (const [what, first, more] of [["a body too large", "POST /api/x HTTP/1.1\r\nHost: x\r\nContent-Length: 900000000\r\n\r\nx", "x"], ["a hook too large", `POST /api/hooks/a/b HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n${most.length.toString(16)}\r\n${most}\r\n`, "1\r\nx\r\n"]]) {
  const usual = await larger(), stuck = Array.from({ length: 200 }, () => net.connect({ port: Number(port), host: "127.0.0.1", allowHalfOpen: true }, function () { this.write(first); }).on("error", () => {}));
  const beat = setInterval(() => stuck.forEach((c) => c.writable && c.write(more)), 1000);
  await new Promise((r) => setTimeout(r, 4000));
  const t = performance.now(), r = await fetch(s.base + "/.well-known/t3/environment", { headers: { connection: "close" }, signal: AbortSignal.timeout(20000) }).then((r) => r.status, (e) => e.name), took = performance.now() - t, body = await larger();
  want(`200 clients that go on sending ${what} hold nobody up`, r === 200 && took < 1000 && body === usual, `${r} after ${Math.round(took)} ms, a body of 2 MB ${body}`);
  clearInterval(beat); stuck.forEach((c) => c.destroy());
}
// Clients that ask for the largest file of the page and never read it.
{
  const dir = readFileSync(new URL("lab.env", import.meta.url), "utf8").match(/^W=(.*)$/m)[1] + "/ref/app/apps/server/dist/client/assets/";
  const js = "/assets/" + readdirSync(dir).map((f) => [statSync(dir + f).size, f]).sort((a, b) => b[0] - a[0])[0][1];
  const stuck = Array.from({ length: 200 }, () => net.connect(Number(port), "127.0.0.1", function () { this.pause(); this.write(`GET ${js} HTTP/1.1\r\nHost: x\r\n\r\n`); }).on("error", () => {}));
  await new Promise((r) => setTimeout(r, 300));
  const t = performance.now(), r = await fetch(s.base + "/.well-known/t3/environment", { headers: { connection: "close" }, signal: AbortSignal.timeout(20000) }).then((r) => r.status, (e) => e.name);
  want("200 clients that never read an answer hold nobody up", r === 200 && performance.now() - t < 5000, `${r} after ${Math.round(performance.now() - t)} ms`);
  stuck.forEach((c) => c.destroy());
}
[s, flood, other].forEach((c) => c.close());
setTimeout(() => process.exit(), 200);
