// Many sockets asking at once: node harness/load.mjs LAB orig|blood [SOCKETS] [CALLS] [METHOD] [PAYLOAD]
import { connect } from "./t3.mjs";
const [lab, which, n = 32, calls = 500, method = "server.getSettings", payload = "{}"] = process.argv.slice(2);
const all = [], many = await Promise.all(Array.from({ length: Number(n) }, () => connect(lab, which))), t = performance.now();
await Promise.all(many.map(async (c) => { for (let i = 0; i < Number(calls); i++) { const t = performance.now(); await c.call(method, JSON.parse(payload)); all.push(performance.now() - t); } }));
const s = (performance.now() - t) / 1000; all.sort((a, b) => a - b);
console.log(which, Math.round(all.length / s), "calls/s, p50", all[all.length >> 1].toFixed(2), "p99", all[Math.floor(all.length * 0.99)].toFixed(2), "ms");
process.exit(0);
