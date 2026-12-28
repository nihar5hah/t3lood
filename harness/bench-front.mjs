// The front end's speed, both servers one after the other: node harness/bench-front.mjs LAB [ROUNDS]
// Static files with ab, small calls one at a time and many at once, and a terminal that prints a lot.
import { execFileSync } from "node:child_process";
import { connect, session } from "./t3.mjs";
const lab = process.argv[2], rounds = Number(process.argv[3] ?? 3);
const q = (a, p) => a.toSorted((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const ab = (n, c, url, ...more) => { const out = execFileSync("/usr/sbin/ab", ["-q", "-k", "-n", n, "-c", c, ...more, url], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); if (!/Failed requests:\s+0/.test(out)) console.log(out); return Number(out.match(/Requests per second:\s+([\d.]+)/)[1]); };
async function one(which) {
  const { base } = await session(lab, which), out = {};
  const html = await (await fetch(base + "/")).text(), js = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
  out["script, plain /s"] = ab(3000, 32, base + js);
  out["script, gzip /s"] = ab(5000, 32, base + js, "-H", "Accept-Encoding: gzip");
  out["index /s"] = ab(5000, 32, base + "/");
  out["environment /s"] = ab(10000, 32, base + "/.well-known/t3/environment");
  const s = await connect(lab, which), lat = [];
  for (let i = 0; i < 2000; i++) { const t = performance.now(); await s.call("server.getSettings"); lat.push(performance.now() - t); }
  out["getSettings p50 ms"] = q(lat, 0.5); out["getSettings p99 ms"] = q(lat, 0.99);
  const many = await Promise.all(Array.from({ length: 32 }, () => connect(lab, which))), all = [], t = performance.now();
  await Promise.all(many.map(async (c) => { for (let i = 0; i < 200; i++) { const t = performance.now(); await c.call("server.getSettings"); all.push(performance.now() - t); } }));
  out["32 sockets calls/s"] = 6400 / ((performance.now() - t) / 1000); out["32 sockets p99 ms"] = q(all, 0.99);
  many.forEach((c) => c.close());
  const cwd = execFileSync("/bin/sh", ["-c", "pwd"], { encoding: "utf8" }).trim(), id = `bench-${Date.now()}`;
  let bytes = 0, chunks = 0, text = "", hit; const done = new Promise((r) => (hit = r));
  await s.call("terminal.open", { threadId: "bench", terminalId: id, cwd, cols: 100, rows: 30 });
  const v = s.stream("terminal.attach", { threadId: "bench", terminalId: id, cwd, cols: 100, rows: 30 }, (e) => { chunks++; const d = e.data ?? ""; bytes += d.length; text = (text + d).slice(-4000); if (text.includes("fin" + "ished")) hit(); });
  await new Promise((r) => setTimeout(r, 800));
  const start = performance.now();
  await s.call("terminal.write", { threadId: "bench", terminalId: id, data: "seq 1 400000; echo fin''ished\r" });
  const end = await Promise.race([done.then(() => performance.now()), new Promise((r) => setTimeout(r, 20000, NaN))]);
  out["terminal 2.7 MB ms"] = end - start; out["terminal chunks"] = chunks; out["terminal bytes"] = bytes;
  v.stop(); await s.call("terminal.close", { threadId: "bench", terminalId: id, deleteHistory: true });
  s.close();
  return out;
}
const got = { orig: [], blood: [] };
for (let i = 0; i < rounds; i++) for (const w of i % 2 ? ["blood", "orig"] : ["orig", "blood"]) got[w].push(await one(w));
const rows = {}; for (const k of Object.keys(got.orig[0])) rows[k] = Object.fromEntries(["orig", "blood"].map((w) => [w, Number(q(got[w].map((r) => r[k]), 0.5).toFixed(3))]));
console.table(rows);
process.exit(0);
