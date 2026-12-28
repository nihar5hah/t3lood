// OpenCode's second generation, compared: models and skills that change while its server runs, the user's own server, and an update that replaces the user's local service.
//   node harness/accounts-opencode.mjs [own|given|update ..]      SHOW=1 prints the original's answers
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { spawn } from "node:child_process"; import { fileURLToPath } from "node:url"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, wait = (ms) => new Promise((r) => setTimeout(r, ms)), only = process.argv.slice(2), fake = fileURLToPath(new URL("accounts-fake.mjs", import.meta.url));
const mode = (opencode) => writeFileSync(`${L}/mode.json`, JSON.stringify({ hub: "ok", chatgpt: "ok", opencode }));
const calls = (w) => (existsSync(`${L}/calls.${w}.jsonl`) ? readFileSync(`${L}/calls.${w}.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((c) => c.name === "opencode");
const tidy = (v) => (Array.isArray(v) ? v.map(tidy) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, tidy(v[k])])) : v);
const plain = (v, w) => (JSON.stringify(tidy(v)) ?? "").replaceAll(`${L}/oc-${w}`, "OC").replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/127\.0\.0\.1:\d+/g, "HOST").replace(/"(pid|expiresAt)":\d+/g, '"$1":0').replace(/\\"(pid|expiresAt)\\":\d+/g, '\\"$1\\":0').replace(/s\d{3,}/g, "sPID");
const model = (id, name) => ({ id, modelID: id, providerID: "openai", name, capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [{ id: "low" }], time: { released: 1767225600000 }, cost: [], status: "active", enabled: true, limit: { context: 1000, output: 100 } });
const at = (w, data) => ({ location: { directory: "/x", project: { id: "p", directory: "/x" } }, data });
const S = {}; for (const w of ["orig", "blood"]) S[w] = await connect(process.env.LAB ?? "accounts", w);
const put = (s, id, config, environment = []) => s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "upsert", instanceId: id, instance: { driver: "opencode", enabled: true, config, environment } } });
const drop = (s, id) => s.call("server.updateSettings", { patch: {}, providerInstanceMutation: { operation: "remove", instanceId: id } });
const seen = async (s, id, ok = () => true, ms = 12000) => { let p; for (const end = Date.now() + ms; Date.now() < end; await wait(200)) { p = (await s.call("server.getConfig", {})).value.providers.find((x) => x.instanceId === id); if (p && !/^Checking/.test(p.message ?? "") && ok(p)) break; } return p && { status: p.status, version: p.version, installedVersion: p.installedVersion, message: p.message, models: p.models.map((m) => [m.slug, m.name]), snaps: (p.workspaceSnapshots ?? []).map((x) => ({ cwd: x.cwd, models: x.models?.map((m) => m.slug), skills: x.skills?.map((k) => k.name), commands: x.slashCommands?.map((k) => k.name) })), advice: p.versionAdvisory && { status: p.versionAdvisory.status, latest: p.versionAdvisory.latestVersion, can: p.versionAdvisory.canUpdate } }; };
const live = async (w, s, id, more) => {
  const out = {}, cwd = `${L}/proj`; let n = Date.now(); const base = [model("one", "One")]; mode({ catalog: base });
  await more?.(); out.first = await seen(s, id, (p) => p.models.length > 0);
  const r = await s.call("server.refreshProviders", { instanceId: id, cwd }); out.asked = r.error ?? "ok"; out.folder = await seen(s, id, (p) => p.workspaceSnapshots?.length);
  // More models: every client is told without asking.
  mode({ catalog: [...base, model("two", "Two")], tell: { n: ++n, type: "model.updated" } }); out.models = await seen(s, id, (p) => p.models.length === 2 && p.workspaceSnapshots?.[0]?.models?.length === 2, 8000);
  mode({ catalog: [...base, model("two", "Two")], tell: { n: ++n, type: "model.updated" } }); await wait(1500); out.again = await seen(s, id);
  mode({ catalog: [...base, model("two", "Two")], other: { "/api/skill": at(w, [{ id: "k", name: "k", path: "/x/k/SKILL.md", description: "K", content: "" }]), "/api/command": at(w, [{ name: "c", description: "C", template: "c $1" }]) }, tell: { n: ++n, type: "skill.updated", extra: { location: { directory: cwd } } } });
  out.skills = await seen(s, id, (p) => p.workspaceSnapshots?.[0]?.skills?.length, 8000);
  mode({ catalog: [], tell: { n: ++n, type: "model.updated" } }); await wait(2500); out.none = await seen(s, id);
  mode({ catalog: [model("three", "Three")], tell: { n: ++n, type: "model.updated" } }); await wait(4000); out.last = await seen(s, id); if (process.env.DEEP) out.deep = (await s.call("server.getConfig", {})).value.providers.find((x) => x.instanceId === id);
  return out;
};
const cases = {
  own: async (w, s) => live(w, s, "oclive", () => put(s, "oclive", {})),
  given: async (w, s) => {
    const port = w === "orig" ? 14874 : 14875; mode({ catalog: [model("one", "One")] });
    const p = spawn(process.execPath, [fake, "opencode", "serve", `--port=${port}`], { env: { PATH: process.env.PATH, HOME: `${L}/home`, T3_LAB_NET: readFileSync(`${L}/net.${w}.port`, "utf8"), OPENCODE_PASSWORD: "made-up" }, stdio: "ignore" }); await wait(600);
    try { const o = await live(w, s, "oclive", () => put(s, "oclive", { serverUrl: `http://127.0.0.1:${port}`, serverPassword: "made-up" })); p.kill(); await wait(1500); const r = await s.call("server.refreshProviders", { instanceId: "oclive" }); o.gone = r.error ?? await seen(s, "oclive"); return o; } finally { p.kill(); }
  },
};
// The user's service runs 2.3.0; the program is updated to what the registry calls the latest.
const update = (change = {}) => async (w, s) => {
  const port = w === "orig" ? 14874 : 14875, home = `${L}/oc-${w}`, file = `${home}/opencode/service.json`, bin = `${home}/.opencode/bin/opencode`, out = {}; rmSync(home, { recursive: true, force: true }); mkdirSync(`${home}/opencode`, { recursive: true }); mkdirSync(`${home}/.opencode/bin`, { recursive: true });
  writeFileSync(bin, `#!/bin/sh\nexec ${process.execPath} ${fake} opencode "$@"\n`); chmodSync(bin, 0o755); writeFileSync(`${file}.last`, String(port));
  const next = change.next ?? "2.9.0", base = { version: "2.3.0", next, catalog: [model("one", "One")], pass: change.pass }; mode(base);
  const env = { PATH: process.env.PATH, HOME: `${L}/home`, T3_LAB_NET: readFileSync(`${L}/net.${w}.port`, "utf8") };
  const p = spawn(process.execPath, [fake, "opencode", "serve", "--service"], { env: { ...env, XDG_STATE_HOME: home }, stdio: "ignore" }); await wait(700);
  if (change.file) writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), ...change.file }));
  if (change.config) { mkdirSync(`${home}/conf`); writeFileSync(`${home}/conf/service.json`, JSON.stringify(change.config)); }
  try {
    await put(s, "oclive", { serverUrl: change.url?.(port) ?? `http://127.0.0.1:${port}`, serverPassword: "made-up", binaryPath: bin }, [{ name: "XDG_STATE_HOME", value: home, sensitive: false }, { name: "OPENCODE_CONFIG_DIR", value: `${home}/conf`, sensitive: false }]);
    out.first = await seen(s, "oclive", (x) => x.versionAdvisory?.latestVersion); const from = calls(w).length;
    const r = await s.call("server.updateProvider", { provider: "opencode", instanceId: "oclive" }, 100000), x = r.value?.providers.find((v) => v.instanceId === "oclive"); out.result = r.error ?? x?.updateState; out.after = await seen(s, "oclive");
    out.calls = calls(w).slice(from).filter((c) => !/^--version/.test(c.argv[0]) && !/GET/.test(c.request ?? "")).map((c) => ({ argv: c.argv, request: c.request, handoff: c.handoff, env: { ...c.env, OPENCODE_PTY_HANDOFF: undefined, CLAUDE_AGENT_SDK_VERSION: undefined, home: c.home } })); out.file = existsSync(file) && JSON.parse(readFileSync(file, "utf8")); out.left = existsSync(`${file}.pty-handoff`); out.moved = out.file && out.file.pid !== p.pid;
  } finally { p.kill(); if (existsSync(file)) try { process.kill(JSON.parse(readFileSync(file, "utf8")).pid); } catch {} }
  return out;
};
cases.update = update(); cases["update:pass"] = update({ pass: true }); cases["update:badPass"] = update({ pass: "bad" }); cases["update:config"] = update({ config: { env: { OPENCODE_LAB: "yes", XDG_STATE_HOME: "/nowhere" } } }); cases["update:localhost"] = update({ url: (p) => `http://localhost:${p}` }); cases["update:other"] = update({ file: { pid: 999999 } }); cases["update:same"] = update({ next: "2.3.0" });
// A worktree made here that is gone: the project's own folder answers in its place; a gone folder of nobody does not. Back again, it is read at once.
cases.gone = async (w, s) => {
  const root = `${L}/gone-${w}`, tree = `${L}/${w}/worktrees/gone/tree`, projectId = `project-gone-${Date.now()}`, threadId = `thread-gone-${Date.now()}`, by = { createdBy: "user", creationSource: "web" }, out = {}, id = "claudeAgent";
  for (const [d, k] of [[root, "own"]]) { mkdirSync(`${d}/.claude/skills/${k}`, { recursive: true }); writeFileSync(`${d}/.claude/skills/${k}/SKILL.md`, `---\nname: ${k}\ndescription: ${k}\n---\n`); }
  out.project = (await s.call("projects.mutate", { type: "project.create", commandId: `c1-${Date.now()}`, projectId, title: "Gone", workspaceRoot: root })).error ?? "ok";
  out.thread = (await s.call("orchestration.dispatchCommand", { type: "thread.create", commandId: `c2-${Date.now()}`, threadId, ...by, projectId, title: "x", modelSelection: { instanceId: id, model: "claude-opus-5-5" }, runtimeMode: "full-access", interactionMode: "default", branch: "b", worktreePath: tree })).error ?? "ok";
  const read = async (cwd) => { const r = await s.call("server.refreshProviders", { instanceId: id, cwd }); const x = r.value?.providers.find((p) => p.instanceId === id)?.workspaceSnapshots?.find((x) => x.cwd === cwd); return r.error ?? (x && { ...x, slashCommands: x.slashCommands.length, skills: x.skills.map((k) => k.name) }); };
  try { out.tree = await read(tree); out.nobody = await read(`${L}/${w}/worktrees/gone/none`); mkdirSync(tree, { recursive: true }); out.back = await read(tree); } finally { rmSync(`${L}/${w}/worktrees/gone`, { recursive: true, force: true }); await s.call("projects.mutate", { type: "project.delete", commandId: `c3-${Date.now()}`, projectId, force: true }); rmSync(root, { recursive: true, force: true }); }
  return JSON.parse(JSON.stringify(out).replaceAll(`${L}/${w}/`, "BASE/").replaceAll(`gone-${w}`, "gone"));
};
let bad = 0;
const diff = (a, b, at) => { if (a === b) return; const [x, y] = [a, b].map((v) => { try { return JSON.parse(v); } catch { return v; } }); if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diff(JSON.stringify(x[k]), JSON.stringify(y[k]), `${at}.${k}`); } else console.log(`   ${at}\n      orig  ${a}\n      blood ${b}`); };
for (const [name, run] of Object.entries(cases).filter(([k]) => !only.length || only.some((o) => k === o || (o.endsWith("*") && k.startsWith(o.slice(0, -1)))))) {
  const r = {}; for (const w of ["orig", "blood"]) { try { r[w] = plain(await run(w, S[w]), w); } catch (e) { r[w] = JSON.stringify(String(e.stack ?? e)); } await drop(S[w], "oclive"); await wait(500); }
  if (r.orig === r.blood) console.log("same", name); else { bad++; console.log("DIFF", name); diff(r.orig, r.blood, ""); }
  if (process.env.SHOW) console.log(r.orig);
}
mode(undefined); for (const w of ["orig", "blood"]) rmSync(`${L}/oc-${w}`, { recursive: true, force: true }); console.log(bad ? `${bad} differ` : "all same"); process.exit(0);
