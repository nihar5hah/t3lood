// Claude's banked limit resets on both servers, on Linux: what is shown, how each claim ends, and what was asked of Claude.  node harness/claude-resets.mjs LAB
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const lab = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms));
writeFileSync(`${labs}/${lab}/usage.json`, JSON.stringify({ rate_limits_available: true, subscription_type: "max", rate_limits: { five_hour: { utilization: 60, resets_at: "2027-01-01T00:00:00Z" }, seven_day: { utilization: 20, resets_at: "2027-01-03T00:00:00Z" } } })); // both servers' fake CLI
const run = async (w) => {
  const s = await connect(lab, w), out = {}, home = `${labs}/${lab}/resets-${w}`, asked = () => readFileSync(`${labs}/${lab}/net.${w}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.host === "api.anthropic.com");
  mkdirSync(home, { recursive: true }); writeFileSync(`${home}/.claude.json`, JSON.stringify({ oauthAccount: { organizationUuid: "org 1/2" } }));
  const sign = (word) => writeFileSync(`${home}/.credentials.json`, word === "broken" ? "{" : JSON.stringify(word ? { claudeAiOauth: { accessToken: `lab-${word}` } } : {}));
  const save = (usageAccess) => s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "upsert", instanceId: "cres", instance: { driver: "claudeAgent", enabled: true, ...(usageAccess ? { usageAccess } : {}), config: { homePath: home }, environment: [] } } });
  const look = async (o = {}) => { await s.call("server.refreshProviders", { instanceId: "cres", ...o }); await wait(1200); const all = (await s.call("server.getConfig", {})).value.providers; const u = all.find((p) => p.instanceId === "cres")?.usageLimits; return u?.resetCredits ?? `none ${u?.unavailable?.reason ?? ""}`; };
  const claim = async (o = {}) => { const e = await s.call("provider.consumeResetCredit", { instanceId: "cres", ...o }); return e.value ?? e.cause?.[0]?.error ?? e; };
  sign("reset"); await save(); await wait(4000); out.unasked = await look(); out.unaskedClaim = await claim();
  await save("allowed"); await wait(4000); out.shown = await look(); out.wrongCredit = await claim({ creditId: "g9" });
  for (const word of ["not_limited", "already_used", "ineligible", "cooldown", "unavailable", "odd", "429", "401", "500", "reset"]) { sign(word); out[word] = await claim(word === "reset" ? { creditId: "g1" } : {}); }
  out.after = await look();
  for (const word of ["none", "gone", "nonext", "broken", ""]) { sign(word); out[`sign ${word}`] = [await look(), await claim()]; }
  const ids = new Map(), all = asked(); out.asked = [...new Set(all.map((x) => `${x.method} ${x.path} ${x.headers["user-agent"]} ${x.headers["anthropic-beta"]} ${x.headers["content-type"] ?? ""}`))];
  out.claims = all.filter((x) => x.method === "POST").map((x) => { const b = JSON.parse(x.body); if (!ids.has(b.request_id)) ids.set(b.request_id, ids.size + 1); return `${x.headers.authorization.slice(11)} ${b.program} ${b.grant_id} claim ${ids.get(b.request_id)} ${Object.keys(b)}`; });
  await s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "remove", instanceId: "cres" } }); s.close(); return out;
};
const sorted = (_, o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).sort()) : o);
const [a, b] = await Promise.all(["orig", "blood"].map(run));
for (const k of Object.keys(a)) { const [x, y] = [a[k], b[k]].map((v) => JSON.stringify(v, sorted)); console.log(x === y ? `same ${k}: ${x}` : `DIFF ${k}\n  orig  ${x}\n  blood ${y}`); }
rmSync(`${labs}/${lab}/usage.json`); process.exit(0);
