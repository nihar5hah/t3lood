// Secrets the settings point at, read through a made-up `op`: node harness/secrets.mjs LAB
// The lab must be up. It installs LAB/bin/op, changes both servers' settings, compares, and takes its settings back.
import { writeFileSync, chmodSync, readFileSync, rmSync, existsSync } from "node:fs";
import { connect, labs } from "./t3.mjs";
const lab = process.argv[2] ?? "front", dir = `${labs}/${lab}`, node = `${dir}/bin/node`;
// Values live in LAB/op.json; each call's words are logged. Nothing here is a real secret.
writeFileSync(`${dir}/bin/op`, `#!${node}
const fs = require("fs"), a = process.argv.slice(2), all = JSON.parse(fs.readFileSync("${dir}/op.json", "utf8"));
fs.appendFileSync("${dir}/op.log", JSON.stringify(a.map((x) => (/^\\//.test(x) ? "FILE" : x))) + "\\n");
if (a[1] === "read") { const v = all[a.at(-1)]; if (v === undefined) process.exit(1); process.stdout.write(v); }
else { let t = fs.readFileSync(a.at(-1), "utf8"), bad = false; t = t.replace(/\\{\\{ (.*?) \\}\\}/g, (_, r) => all[r] ?? ((bad = true), "")); if (bad) process.exit(1); process.stdout.write(t); }
`); chmodSync(`${dir}/bin/op`, 0o755);
const say = (v) => writeFileSync(`${dir}/op.json`, JSON.stringify(v)), log = () => { const t = existsSync(`${dir}/op.log`) ? readFileSync(`${dir}/op.log`, "utf8").trim() : ""; rmSync(`${dir}/op.log`, { force: true }); return t; };
const v0 = `lab${Date.now()}`; // both servers remember what they read for as long as they run
const ref = (r) => ({ provider: "vault", reference: `op://${v0}/${r}/key` }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { orig: [], blood: [] };
for (const which of ["orig", "blood"]) {
  const s = await connect(lab, which), out = results[which], note = (k, v) => out.push([k, String(JSON.stringify(v))]);
  const shot = async () => { const c = (await s.call("server.getConfig", {})).value; const p = c.providers.find((x) => x.instanceId === "vaulted"); return p && { status: p.status, availability: p.availability, unavailableReason: p.unavailableReason, message: p.message, enabled: p.enabled, installed: p.installed, version: p.version }; };
  const settle = async (want) => { let v; for (let i = 0; i < 40; i++) { v = await shot(); if (want(v)) break; await sleep(250); } return v; };
  const before = (await s.call("server.getSettings", {})).value;
  log(); say({ [ref("one").reference]: "alpha" });
  let r = await s.call("server.updateSettings", { patch: { secretProviders: { vault: { kind: "one_password", label: " Team ", config: { account: "team" } } }, providerInstances: { ...before.providerInstances, vaulted: { driver: "claudeAgent", displayName: "Vaulted", enabled: true, config: {}, environment: [{ name: "ONE", value: "", sensitive: true, secret: ref("one") }, { name: "TWO", value: "", sensitive: true, secret: ref("two") }] } } } });
  note("saved", r._tag === "Success" ? r._tag : r); if (r._tag !== "Success") console.log(which, JSON.stringify(r).slice(0, 400));
  const reason = (v) => (v?.unavailableReason ?? "").startsWith("Could not");
  note("one unreadable", await settle(reason)); note("calls", log());
  note("check missing", await s.call("server.checkSecretSource", { source: ref("two") })); note("calls", log());
  note("check unknown", await s.call("server.checkSecretSource", { source: { provider: "nope", reference: ref("one").reference } })); note("calls", log());
  say({ [ref("one").reference]: "alpha", [ref("two").reference]: "beta" });
  note("check found", await s.call("server.checkSecretSource", { source: ref("two") }));
  note("after", await settle((v) => v?.status === "ready" || v?.availability !== "unavailable")); note("calls", log());
  say({});
  r = await s.call("server.refreshProviders", { instanceId: "vaulted", reloadSecrets: true }); note("reload keeps", r._tag); note("still", await shot()); note("calls", log());
  const { vaulted: _, ...rest } = (await s.call("server.getSettings", {})).value.providerInstances;
  await s.call("server.updateSettings", { patch: { providerInstances: rest, secretProviders: { vault: null } } });
  s.close();
}
let same = 0, bad = 0;
results.orig.forEach(([k, a], i) => { const b = results.blood[i]?.[1]; if (a === b) { same++; if (process.env.SHOW) console.log(`same ${k} ${a.slice(0, 300)}`); } else { bad++; console.log(`DIFFERENT ${k}\n  orig  ${a.slice(0, 700)}\n  blood ${String(b).slice(0, 700)}`); } });
rmSync(`${dir}/op.json`, { force: true }); rmSync(`${dir}/bin/op`, { force: true });
console.log(`${same} same, ${bad} different`); process.exit(0);
