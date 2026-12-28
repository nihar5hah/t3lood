// Compares the anonymous figures of agents' work: runs scenarios of runs.mjs against both servers with a collector of our own.
//   node harness/analytics-runs.mjs LAB PORT_ORIG PORT_BLOOD SCENARIO...          `tools:NAME` for one of tools.mjs, `guest` for guest.mjs
// Restarts the lab's servers with their own environment file and leaves them stopped.
import { createServer } from "node:http";
import { spawnSync, spawn } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import { labs } from "./t3.mjs";
const [lab, po, pb, ...scenarios] = process.argv.slice(2), L = `${labs}/${lab}`, dir = new URL(".", import.meta.url).pathname, ports = { orig: po, blood: pb };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), got = { orig: [], blood: [] };
const collector = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { got[req.url.split("/")[1]].push(...JSON.parse(b).batch); res.writeHead(200).end("{}"); }); });
await new Promise((r) => collector.listen(0, "127.0.0.1", r));
const run = (...a) => spawnSync(`${dir}lab.sh`, [lab, ...a], { timeout: 60000, stdio: "ignore" });
try {
  for (const who of ["orig", "blood"]) {
    run("stop", who); await sleep(1500);
    writeFileSync(`${L}/env`, ["T3CODE_TELEMETRY_ENABLED=true", "T3CODE_TELEMETRY_KEY=lab", `T3CODE_TELEMETRY_HOST=http://127.0.0.1:${collector.address().port}/${who}`].join("\n"));
    run(who, ports[who]);
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${ports[who]}/api/auth/session`)).ok) break; } catch {} await sleep(500); }
  }
  for (const s of scenarios) await new Promise((r) => spawn("node", s === "guest" ? [`${dir}guest.mjs`, "diff"] : [`${dir}${s.startsWith("tools:") ? "tools" : "runs"}.mjs`, lab, "diff", s.replace("tools:", "")], { stdio: "ignore", timeout: 280000, env: { ...process.env, LAB: lab } }).on("exit", r));
  await sleep(26000);
} finally { rmSync(`${L}/env`, { force: true }); run("down"); await sleep(3000); collector.close(); }
const timed = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => !/^(installId|t3CodeVersion|serverAppVersion|telemetryChannel|\$.*)$/.test(k)).map(([k, v]) => [k, /^duration/.test(k) ? "*" : v]));
const rows = (who) => got[who].filter((e) => /^(provider|mcp|feature)\./.test(e.event)).map((e) => `${e.event} ${JSON.stringify(timed(e.properties))}`).sort();
const a = rows("orig"), b = rows("blood"), left = [...b];
let same = 0;
for (const x of a) { const i = left.indexOf(x); if (i >= 0) { left.splice(i, 1); same++; } else console.log(`only orig   ${x}`); }
for (const x of left) console.log(`only blood  ${x}`);
console.log(`${same} of ${a.length} events same; blood sent ${b.length}`);
