// The ways a client asks for the agents again, compared: the answer, and what went to the network for the model catalog.
import { existsSync, mkdirSync, readFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, wait = (ms) => new Promise((r) => setTimeout(r, ms)), lines = (w) => (existsSync(`${L}/net.${w}.jsonl`) ? readFileSync(`${L}/net.${w}.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const plain = (v, w) => JSON.stringify(sorted(v)).replaceAll(`${L}/${w}`, "BASE").replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "TIME");
const differ = (a, b, at = "") => { if (JSON.stringify(a) === JSON.stringify(b)) return; if (a && b && typeof a === "object" && typeof b === "object") for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differ(a[k], b[k], `${at}.${a[k]?.instanceId ?? k}`); else console.log(`   ${at}\n      orig  ${JSON.stringify(a)}\n      blood ${JSON.stringify(b)}`); };
const asks = { catalog: { modelCatalogOnly: true }, limits: { limitsOnly: true, instanceId: "codex" }, omit: { omitProviders: true, instanceId: "codex" }, demand: { workspaceSnapshotsOnDemand: true, usageLimitsCommand: true }, folder: { workspaceSnapshotsOnDemand: true, instanceId: "codex", cwd: `${L}/proj` }, folderNames: { workspaceSnapshotsOnDemand: true, providerCatalogsOnDemand: true, machineCatalog: true, instanceId: "claudeAgent", cwd: `${L}/proj` }, unknown: { instanceId: "nobody" } };
mkdirSync(`${L}/proj`, { recursive: true }); let bad = 0; const S = {}; for (const w of ["orig", "blood"]) S[w] = await connect(process.env.LAB ?? "accounts", w);
for (const [name, p] of Object.entries(asks)) {
  const [a, b] = await Promise.all(["orig", "blood"].map(async (w) => { const from = lines(w).length, r = await S[w].call("server.refreshProviders", p); await wait(500); return plain({ r: r.error ?? r.value, net: lines(w).slice(from).map((x) => `${x.host}${x.path}`) }, w); }));
  if (a === b) console.log("same", name, process.env.SHOW ? a : ""); else { bad++; console.log("DIFF", name); differ(JSON.parse(a), JSON.parse(b)); }
}
// The user's npm answers for the registry; when it finds nothing, the public one is not asked behind its back.
{ const [a, b] = ["orig", "blood"].map((w) => lines(w).filter((x) => x.host === "registry.npmjs.org" && /claude-code\/latest/.test(x.path)).length); if (a === b) console.log("same", "npm"); else { bad++; console.log("DIFF", "npm", a, b); } }
console.log(bad ? `${bad} differ` : "all same"); process.exit(0);
