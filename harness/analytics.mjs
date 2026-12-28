// Compares the anonymous figures both servers send, against a collector of our own.
//   node harness/analytics.mjs LAB PORT_ORIG PORT_BLOOD
// Restarts the lab's servers with their own environment file and leaves them stopped.
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import { session, labs } from "./t3.mjs";
const [lab, po, pb] = process.argv.slice(2), L = `${labs}/${lab}`, sh = new URL("lab.sh", import.meta.url).pathname, ports = { orig: po, blood: pb };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), got = { orig: [], blood: [] };
let refuse = 1;
const collector = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { const who = req.url.split("/")[1]; if (refuse-- > 0) return res.writeHead(503).end(); got[who].push({ url: req.url, body: JSON.parse(b) }); res.writeHead(200).end("{}"); }); });
await new Promise((r) => collector.listen(0, "127.0.0.1", r));
const run = (...a) => { try { return execFileSync(sh, [lab, ...a], { encoding: "utf8", timeout: 60000, stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return String(e); } };
const out = {};
try {
  for (const who of ["orig", "blood"]) {
    run("stop", who); await sleep(1500); refuse = 1;
    writeFileSync(`${L}/env`, ["T3CODE_TELEMETRY_ENABLED=true", "T3CODE_TELEMETRY_KEY=lab", `T3CODE_TELEMETRY_HOST=http://127.0.0.1:${collector.address().port}/${who}`].join("\n"));
    run(who, ports[who]);
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${ports[who]}/api/auth/session`)).ok) break; } catch {} await sleep(500); }
    const { base, cookie } = await session(lab, who);
    for (const q of ["clientSurface=web&clientAppVersion=1.2&clientOs=macOS&clientDeviceType=desktop&clientWebDeployment=server&clientBrowser=Chrome&connectionMethod=direct&clientDevice=" + "a".repeat(64), "clientSurface=mobile&clientOs=iOS&clientOsMajorVersion=19&clientDeviceModel=iPhone&clientDeviceType=phone&connectionMethod=other&clientDevice=zz", "clientSurface=fridge&clientBrowser=x"]) {
      const ws = new WebSocket(`${base.replace("http", "ws")}/ws?orchestrationProtocol=2&${q}`, { headers: { cookie } }); await new Promise((r) => (ws.onopen = r));
      let n = 0; const call = (tag, payload) => new Promise((done) => { const id = n++; ws.addEventListener("message", (e) => { for (const m of [JSON.parse(e.data)].flat()) if (m._tag === "Exit" && m.requestId === id) done(m.exit); }); ws.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] })); });
      await call("shell.openInEditor", { cwd: "/nowhere", editor: "not-an-editor" }); await call("vcs.createWorktree", { cwd: "/nowhere", refName: "main", path: null }); await call("git.runStackedAction", { cwd: "/nowhere", action: "commit", actionId: "x" }); await call("server.getSettings", {}); await call("terminal.open", { threadId: "t-" + q.length, terminalId: "x", cwd: `${L}/proj`, cols: 80, rows: 24 }); await call("server.upsertKeybinding", { key: "mod+shift+9", command: "terminal.toggle" }); await call("orchestration.launchThread", {});
      ws.close();
    }
    await sleep(26000); run("stop", who); await sleep(3500);
  }
} finally { rmSync(`${L}/env`, { force: true }); run("down"); collector.close(); }
const rows = (who) => got[who].flatMap((g) => g.body.batch.map((e) => JSON.stringify({ url: g.url.replace(who, "WHO"), key: g.body.api_key, event: e.event, keys: Object.keys(e), hash: /^[0-9a-f]{64}$/.test(e.distinct_id) && e.distinct_id === e.properties.installId, uuid7: e.uuid[14] === "7", properties: { ...e.properties, installId: "*", t3CodeVersion: "*", serverAppVersion: "*", telemetryChannel: "*", threadCount: "*", projectCount: "*" } })));
const a = rows("orig"), b = rows("blood"); let same = 0;
for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] === b[i]) same++; else console.log(`DIFFERS ${i}\n  orig  ${a[i]}\n  blood ${b[i]}`);
console.log(`${same} of ${a.length} events same; blood sent ${b.length}, batches ${got.orig.length} and ${got.blood.length}`);
