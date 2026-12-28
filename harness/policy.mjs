// Compares how both servers judge a managed policy file.  export T3B_CASES=$(mktemp -d /tmp/t3b-policy.XXXX); node harness/policy.mjs make; blood test src/policy_tests.blood; node harness/policy.mjs check
import { WORK } from "./where.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
const W = WORK, DIR = `${process.env.T3B_CASES}/policies`;
const S = (settings, limits) => ({ schemaVersion: 1, organization: "Acme", settings, ...(limits ? { limits } : {}) });
const one = (k, value, locked = true, limits) => S({ [k]: { value, locked } }, limits);
const L = (limits) => ({ schemaVersion: 1, organization: "Acme", limits });
const pin = (d, v, more = {}) => L({ ...more, providers: { instances: { [d]: v } } });
const cases = [
  JSON.parse(readFileSync(`${W}/ref/t3code/apps/server/src/policy/fixtures/current.json`)), JSON.parse(readFileSync(`${W}/ref/t3code/apps/server/src/policy/fixtures/v0.1.14.json`)), JSON.parse(readFileSync(`${W}/ref/t3code/apps/server/src/policy/fixtures/v0.1.16.json`)),
  { limits: { updates: { allowNightly: false, mode: "off" }, clients: ["desktop"], maxRuntimeMode: "auto" }, organization: "  Acme  ", schemaVersion: 1 },
  {}, [], 5, { schemaVersion: 2, organization: "A" }, { schemaVersion: 1, organization: "" }, { schemaVersion: 1, organization: "A", more: 1 }, L({ nobody: false }), L({ clients: [] }), L({ clients: ["phone"] }), L({ maxRuntimeMode: "yolo" }),
  L({ updates: { mode: "off", feedUrl: "http://x" } }), L({ updates: { mode: "auto", feedUrl: "https://x/y?t=1", allowNightly: true } }), one("a..b", 1), one("", 1), one("nobody", 1), one("projectSettingsOverrides", {}), one("observability", {}), one("observability.otlpTracesUrl", ""), one("compactIdleThreads", true),
  one("storageCleanup", {}), one("storageCleanup.worktreeAfterDays", 3), one("storageCleanup.logsAfterDays", 3), one("storageCleanup.logsAfterDays", "x"), one("storageCleanup.nobody", 3), one("defaultAutoPull", "yes"), one("defaultAutoPull", true, false), one("environmentName", "  Box "), one("environmentName", "Box"),
  one("providerInstances.codex", { driver: "codex", enabled: false }), one("providerInstances.codex", { driver: "codex" }, false), one("providerInstances.codex.enabled", false), one("providerInstances", { codex: { driver: "codex" } }, false), one("providerInstances", {}, false),
  one("defaultModelSelection.model", "m"), one("worktreeCleanup.mode", "off"), one("worktreeCleanup", { mode: "off" }), one("environmentIcon", "laptop"), one("cloudSpeechCredentials.openai", "sk-made-up"), one("mcpServers.x", { transport: { type: "stdio", command: "c", env: [{ name: "A", value: "v", sensitive: true }] } }), one("mcpServers.x", { transport: { type: "stdio", command: "c", env: [{ name: "A", value: "v" }] } }), one("mcpServers.x", { transport: { type: "stdio", command: "c" } }, false),
  one("defaultRuntimeMode", "full-access", true, { maxRuntimeMode: "auto" }), one("defaultRuntimeMode", "auto", false, { maxRuntimeMode: "auto" }), one("linkedEnvironmentsEnabled", false), one("linkedEnvironmentsEnabled", true), one("linkedEnvironmentsEnabled", false, true, { linkedEnvironments: true }), one("idleCompaction", "off"), one("backgroundActivity.profile", "performance"), one("backgroundActivity.profile", "nope"), one("sourceControlHosts.github", { tokens: { "github.com": "made-up" } }), one("automaticGitFetchInterval", 1.5), one("sidebarAutoSettleAfterDays", null), one("snoozePresets", []), one("favorites", [], false), one("textGenerationModelSelection.model", "x", false),
  L({ providers: { allowedDrivers: ["grok", "codex"] } }), L({ providers: { allowedDrivers: ["nobody"] } }), L({ providers: { allowedDrivers: [] } }), L({ providers: { allowedDrivers: ["bad driver"] } }), pin("nobody", { locked: true }), pin("cursor", { locked: true, launchArgs: "--x" }), pin("acpRegistry", { locked: true, binaryPath: "/x" }), pin("claudeAgent", { locked: true, environment: [{ name: "A", value: "1" }, { name: "A", value: "2" }] }), pin("claudeAgent", { locked: true, environment: [{ name: "1A", value: "1" }] }), pin("codex", { locked: false, launchArgs: "  " }), pin("codex", { locked: false, launchArgs: "\"open" }), pin("codex", { locked: true, launchArgs: "--a 'b c'", environment: [{ name: "CODEX_HOME", value: "/x" }] }), pin("grok", { locked: true }), pin("opencode", { locked: true, binaryPath: " /x " }, { maxRuntimeMode: "auto" }), pin("codex", { binaryPath: "/x" }),
];
if (process.argv[2] === "make") { mkdirSync(DIR, { recursive: true }); cases.forEach((c, i) => writeFileSync(`${DIR}/${i}.json`, JSON.stringify(c))); writeFileSync(`${DIR}/${cases.length}.json`, "{ nope"); }
else {
  const mine = readFileSync(`${DIR}/out`, "utf8").split("\n"), dir = `${DIR}/home`;
  let same = 0;
  for (let i = 0; i <= cases.length; i++) {
    let text;
    try { text = execFileSync(process.execPath, [`${W}/ref/app/apps/server/dist/bin.mjs`, "policy", "check", `${DIR}/${i}.json`], { env: { HOME: dir, PATH: "/usr/bin:/bin", T3CODE_HOME: dir, T3CODE_TELEMETRY_ENABLED: "false" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 }); } catch (e) { text = `${e.stdout}${e.stderr}`; }
    const got = /fingerprint (\w+)/.exec(text)?.[1] ?? /policy\.json|json: ([\s\S]*?)\. It will not start/.exec(text)?.[1] ?? text.slice(0, 300);
    if (got === mine[i]) same++; else console.log(`DIFF ${i} ${JSON.stringify(cases[i])?.slice(0, 160)}\n   orig  ${got}\n   blood ${mine[i]}`);
  }
  console.log(`${same} of ${cases.length + 1} same`);
}
