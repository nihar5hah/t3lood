// Compares how both servers of the lab "accounts" write a commit message: the answer, and what the agent's program was started with.
//   node harness/accounts-text.mjs [CASE ..]      needs accounts-fake.mjs installed in the lab
import { execFileSync } from "node:child_process"; import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a], { cwd, encoding: "utf8" });
const pick = (instanceId, model, options) => ({ instanceId, model, ...(options ? { options } : {}) });
const codex = pick("codex", "gpt-6-luna"), claude = pick("claudeAgent", "claude-haiku-5-5");
const cloud = { claude: { models: [{ value: "default", displayName: "Default", description: "" }, { value: "haiku", displayName: "Haiku", description: "", resolvedModel: "us.anthropic.claude-haiku-5-5-v1:0" }] } };
// name: [settings patch, mode.json, files in the folder]
const cases = {
  codex: [{ textGenerationModelSelection: codex }, {}],
  codexOptions: [{ textGenerationModelSelection: pick("codex", "gpt-5.4-mini", [{ id: "reasoningEffort", value: "high" }, { id: "serviceTier", value: "fast" }]) }, {}],
  codexArgs: [{ textGenerationModelSelection: codex, providerInstances: { codex: { driver: "codex", enabled: true, config: { launchArgs: "--search -cfoo=1 --enable plugins --enable x --profile work --strict-config -c mcp_servers={}", customModels: ["gpt-6-luna"] } } } }, {}],
  codexFails: [{}, { codex: { fail: "stream error: no", code: 2 } }],
  codexBad: [{}, { codex: { answer: "{\"subject\":1}" } }],
  codexNoList: [{}, { codex: { mcpCode: 1 } }],
  claude: [{ textGenerationModelSelection: claude, providerInstances: { codex: { driver: "codex", enabled: true, config: {} } } }, {}],
  claudeOptions: [{ textGenerationModelSelection: pick("claudeAgent", "claude-opus-5-5", [{ id: "effort", value: "high" }, { id: "fastMode", value: true }, { id: "contextWindow", value: "1m" }, { id: "thinking", value: false }]) }, { claude: { array: true } }],
  claudeArgs: [{ textGenerationModelSelection: claude, providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: { launchArgs: "--settings '{\"model\":\"x\",\"env\":{\"A\":\"1\"}}' --verbose" } } } }, {}],
  claudeArgsBad: [{ providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: { launchArgs: "--settings nowhere.json" } } } }, {}],
  claudeFails: [{ providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: {} } } }, { claude: { out: { type: "result", is_error: true, result: "Credit balance is too low" } } }],
  claudeOld: [{}, { claude: { noFlag: true } }],
  // On another cloud Claude Code takes other names, but only where the folder's settings agree with those of the check.
  cloud: [{ textGenerationModelSelection: claude, providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: { customModels: ["cloud-1"] } } } }, cloud],
  cloudFolder: [{}, cloud, { ".claude/settings.json": { env: { ANTHROPIC_DEFAULT_HAIKU_MODEL: "x" } } }],
  cloudOther: [{}, cloud, { ".claude/settings.local.json": { env: { OTHER: "x" }, model: "opus" } }],
  cloudUnknown: [{ providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: { customModels: ["cloud-2"] } } } }, { claude: { models: [{ value: "haiku", displayName: "Haiku", resolvedModel: "claude-haiku-5-5" }] } }],
  claudeUnknown: [{ textGenerationModelSelection: pick("claudeAgent", "custom-thing", [{ id: "effort", value: "low" }, { id: "thinking", value: true }]) }, {}],
  fallbackOff: [{ textGenerationModelSelection: codex, sourceControlWriterModelSelection: pick("claudeAgent", "claude-haiku-5-5"), providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: false, config: {} } } }, {}],
  fallbackMissing: [{ sourceControlWriterModelSelection: null, textGenerationModelSelection: codex, providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: {} }, codex: { driver: "codex", enabled: true, config: { binaryPath: "/nowhere/codex" } } } }, {}],
  fallbackNone: [{ providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: { binaryPath: "/nowhere/claude" } } } }, {}],
  pi: [{ textGenerationModelSelection: pick("pi", "anthropic/claude-x", [{ id: "thinking", value: "high" }]), providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true, config: {} }, codex: { driver: "codex", enabled: true, config: {} }, pi: { driver: "pi", enabled: true, config: { launchArgs: "--theme dark -e x" } } } }, {}],
  piDefault: [{ textGenerationModelSelection: pick("pi", "default") }, {}],
  piError: [{}, { pi: { error: "401 bad key sk-123" } }],
  piNoModel: [{ textGenerationModelSelection: pick("pi", "anthropic/claude-x") }, { pi: { noModel: "unknown model" } }],
  piSlug: [{ textGenerationModelSelection: pick("pi", "claude-zz") }, {}],
  piEmpty: [{ textGenerationModelSelection: pick("pi", "default") }, { pi: { empty: true } }],
  muse: [{ textGenerationModelSelection: pick("muse", "default"), providerInstances: { muse: { driver: "muse", enabled: true, config: {} } } }, {}],
  museOptions: [{ textGenerationModelSelection: pick("muse", "muse-large", [{ id: "reasoningEffort", value: "high" }]) }, {}],
  museQuota: [{}, { muse: { error: { kind: "modelError", message: "no", quota: {} } } }],
  museError: [{}, { muse: { error: { kind: "authRequired", message: "no" } } }],
  museBad: [{}, { muse: { answer: "Sorry." } }],
  oc: [{ textGenerationModelSelection: pick("opencode", "openai/gpt-x", [{ id: "variant", value: "high" }]), providerInstances: { opencode: { driver: "opencode", enabled: true, config: {} } } }, {}],
  ocAsk: [{ textGenerationModelSelection: pick("opencode", "openai/gpt-x") }, { opencode: { ask: true } }],
  ocError: [{}, { opencode: { error: { type: "provider.free-limit", message: "x" } } }],
  ocError2: [{}, { opencode: { error: { type: "provider.api", message: "x", status: 500 } } }],
  ocStop: [{}, { opencode: { stop: true } }],
  ocEmpty: [{}, { opencode: { empty: true } }],
  ocNoSession: [{}, { opencode: { noSession: true } }],
  ocSlug: [{ textGenerationModelSelection: pick("opencode", "x") }, {}],
  oc1: [{ textGenerationModelSelection: pick("opencode", "openai/gpt-x", [{ id: "variant", value: "high" }, { id: "agent", value: "build" }]), providerInstances: { opencode: { driver: "opencode", enabled: true, config: { customModels: ["a/b"] } } } }, { opencode: { version: "1.18.0" } }],
  oc1Variant: [{ textGenerationModelSelection: pick("opencode", "openai/gpt-x", [{ id: "variant", value: "gone" }]) }, { opencode: { version: "1.18.0" } }],
  oc1Error: [{}, { opencode: { version: "1.18.0", error: { name: "APIError", data: { message: "x", statusCode: 429 } } } }],
  oc1Empty: [{}, { opencode: { version: "1.18.0", empty: true } }],
  oc1NoSession: [{}, { opencode: { version: "1.18.0", noSession: true } }],
  cursor: [{ textGenerationModelSelection: pick("cursor", "composer-2.5", [{ id: "effort", value: "high" }]), providerInstances: { cursor: { driver: "cursor", enabled: true, config: {}, environment: [{ name: "CURSOR_API_KEY", value: "lab-key", sensitive: false }] } } }, {}],
  cursorAuto: [{ textGenerationModelSelection: pick("cursor", "auto") }, {}],
  cursorLimit: [{}, { cursor: { status: "error", error: { name: "RateLimitError", message: "x" } } }],
  cursorError: [{}, { cursor: { status: "error", error: { name: "Error", message: "x" } } }],
  cursorStop: [{}, { cursor: { status: "cancelled" } }],
  cursorEmpty: [{}, { cursor: { answer: " " } }],
  cursorBad: [{}, { cursor: { answer: "{\"subject\":1}" } }],
  cursorSend: [{}, { cursor: { stage: "send" } }],
  cursorNoKey: [{ providerInstances: { cursor: { driver: "cursor", enabled: true, config: {} } } }, {}],
  acp: [{ textGenerationModelSelection: pick("mine", "two"), providerInstances: { opencode: { driver: "opencode", enabled: false, config: {} }, mine: { driver: "acpRegistry", enabled: true, config: { source: "local", commandPath: `${L}/bin/acp` } } } }, {}],
  acpDefault: [{ textGenerationModelSelection: pick("mine", "default") }, {}],
  acpPermission: [{}, { acp: { permission: true } }],
  acpEmpty: [{}, { acp: { empty: true } }],
  acpError: [{}, { acp: { error: { code: -32603, message: "boom" } } }],
  acpRefuse: [{ textGenerationModelSelection: pick("mine", "two") }, { acp: { refuse: true } }],
  ...(existsSync(`${L}/more-cases.json`) ? JSON.parse(readFileSync(`${L}/more-cases.json`, "utf8")) : {}),
};
// OpenCode's own client writes a member that is not there as null. A failure's `cause` is for logs only; the original's Claude SDK puts its version into the server's own environment.
const plain = (v) => JSON.stringify(v, (k, x) => ["CLAUDE_AGENT_SDK_VERSION", "traceId", "spanId", "sampled"].includes(k) || (k === "id" && typeof x === "number") || (k === "cause" && !Array.isArray(x)) || x === null ? undefined : x, 1).replaceAll(`${L}/text-orig`, "CWD").replaceAll(`${L}/text-blood`, "CWD").replace(/%2Ftext-(orig|blood)/g, "%2FCWD").replaceAll(`${L}/orig`, "BASE").replaceAll(`${L}/blood`, "BASE").replace(/\/(private\/)?tmp\/[^"\s]*?(schema|settings|answer|codex-output|codex-schema)[^"\s]*/g, (_, __, k) => "TMP/" + k.replace("codex-output", "answer").replace("codex-schema", "schema")).replace(/--port=\d+/g, "--port=N").replace(/Committed \w+/g, "Committed SHA").replace(/"commitSha": "\w+"|"(commandId|turnId|sessionId|idempotencyKey)": "[^"]*"/g, "ID").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "UUID").replace(/"\/(private\/)?(tmp|var)\/[^"]*"/g, '"TMP"');
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases);
const s = {}; for (const w of ["orig", "blood"]) {
  if (!existsSync(`${L}/text-${w}`)) git(L, "clone", "-q", `${L}/proj`, `text-${w}`);
  s[w] = await connect(process.env.LAB ?? "accounts", w);
}
let n = Date.now(), bad = 0;
for (const name of names) {
  const [patch, mode, files] = cases[name], out = {};
  writeFileSync(`${L}/mode.json`, JSON.stringify(mode));
  for (const w of ["orig", "blood"]) {
    const cwd = `${L}/text-${w}`, r = await s[w].call("server.updateSettings", { patch });
    if (r._tag !== "Success") console.log(name, w, "settings", JSON.stringify(r).slice(0, 300));
    if (patch.providerInstances) { await new Promise((ok) => setTimeout(ok, 700)); await s[w].call("server.refreshProviders", {}); }
    rmSync(`${L}/calls.${w}.jsonl`, { force: true });
    writeFileSync(`${cwd}/${name}.txt`, "x\n"); for (const [f, v] of Object.entries(files ?? {})) { mkdirSync(`${cwd}/.claude`, { recursive: true }); writeFileSync(`${cwd}/${f}`, JSON.stringify(v)); } git(cwd, "add", "-A"); const seen = [];
    const done = await s[w].stream("git.runStackedAction", { actionId: `${name}-${n}`, cwd, action: "commit" }, (v) => { if (/fail|done|finish/.test(v.kind ?? v.type ?? v._tag ?? "")) seen.push(v); }).done;
    const calls = existsSync(`${L}/calls.${w}.jsonl`) ? readFileSync(`${L}/calls.${w}.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    git(cwd, "reset", "-q", "--hard", "HEAD"); git(cwd, "clean", "-qfd");
    try { git(cwd, "log", "-1", "--format=%s%n%b"); git(cwd, "reset", "-q", "--hard", "origin/main"); } catch {}
    out[w] = plain({ calls, seen, done: done._tag === "Success" ? "ok" : done });
  }
  if (out.orig === out.blood) console.log(`same   ${name}`); else { bad++; mkdirSync("/tmp/t3b-accounts", { recursive: true }); console.log(`DIFFER ${name}`); for (const w of ["orig", "blood"]) writeFileSync(`/tmp/t3b-accounts/${name}.${w}.json`, out[w] + "\n"); }
}
writeFileSync(`${L}/mode.json`, "{}"); for (const w of ["orig", "blood"]) s[w].close();
process.exit(bad ? 1 : 0);
