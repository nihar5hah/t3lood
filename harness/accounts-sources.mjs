// Usage limits from outside sources, compared: what clients get, what the hub is asked, and spending a reset.
//   node harness/accounts-sources.mjs [CASE ..]
import { existsSync, readFileSync, writeFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const setMode = (hub) => { let m = {}; try { m = JSON.parse(readFileSync(`${L}/mode.json`, "utf8")); } catch {} writeFileSync(`${L}/mode.json`, JSON.stringify({ ...m, hub })); };
const read = (f) => existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const hub = { kind: "cliproxy", url: "https://hub.invalid/panel/management.html", managementKey: "lab-key", enabled: true }, quota = { kind: "http", url: "https://quota.invalid/q", managementKey: "", enabled: true };
const ref = { provider: "vault", reference: "op://Lab/hub/key" }, credit = { sourceId: "h", accountId: "codex-a.json", creditId: "c1" };
const cases = {
  ok: ["ok", { h: { ...hub, label: "Lab hub" }, q: quota }], old: ["old", { h: { ...hub, url: "https://hub.invalid" } }], denied: ["denied", { h: hub }], moved: ["moved", { h: hub }], html: ["html", { h: hub }], odd: ["odd", { h: hub }],
  strange: ["strange", { h: { ...hub, url: "https://hub.invalid/s" } }], refused: ["refused", { h: { ...hub, url: "https://hub.invalid/r" } }], noKey: ["ok", { h: { ...hub, managementKey: "" } }], badUrl: ["ok", { h: { ...hub, url: "nothing" }, q: { ...quota, url: "ftp://x.invalid" }, r: { ...quota, url: "https://u:p@quota.invalid/" } }],
  dead: ["ok", { h: { ...hub, url: "http://127.0.0.1:59" }, q: { ...quota, url: "http://127.0.0.1:59/q" } }], quotaKey: ["ok", { q: { ...quota, managementKey: "tok", url: "https://quota.invalid/q?a=1" } }], quotaBad: ["quotaBad", { q: quota }], quotaMoved: ["quotaMoved", { q: quota }], quota500: ["quota500", { q: quota }],
  secret: ["ok", { h: { ...hub, managementKey: ref }, q: { ...quota, managementKey: ref } }], secretNone: ["ok", { h: { ...hub, managementKey: { ...ref, provider: "nobody" } }, q: { ...quota, managementKey: { ...ref, provider: "nobody" } } }], off: ["ok", { h: { ...hub, enabled: false } }],
  kept: ["ok", { h: hub }, "refused"], spend: ["ok", { h: hub }, credit], spendStuck: ["stuck", { h: hub }, credit], spendNone: ["none", { h: hub }, credit], spendAgain: ["again", { h: hub }, credit], spendNothing: ["nothing", { h: hub }, credit], spendOdd: ["consumeOdd", { h: hub }, credit],
  spendWho: ["ok", { h: hub }, { ...credit, accountId: "off.json" }], spendGone: ["ok", { h: hub }, { ...credit, sourceId: "zz" }], spendDenied: ["denied", { h: hub }, credit],
};
const calm = (v) => JSON.stringify(v, (k, x) => k === "checkedAt" ? "AT" : k === "resetsAt" || k === "nextExpiresAt" ? new Date(x).toISOString() : x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const both = await Promise.all(["orig", "blood"].map(async (w) => { const s = await connect(process.env.LAB ?? "accounts", w), o = { w, s }; s.stream("subscribeServerConfig", { usageLimitSources: true }, (v) => { const x = v.payload?.sources ?? v.config?.usageLimitSources; if (x) { o.got = x; o.n = (o.n ?? 0) + 1; } }); return o; }));
await wait(500);
for (const o of both) await o.s.call("server.updateSettings", { patch: { secretProviders: { vault: { kind: "one_password", label: "Vault", config: { account: "lab.1password.invalid" } } } } });
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases); let bad = 0;
for (const name of names) {
  const [m, sources, then] = cases[name]; setMode(m);
  const res = await Promise.all(both.map(async (o) => {
    const now = (await o.s.call("server.getSettings", {})).value.usageLimitSources, patch = Object.fromEntries(Object.keys(now).map((k) => [k, null]));
    await o.s.call("server.updateSettings", { patch: { usageLimitSources: patch } }); await wait(1500); o.mark = read(`${L}/net.${o.w}.jsonl`).length;
    const saved = await o.s.call("server.updateSettings", { patch: { usageLimitSources: sources } }); await wait(4000);
    const r = { saved: saved.error ?? "ok", first: o.got }; return r;
  }));
  if (then) { if (typeof then === "string") setMode(then); await Promise.all(both.map(async (o, i) => { res[i].then = typeof then === "string" ? await o.s.call("server.refreshProviders", { limitsOnly: true }) : await o.s.call("provider.consumeResetCredit", then); await wait(1200); res[i].after = o.got; })); }
  both.forEach((o, i) => { res[i].asked = read(`${L}/net.${o.w}.jsonl`).slice(o.mark).filter((x) => /hub|quota/.test(x.host) && x.host !== "raw.githubusercontent.com").map((x) => `${x.method} ${x.host}${x.path} ${["authorization", "accept", "content-type"].map((h) => h === "accept" && x.host !== "quota.invalid" ? "" : x.headers?.[h] ?? "-").join("|")} ${x.body ?? ""}`).sort(); });
  const [a, b] = res.map(calm); if (a === b) console.log("same", name); else { bad++; console.log("DIFF", name); for (const k of Object.keys(res[0])) if (calm(res[0][k]) !== calm(res[1][k])) console.log("  orig", k, calm(res[0][k]).slice(0, 1500), "\n  blood", k, calm(res[1][k]).slice(0, 1500)); }
}
setMode("ok"); for (const o of both) o.s.close(); console.log(bad ? `${bad} differ` : "all same"); process.exit(0);
