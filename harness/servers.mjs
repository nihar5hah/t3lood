// Local servers found and stopped on both lab servers.  env -u T3CODE_THREAD_ID node harness/servers.mjs LAB   (ports 14880-14885 on this machine)
import { connect, labs } from "./t3.mjs"; import http from "node:http";
const lab = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Four addresses that never answer, and a page.
const mute = [0, 1, 2, 3].map((i) => http.createServer(() => {}).listen(14880 + i, "127.0.0.1"));
const page = http.createServer((q, r) => (q.url.startsWith("/go") ? r.writeHead(302, { location: "/x" }).end() : q.url.startsWith("/json") ? r.writeHead(200, { "content-type": "application/json" }).end("{}") : r.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<p>"))).listen(14884, "127.0.0.1");
const ran = async (w) => {
  const s = await connect(lab, w), out = [], t = { threadId: `servers-${w}`, terminalId: "term-1" }, seen = [];
  const tidy = (v) => JSON.stringify(v, (k, x) => (k === "scannedAt" || k === "pid" ? typeof x : x)).replaceAll(`servers-${w}`, "T");
  const ours = (v) => ({ ...v, servers: v.servers.filter((x) => x.port >= 14880 && x.port <= 14885) });
  const once = async (configuredUrls) => { const got = [], at = Date.now(); const c = s.stream("subscribeDiscoveredLocalServers", { configuredUrls }, (v) => got.push(ours(v))); for (let i = 0; i < 100 && !got.length; i++) await wait(50); c.stop(); return [got[0], Date.now() - at]; };
  for (const urls of [["http://localhost:14884/a b/\u00e9?q='x'#f g"], ["http://127.1:14884\\x\\..\\y"], ["http://0.0.0.0:14884/json", "http://localhost:14884/go"], ["http://localhost:14884/{a,b}[1-3]"], ["http://u@localhost:14884", "nonsense", "http://example.invalid"]]) out.push(`${urls} ${tidy((await once(urls))[0])}`);
  const [none, ms] = await once([0, 1, 2, 3].map((i) => `http://localhost:${14880 + i}/`)); out.push(`mute ${tidy(none)} ${ms < 2500 ? "together" : `one by one ${ms}`}`);
  const live = s.stream("subscribeDiscoveredLocalServers", {}, (v) => seen.push(v));
  out.push(`report ${tidy(await s.call("server.reportClientActivity", { clientId: "lab", clientKind: "web", visible: true, focused: true, recentlyInteracted: true, scopes: [], observedAt: new Date().toISOString() }))}`);
  await s.call("terminal.open", { ...t, cwd: `${labs}/${lab}/proj` });
  await s.call("terminal.write", { ...t, data: `${process.execPath} -e 'require("http").createServer((q,r)=>r.end("x")).listen(14885)'\r` });
  for (let i = 0; i < 1200 && !seen.at(-1)?.servers.some((x) => x.port === 14885); i++) await wait(50);
  const first = seen.at(-1)?.servers.find((x) => x.port === 14885); await wait(5000); for (let i = 0; first && i < 400 && !seen.at(-1)?.servers.find((x) => x.port === 14885)?.terminal; i++) await wait(50);
  // The original may name the thread as an agent at first, until it has looked at the terminal.
  out.push(`found ${tidy(seen.at(-1)?.servers.find((x) => x.port === 14885) ?? null)}`); if (process.env.SHOW) console.log(w, "first", tidy(first ?? null));
  out.push(`stop wrong ${tidy(await s.call("preview.stopLocalServer", { pid: 999999, port: 14885 }))}`);
  if (first) out.push(`stop ${tidy(await s.call("preview.stopLocalServer", { pid: first.pid, port: 14885 }))}`);
  for (let i = 0; i < 100 && seen.at(-1)?.servers.some((x) => x.port === 14885); i++) await wait(50);
  out.push(`after ${tidy(seen.at(-1)?.servers.filter((x) => x.port === 14885))}`);
  live.stop(); await s.call("terminal.close", { threadId: t.threadId, deleteHistory: true }); s.close(); return out;
};
const o = await ran("orig"), b = await ran("blood"); let same = 0;
o.forEach((l, i) => { if (l === b[i]) { same++; if (process.env.SHOW) console.log("same", l); } else console.log(`DIFFERENT\n  orig  ${l}\n  blood ${b[i]}`); });
console.log(`${same} same, ${o.length - same} different`); process.exit(0);
