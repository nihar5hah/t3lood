// What an agent's session changes in the provider list: plan usage while it runs, and MCP servers that did not start.
// node harness/reports.mjs LAB
import { writeFileSync, unlinkSync } from "node:fs"; import { labs } from "./t3.mjs"; import { world } from "./runs.mjs";
const [lab] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), seen = {};
const usage = `${labs}/${lab}/usage.json`;
// Both servers keep a probe for five minutes: restart them with this file in place for the usage part.
writeFileSync(usage, JSON.stringify({ rate_limits_available: true, rate_limits: { five_hour: { utilization: 12, resets_at: "2027-01-01T00:00:00Z" }, seven_day: { utilization: 10, resets_at: null }, model_scoped: [{ display_name: "Opus 5", utilization: 3, resets_at: null }] } }));
const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
const server = { transport: { type: "stdio", command: "/usr/bin/true" } };
for (const which of ["orig", "blood"]) {
  const w = await world(lab, which), out = (seen[which] = []), set = (patch) => w.s.call("server.updateSettings", { patch });
  const look = async (what) => {
    await sleep(700); const p = (await w.s.call("server.getConfig", {})).value.providers.find((x) => x.instanceId === "claudeAgent");
    const u = p.usageLimits && { ...p.usageLimits, checkedAt: "<time>" };
    out.push(`${what}: ${JSON.stringify(sort({ usage: u, failures: p.mcpStartupFailures })).replace(/[0-9a-f-]{36}/g, "<id>").replace(/provider-thread:[\w-]+/g, "<provider-thread>")}`);
  };
  const r = await set({ mcpServers: { broken: server, login: server, fine: server } }); if (r._tag !== "Success") console.log(which, JSON.stringify(r).slice(0, 400));
  await w.s.call("server.refreshProviders", { instanceId: "claudeAgent" });
  const t = await w.thread(); await w.send(t, "usage"); await w.idle(t); await look("after a turn");
  await w.send(t, "hello"); await w.idle(t, 2); await look("again");
  await set({ mcpServers: { broken: { ...server, enabled: false }, login: server, fine: server } }); await sleep(1200); await look("one switched off");
  await set({ mcpServers: { broken: null, login: null, fine: null } }); await sleep(1200); await look("all removed");
  w.s.close();
}
for (let i = 0; i < seen.orig.length; i++) console.log(seen.orig[i] === seen.blood[i] ? `SAME ${seen.orig[i].slice(0, 300)}` : `DIFFERENT\n  orig  ${seen.orig[i]}\n  blood ${seen.blood[i]}`);
unlinkSync(usage); process.exit(0);
