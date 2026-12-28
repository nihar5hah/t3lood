// One request at a time on one socket, then pipelined: node latency.mjs PORT LAB
import { session } from "./t3.mjs";
const cookie = process.argv[3] ? (await session(process.argv[3], "blood")).cookie : "";
const port = process.argv[2] ?? 14774;
const s = new WebSocket(`ws://127.0.0.1:${port}/ws?orchestrationProtocol=2`, { headers: { cookie } });
await new Promise((r) => (s.onopen = r));
let done; s.onmessage = (e) => { if (e.data.includes('"Exit"')) done?.(); };
const ask = (i) => new Promise((r) => { done = r; s.send(`{"_tag":"Request","id":"${i}","tag":"x","payload":{},"headers":[]}`); });
const lat = []; for (let i = 0; i < 2000; i++) { const t = performance.now(); await ask(i); lat.push(performance.now() - t); }
lat.sort((a, b) => a - b); console.log("serial p50 %sms p99 %sms", lat[1000].toFixed(3), lat[1980].toFixed(3));
let n = 0; const t = performance.now(); await new Promise((r) => { s.onmessage = () => { if (++n === 20000) r(); }; for (let i = 0; i < 20000; i++) s.send(`{"_tag":"Request","id":"${i}","tag":"x","payload":{},"headers":[]}`); });
console.log("pipelined/s", Math.round(20000 / ((performance.now() - t) / 1000))); s.close();
