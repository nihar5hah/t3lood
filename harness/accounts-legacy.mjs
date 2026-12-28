// Settings files of older builds (`providers`), read while both servers run: the instances they become, and the file left behind.
//   node harness/accounts-legacy.mjs [CASE ..]      SHOW=1 prints the original's answers
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), only = process.argv.slice(2), dir = (w) => `${labs}/${process.env.LAB ?? "accounts"}/${w}/userdata`, file = (w) => `${dir(w)}/settings.json`, sql = (w, q) => execFileSync("sqlite3", ["-cmd", ".timeout 5000", `${dir(w)}/statev2.sqlite`, q]);
const cases = {
  plain: { providers: { codex: { enabled: false, homePath: "/tmp/none" }, claudeAgent: { enabled: true }, pi: { binaryPath: "pi-x" }, cursor: {}, muse: { enabled: true } } },
  kept: { providers: { codex: { homePath: "/tmp/none", enabled: false }, claudeAgent: { launchArgs: "--a" }, opencode: { serverUrl: "http://127.0.0.1:59" } }, providerInstances: { codex: { driver: "codex", enabled: false }, claudeAgent: { driver: "pi", enabled: false }, opencode: { driver: "opencode", enabled: false, config: { binaryPath: "oc" } } } },
  odd: { providers: { "": {}, "Bad Kind": { a: 1 }, codex: null, claudeAgent: [], pi: 3, other: { x: { y: 1 } }, grok: { enabled: "yes" } } },
  history: { history: true, providers: { cursor: { binaryPath: "c" } }, providerInstances: { used: { driver: "opencode" }, unused: { driver: "opencode" }, usedPi: { driver: "pi" } } },
  historyOff: { history: true, providers: { cursor: { enabled: false } } }, historyOnly: { history: true, providers: {} },
  list: { providers: [] }, text: { providers: "x" }, names: { providerInstances: { a: { driver: "cursor", enabled: false, displayName: "Cursor" }, b: { driver: "grok", enabled: false, displayName: "Grok" } } },
  path: { providerInstances: { a: { driver: "codex", enabled: false, binaryPath: "/x/codex" }, b: { driver: "codex", enabled: false, binaryPath: "/x/codex", config: { binaryPath: "/y" } } } },
};
const sorted = (v) => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x), out = { orig: {}, blood: {} };
await Promise.all(["orig", "blood"].map(async (w) => {
  const s = await connect(process.env.LAB ?? "accounts", w), kept = readFileSync(file(w), "utf8"), clear = "delete from provider_session_runtime where thread_id like 'legacy-%'";
  try { for (const [name, { history, ...c }] of Object.entries(cases).filter(([k]) => !only.length || only.includes(k))) {
    sql(w, clear); if (history) sql(w, "insert into provider_session_runtime(thread_id, provider_name, adapter_key, status, last_seen_at, provider_instance_id) values ('legacy-1','cursor','cursor','stopped','2026-01-01T00:00:00.000Z',null),('legacy-2','opencode','opencode','stopped','2026-01-01T00:00:00.000Z','used'),('legacy-3','pi','pi','stopped','2026-01-01T00:00:00.000Z','usedPi')");
    writeFileSync(file(w), JSON.stringify({ ...c, usageHistoryRetentionDays: 90 })); await wait(3500);
    const v = (await s.call("server.getSettings", {})).value, f = JSON.parse(readFileSync(file(w), "utf8")); out[w][name] = sorted({ now: v?.providerInstances, text: v?.textGenerationModelSelection, file: f });
  } } finally { sql(w, clear); writeFileSync(file(w), kept); await wait(2500); s.close(); } }));
let bad = 0; for (const k of Object.keys(out.orig)) if (out.orig[k] === out.blood[k]) console.log("same", k, process.env.SHOW ? out.orig[k] : ""); else { bad++; console.log("DIFF", k, "\n  orig ", out.orig[k], "\n  blood", out.blood[k]); }
console.log(bad ? `${bad} differ` : "all same"); process.exit(0);
