// The organization of a Claude sign-in, shown only once the user lets T3 read it, compared.
import { mkdirSync, writeFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), home = `${labs}/${process.env.LAB ?? "accounts"}/claude-org`; mkdirSync(home, { recursive: true });
writeFileSync(`${home}/.claude.json`, JSON.stringify({ oauthAccount: { organizationUuid: " org-1 " } }));
const run = async (w) => {
  const s = await connect(process.env.LAB ?? "accounts", w), out = {}, save = (usageAccess) => s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "upsert", instanceId: "corg", instance: { driver: "claudeAgent", enabled: true, ...(usageAccess ? { usageAccess } : {}), config: { homePath: home } } } });
  const look = async (name, p = {}) => { const r = await s.call("server.refreshProviders", { instanceId: "corg", ...p }); await wait(300); const all = p.limitsOnly ? (await s.call("server.refreshProviders", { instanceId: "pi" })).value.providers : r.value.providers, x = all.find((x) => x.instanceId === "corg"); out[name] = { auth: x.auth, windows: x.usageLimits?.windows?.length, unavailable: x.usageLimits?.unavailable, credits: x.usageLimits?.resetCredits }; };
  await save(); await wait(4000); await look("unasked"); await save("allowed"); await wait(4000); await look("allowed"); await look("limits", { limitsOnly: true }); await save("denied"); await wait(4000); await look("denied");
  out.reset = await s.call("provider.consumeResetCredit", { instanceId: "corg" }); await save("allowed"); await wait(3000); out.resetAllowed = await s.call("provider.consumeResetCredit", { instanceId: "corg", creditId: "g1" });
  await s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "remove", instanceId: "corg" } }); s.close(); return out;
};
const [a, b] = await Promise.all(["orig", "blood"].map(run)); for (const k of Object.keys(a)) { const [x, y] = [a[k], b[k]].map((v) => JSON.stringify(v, (_, o) => o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).sort()) : o)); console.log(x === y ? "same" : "DIFF", k, x, x === y ? "" : y); } process.exit(0);
