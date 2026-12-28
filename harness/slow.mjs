// A client that stops reading while a terminal prints 60 MB: node harness/slow.mjs LAB [orig|blood]
import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs"; import net from "node:net";
import { connect, labs, session } from "./t3.mjs";
const lab = process.argv[2];
for (const w of process.argv[3] ? [process.argv[3]] : ["orig", "blood"]) {
  const pid = readFileSync(`${labs}/${lab}/${w}.pid`, "utf8").trim(), rss = () => Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", pid], { encoding: "utf8" })) / 1024);
  const { base, cookie } = await session(lab, w), u = new URL(base), cwd = `${labs}/${lab}/proj`, id = `slow-${Date.now()}`, t = { threadId: "slow", terminalId: id, cwd, cols: 100, rows: 30 };
  const s = net.connect(Number(u.port), "127.0.0.1"); let got = 0, ended = 0; s.on("end", () => (ended = Date.now())); s.on("error", () => (ended ||= Date.now()));
  s.write(`GET /ws?orchestrationProtocol=2&ackWindow=4 HTTP/1.1\r\nHost: ${u.host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nCookie: ${cookie}\r\n\r\n`);
  await new Promise((r) => s.once("data", r));
  const send = (m) => { const p = Buffer.from(JSON.stringify(m).padEnd(200)); s.write(Buffer.concat([Buffer.from([129, 254, p.length >> 8, p.length & 255, 0, 0, 0, 0]), p])); };
  const good = await connect(lab, w); await good.call("terminal.open", t);
  send({ _tag: "Request", id: "1", tag: "terminal.attach", payload: t, headers: [] }); s.on("data", (d) => (got += d.length));
  await new Promise((r) => setTimeout(r, 800)); s.pause();
  let hit; const done = new Promise((r) => (hit = r)); let tail = ""; good.stream("terminal.attach", t, (e) => { tail = (tail + (e.data ?? "")).slice(-200); if (tail.includes("fin" + "ished")) hit(true); });
  const before = rss(), start = Date.now(); await good.call("terminal.write", { threadId: "slow", terminalId: id, data: "seq 1 8000000; echo fin''ished\r" });
  const ok = await Promise.race([done, new Promise((r) => setTimeout(r, 60000, false))]), took = Date.now() - start, after = rss(); const from = got;
  // Asked for many large answers too, without reading any.
  for (let i = 0; i < 400; i++) send({ _tag: "Request", id: String(100 + i), tag: "server.getConfig", payload: {}, headers: [] });
  await new Promise((r) => setTimeout(r, 3000)); const asked = rss();
  s.resume(); await new Promise((r) => setTimeout(r, 1500));
  console.log(w, { otherClientDone: ok, ms: took, rssBefore: before, rssAfter: after, rssAsked: asked, slowGotThenMB: ((got - from) / 1e6).toFixed(1), ended: Boolean(ended) });
  await good.call("terminal.close", { threadId: "slow", terminalId: id, deleteHistory: true }); s.destroy(); good.close();
}
process.exit(0);
