// Restarts both servers of a lab under made-up policies and compares what clients see.  node harness/policy-live.mjs LAB
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { connect, labs } from "./t3.mjs";
const lab = process.argv[2], L = `${labs}/${lab}`, sh = (...a) => execFileSync(new URL("lab.sh", import.meta.url).pathname, [lab, ...a], { stdio: "ignore" }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = { orig: readFileSync(`${L}/orig.port`, "utf8").trim(), blood: readFileSync(`${L}/blood.port`, "utf8").trim() };
const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
const plain = (v) => JSON.stringify(sorted(v)).replaceAll(`${L}/orig`, "DIR").replaceAll(`${L}/blood`, "DIR").replace(/"traceId":"\w+"/g, "").replace(/"stack":"(?:[^"\\]|\\.)*",?/g, "");
let same = 0, odd = 0; const compare = (what, a, b) => { a = plain(a); b = plain(b); if (a === b) same++; else { odd++; let i = 0; while (a[i] === b[i]) i++; i = Math.max(0, i - 60); console.log(`DIFF ${what}\n   orig  ${a.slice(i, i + 400)}\n   blood ${b.slice(i, i + 400)}`); } };
async function restart(policy) {
  if (policy) { writeFileSync(`${L}/policy.json`, JSON.stringify(policy)); writeFileSync(`${L}/env`, `T3CODE_DEV_MANAGED_POLICY_PATH=${L}/policy.json`); } else rmSync(`${L}/env`, { force: true });
  for (const w of ["orig", "blood"]) {
    const pid = existsSync(`${L}/${w}.pid`) && Number(readFileSync(`${L}/${w}.pid`)); if (pid) { try { process.kill(pid); } catch {} for (let i = 0; i < 100; i++) { try { process.kill(pid, 0); await sleep(100); } catch { break; } } rmSync(`${L}/${w}.pid`, { force: true }); }
    sh(w, port[w]);
    for (let i = 0; i < 100; i++) { await sleep(200); try { if ((await fetch(`http://127.0.0.1:${port[w]}/.well-known/t3/environment`)).ok) break; } catch {} }
  }
}
const both = async (f) => [await f("orig"), await f("blood")];
const clear = () => { for (const w of ["orig", "blood"]) rmSync(`${L}/${w}/userdata/settings.json`, { force: true }); };
const P = (settings, limits, more) => ({ schemaVersion: 1, organization: "Acme", ...(settings ? { settings } : {}), ...(limits ? { limits } : {}), ...more });
const lock = (value) => ({ value, locked: true }), give = (value) => ({ value, locked: false });
async function rpc(name, policy, patches) {
  clear(); await restart(policy);
  const s = { orig: await connect(lab, "orig"), blood: await connect(lab, "blood") };
  const pick = (c) => { const v = c.value ?? c; return v.managedPolicy === undefined && v.settings ? { settings: v.settings } : { managedPolicy: v.managedPolicy, settings: v.settings }; };
  compare(`${name}: config`, ...(await both(async (w) => { const r = await s[w].call("server.getConfig"); return pick(r); })));
  for (const p of patches) { compare(`${name}: ${JSON.stringify(p).slice(0, 200)}`, ...(await both((w) => s[w].call("server.updateSettings", p.patch ? p : { patch: p })))); compare(`${name}: file after ${JSON.stringify(p).slice(0, 150)}`, ...(await both((w) => { try { return JSON.parse(readFileSync(`${L}/${w}/userdata/settings.json`, "utf8")); } catch { return null; } }))); }
  compare(`${name}: state`, ...(await both((w) => JSON.parse(readFileSync(`${L}/${w}/userdata/server-runtime.json`, "utf8")).managedPolicy).then((l) => l.map(({ source, ...x }) => x))));
  s.orig.close(); s.blood.close();
}
await rpc("locks", P({ environmentName: lock("Box"), defaultAutoPull: give(true), idleCompaction: lock("off"), backgroundActivity: lock({ schemaVersion: 1, profile: "battery-saver", overrides: {} }), defaultThreadEnvMode: lock("worktree"), storageCleanup: give({ logsAfterDays: 30 }), "agentFeedback.mode": lock("off") }, { maxRuntimeMode: "auto-accept-edits", webhookTasks: false, updates: { mode: "off", feedUrl: "https://x.invalid" } }, { supportUrl: "https://help.invalid" }), [
  { environmentName: "Mine" }, { environmentName: "Box" }, { environmentName: "Box", defaultTheme: "x" }, { defaultAutoPull: true }, { defaultAutoPull: false }, { defaultAutoPull: true }, { compactIdleThreads: true }, { idleCompaction: "off" }, { backgroundActivityProfile: "performance" }, { automaticGitFetchInterval: 1000 }, { agentFeedback: { mode: "auto" } }, { agentFeedback: { mode: "off" } },
  { projectSettingsOverrides: { p: { defaultThreadEnvMode: "local" } } }, { projectSettingsOverrides: { p: { defaultThreadEnvMode: "worktree", defaultRuntimeMode: "full-access" } } }, { projectAutoPullOverrides: { p: true } }, { defaultRuntimeMode: "full-access" }, { defaultRuntimeMode: "approval-required" }, { storageCleanup: { logsAfterDays: 30 } }, { storageCleanup: { logsAfterDays: 5 } }, { storageCleanup: { worktreeAfterDays: 9 } },
  { providerInstances: { claudeAgent: { driver: "claudeAgent", config: { binaryPath: "/x" } } } }, { providerInstances: { claudeAgent: { driver: "claudeAgent", environment: [{ name: "A", value: "1" }] } } }, { providerInstances: { claudeAgent: { driver: "claudeAgent", displayName: "Mine" } } },
]);
await rpc("pins", P(null, { providers: { allowedDrivers: ["codex", "claudeAgent"], instances: { claudeAgent: { locked: true, binaryPath: "/opt/claude", environment: [{ name: "CLAUDE_CONFIG_DIR", value: "/c" }, { name: "B", value: "2" }] }, codex: { locked: false, launchArgs: "--strict-config", environment: [{ name: "HTTPS_PROXY", value: "http://gateway" }] } } } }), [
  { providerInstances: { cursor: { driver: "cursor", enabled: true } } }, { providerInstances: { cursor: { driver: "cursor", enabled: false } } }, { patch: {}, providerInstanceMutation: { operation: "create", instanceId: "mine", instance: { driver: "opencode", enabled: true } } }, { providerInstances: { claudeAgent: { driver: "claudeAgent", config: { binaryPath: "/x" } } } },
  { providerInstances: { claudeAgent: { driver: "claudeAgent", displayName: "C", config: { binaryPath: "/opt/claude", homePath: "" }, environment: [{ name: "CLAUDE_CONFIG_DIR", value: "/c", sensitive: false }, { name: "B", value: "2", sensitive: false }, { name: "Z", value: "9", sensitive: false }] } } },
  { providerInstances: { claudeAgent: { driver: "claudeAgent", environment: [{ name: "B", value: "3" }] } } }, { providerInstances: { claudeAgent: { driver: "claudeAgent", config: { homePath: "/h" } } } }, { providerInstances: { codex: { driver: "codex", config: { launchArgs: "--mine" }, environment: [{ name: "HTTPS_PROXY", value: "mine" }] } } }, { providerInstances: { codex: { driver: "codex", environment: [{ name: "T3CODE_CODEX_LAUNCH_ARGS", value: "x" }] } } },
  { projectSettingsOverrides: { p: { providerInstances: { cursor: { enabled: true } } } } }, { projectSettingsOverrides: { p: { providerInstances: { claudeAgent: { enabled: true } } } } }, { textGenerators: { g: { kind: "anthropic", baseUrl: "https://a.invalid", apiKey: "" } } }, { reviewGuideModelSelection: { instanceId: "cursor", model: "m" } }, { textGenerationModelSelection: { instanceId: "cursor", model: "m" } }, { patch: {}, providerInstanceMutation: { operation: "remove", instanceId: "claudeAgent" } },
]);
await rpc("ceiling", P(null, { maxRuntimeMode: "auto", providers: { instances: { codex: { locked: false, binaryPath: "/pinned" } } } }), [
  { providerInstances: { codex: { driver: "codex", config: { binaryPath: "/pinned" } } } }, { providerInstances: { codex: { driver: "codex", config: { homePath: "/x" } } } }, { providerInstances: { codex: { driver: "codex", config: { setupMode: "managed" } } } }, { providerInstances: { codex: { driver: "codex", config: { setupMode: "existing" }, environment: [{ name: "K", value: "v" }] } } }, { providerInstances: { pi: { driver: "pi", enabled: true, config: { launchArgs: "" } } } },
]);
// Without remote clients: what was paired goes, and nothing new pairs.
const jar = Object.fromEntries(["orig", "blood"].map((w) => [w, readFileSync(`${L}/${w}.cookie`, "utf8")]));
await restart(P(null, { clients: ["local-browser"] }));
const at = (w) => `http://127.0.0.1:${port[w]}`, H = { "content-type": "application/json" };
compare("old session", ...(await both(async (w) => { const v = await (await fetch(`${at(w)}/api/auth/session`, { headers: { cookie: jar[w] } })).json(); return v.authenticated; })));
const cookie = {}; for (const w of ["orig", "blood"]) { const code = readFileSync(`${L}/${w}.log`, "utf8").match(/token=(\w+)/)?.[1]; const r = await fetch(`${at(w)}/api/auth/browser-session`, { method: "POST", headers: H, body: JSON.stringify({ credential: code }) }); cookie[w] = r.headers.get("set-cookie")?.split(";")[0]; if (!cookie[w]) console.log(w, "no startup code", r.status); }
compare("pairing", ...(await both(async (w) => { const r = await fetch(`${at(w)}/api/auth/pairing-token`, { method: "POST", headers: { ...H, cookie: cookie[w] }, body: "{}" }); return [r.status, r.headers.get("content-type"), await r.text()]; })));
await restart(null); clear();
console.log(`${same} same, ${odd} different`);
