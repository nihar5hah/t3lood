// What both servers of the lab "accounts" ask and start by themselves while a client says it looks (or does not), as counts per program and address.
//   node harness/accounts-watch.mjs SECONDS [idle] [INTERVAL_MS]
import { existsSync, readFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, seconds = Number(process.argv[2] ?? 70), idle = process.argv.includes("idle"), every = Number(process.argv.at(-1)) || 60000, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const one = async (w) => {
  const s = await connect(process.env.LAB ?? "accounts", w), now = (await s.call("server.getSettings", {})).value;
  await s.call("server.updateSettings", { patch: { backgroundActivity: { schemaVersion: 1, profile: "custom", baseProfile: "balanced", overrides: { providerHealthRefreshInterval: every } } } });
  await wait(6000);
  const marks = [read(`${L}/net.${w}.jsonl`).length, read(`${L}/calls.${w}.jsonl`).length], pushed = [], stamps = {};
  const sub = s.stream("subscribeServerConfig", {}, (v) => { const list = v.payload?.providers ?? v.payload?.upsert ?? v.config?.providers ?? []; for (const p of [list].flat()) { if (stamps[p.instanceId] && stamps[p.instanceId] !== p.checkedAt) pushed.push(p.instanceId); stamps[p.instanceId] = p.checkedAt; } if (process.env.SHOW) console.log(w, JSON.stringify(v).slice(0, 300)); });
  const report = () => s.call("server.reportClientActivity", { clientId: "lab", clientKind: "web", visible: true, focused: true, recentlyInteracted: true, scopes: [{ type: "provider-status" }], observedAt: new Date().toISOString() });
  const end = Date.now() + seconds * 1000; while (Date.now() < end) { if (!idle) await report(); await wait(Math.min(20000, Math.max(0, end - Date.now()))); }
  const count = {}; for (const x of read(`${L}/net.${w}.jsonl`).slice(marks[0])) { const k = `${x.method} ${x.host}${x.path.split("?")[0]}`; count[k] = (count[k] ?? 0) + 1; }
  for (const x of read(`${L}/calls.${w}.jsonl`).slice(marks[1])) { const k = JSON.stringify(x).slice(0, 90); count[k] = (count[k] ?? 0) + 1; }
  s.close(); return { w, count, pushed: pushed.sort().join(" ") };
};
for (const r of await Promise.all(["orig", "blood"].map(one))) console.log(JSON.stringify(r, null, 1)); process.exit(0);
