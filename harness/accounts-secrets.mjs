// Secrets kept in a store (a stand-in `op`), compared: agents that need one, the settings check, a corrected store.
//   node harness/accounts-secrets.mjs
import { connect } from "./t3.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), ref = (x, provider = "vault") => ({ provider, reference: `op://Lab/${x}/key` });
const variable = (name, secret) => ({ name, value: "", sensitive: true, secret });
const vault = (account) => ({ vault: { kind: "one_password", label: "Vault", config: { account } } });
const ids = ["sgood", "sbad", "snone", "soff", "soc", "socbad"];
const instances = { sgood: { driver: "claudeAgent", enabled: true, environment: [variable("LAB_TOKEN", ref("good"))] }, sbad: { driver: "claudeAgent", displayName: "Bad", enabled: true, environment: [variable("ONE", ref("missing")), variable("TWO", ref("missing2")), variable("THREE", ref("good"))] },
  snone: { driver: "pi", enabled: true, environment: [variable("ONE", ref("good", "nobody"))] }, soff: { driver: "pi", enabled: false, environment: [variable("ONE", ref("missing"))] },
  soc: { driver: "opencode", enabled: true, config: { serverUrl: "http://127.0.0.1:59", serverPassword: ref("good") } }, socbad: { driver: "opencode", enabled: true, config: { serverUrl: "http://127.0.0.1:59", serverPassword: ref("missing") } } };
const calm = (v) => JSON.stringify(v, (k, x) => k === "checkedAt" ? "AT" : x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const run = async (w) => {
  const s = await connect(process.env.LAB ?? "accounts", w), out = {}, set = (patch) => s.call("server.updateSettings", { patch });
  const look = async (name) => { const r = await s.call("server.refreshProviders", { instanceId: "sgood" }); for (const p of (r.value?.providers ?? []).filter((p) => ids.includes(p.instanceId))) out[`${name}:${p.instanceId}`] = { status: p.status, message: p.message, availability: p.availability, unavailableReason: p.unavailableReason, enabled: p.enabled, installed: p.installed, displayName: p.displayName, models: p.models.length, auth: p.auth }; };
  await set({ secretProviders: vault("lab.1password.invalid") });
  for (const id of ids) await s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "upsert", instanceId: id, instance: instances[id] } });
  await wait(9000); await look("first");
  out.check = await s.call("server.checkSecretSource", { source: ref("good") }); out.checkBad = await s.call("server.checkSecretSource", { source: ref("missing") }); out.checkNone = await s.call("server.checkSecretSource", { source: ref("good", "nobody") });
  out.reload = (await s.call("server.refreshProviders", { instanceId: "sbad", reloadSecrets: true })).error ?? "ok"; await look("reloaded");
  for (const id of ids) await s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "remove", instanceId: id } });
  s.close(); return out;
};
const [a, b] = await Promise.all(["orig", "blood"].map(run)); let bad = 0;
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (calm(a[k]) === calm(b[k])) console.log("same", k, process.env.SHOW ? calm(a[k]) : ""); else { bad++; console.log("DIFF", k, "\n  orig", calm(a[k]), "\n  blood", calm(b[k])); }
console.log(bad ? `${bad} differ` : "all same"); process.exit(0);
