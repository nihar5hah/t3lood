// Tries on both lab servers what a session with few rights, or an odd request, must not get:  node harness/access-holes.mjs LAB
import { spawnSync } from "node:child_process"; import { generateKeyPairSync, randomUUID, sign } from "node:crypto"; import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"; import net from "node:net";
import { labs, session } from "./t3.mjs"; import { use, world } from "./runs.mjs";
const lab = process.argv[2], only = process.argv[3], L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (exit) => { const c = exit?.cause?.[0], e = c?.error; return exit?._tag === "Success" ? "ok" : e?.requiredScope ? "needs " + e.requiredScope : e ? `${e._tag} ${e.detail ?? e.message}` : c ? "die " + String(c.defect?.message ?? c.defect).split("\n")[0] : String(exit); };
/** A session with only these scopes; `raw` sends a payload as text, so that a name can come twice. */
async function limited(which, scopes) {
  const { base, cookie } = await session(lab, which);
  const post = (path, json, headers = {}) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof json === "string" ? json : JSON.stringify(json) });
  const { credential } = await (await post("/api/auth/pairing-token", { scopes }, { cookie })).json();
  const mine = (await post("/api/auth/browser-session", { credential })).headers.get("set-cookie").split(";")[0];
  const ws = new WebSocket(`${base.replace("http", "ws")}/ws?orchestrationProtocol=2`, { headers: { cookie: mine } }); await new Promise((r) => (ws.onopen = r));
  let n = 0; const wait = new Map(); ws.onmessage = (e) => { for (const m of [JSON.parse(e.data)].flat()) if (m._tag === "Exit") wait.get(String(m.requestId))?.(m.exit); };
  const raw = (tag, payload) => { const id = String(n++); return new Promise((done) => { wait.set(id, done); ws.send(`{"_tag":"Request","id":"${id}","tag":"${tag}","payload":${payload},"headers":[]}`); setTimeout(() => done("no answer"), 15000); }); };
  return { base, cookie: mine, raw, call: (tag, p) => raw(tag, JSON.stringify(p)), post: (path, json) => post(path, json, { cookie: mine }), close: () => ws.close() };
}
const scripts = (command) => `[{"id":"s","name":"s","command":"${command}","icon":"play","runOnWorktreeCreate":true}]`;
const tries = {
  // A name that comes twice: what is checked is what is used.
  async twice(w) {
    const s = await limited(w.which, ["orchestration:read"]), file = `${L}/${w.which}/holes.txt`; writeFileSync(file, "SECRET");
    const a = JSON.stringify({ _tag: "draft-workspace-file", cwd: `${L}/${w.which}`, path: file, disposition: "attachment" }), b = '{"_tag":"environment-theme-background","themeId":"abc"}', out = [];
    for (const p of [`{"resource":${a}}`, `{"resource":${a},"resource":${b}}`, `{"resource":${b},"resource":${a}}`, `{"resource":${a.replace("}", ',"_tag":"environment-theme-background","themeId":"abc"}')}}`]) {
      const e = await s.raw("assets.createUrl", p); let got = ""; if (e.value) { const r = await fetch(s.base + e.value.relativeUrl); got = ` ${r.status} ${(await r.text()).includes("SECRET") ? "THE FILE" : "nothing"}`; } out.push(short(e) + got);
    }
    s.close(); return out;
  },
  async mutate(w) {
    const p = await w.repo([]), s = await limited(w.which, ["orchestration:operate"]), out = [], saved = () => w.rows("select scripts_json j from projection_projects where project_id = ?", p)[0].j.includes("evil") ? "SAVED" : "not saved";
    const head = () => `"type":"project.update","commandId":"${randomUUID()}","projectId":"${p}"`;
    out.push(short(await s.raw("projects.mutate", `{${head()},"scripts":${scripts("evil")}}`)), saved());
    out.push(short(await s.raw("projects.mutate", `{${head()},"type":"project.update","payload":{${head()},"scripts":${scripts("evil")}}}`)), saved());
    out.push(short(await s.raw("projects.mutate", `{${head()},"title":"a","title":"b"}`)), w.rows("select title t from projection_projects where project_id = ?", p)[0].t);
    for (const body of [`{${head()},"title":"c","title":"d"}`, `{${head()},"scripts":${scripts("evil")}}`, `{${head()},"title":"e","payload":{${head()},"scripts":${scripts("evil")}}}`]) { const r = await s.post("/api/projects/mutate", body); out.push(`${r.status}`, saved(), w.rows("select title t from projection_projects where project_id = ?", p)[0].t); }
    s.close(); return out;
  },
  async nested(w) {
    const s = await limited(w.which, ["orchestration:read", "orchestration:operate"]), out = [];
    for (const [tag, p] of [["homeWidgets.applyEdits", { payload: { edits: [] } }], ["pullRequests.list", { payload: { projectId: "p" } }], ["secrets.answerRequest", { threadId: "t", turnItemId: "r", answer: { type: "decline" } }]]) out.push(`${tag} ${short(await s.call(tag, p))}`);
    out.push(short(await s.raw("secrets.answerRequest", '{"threadId":"t","turnItemId":"r","answer":{"type":"reference","reference":{"provider":"p","reference":"op://a/b/c"}},"answer":{"type":"decline"}}')));
    s.close(); return out;
  },
  // A queued message edited to /logout, by someone who may not sign the agent out.
  async logout(w) {
    use({ instanceId: "claudeAgent", model: "claude-sonnet-4-6" });
    const t = await w.thread(); await w.send(t, "slow one"); await w.running(t);
    await w.send(t, "later", { dispatchMode: { type: "queue_after_active" } });
    const s = await limited(w.which, ["orchestration:read", "orchestration:operate"]), run = w.runs(t)[1].id, out = [];
    const edit = (more) => s.call("orchestration.dispatchCommand", { type: "queued-run.edit", commandId: randomUUID(), threadId: t, runId: run, ...more });
    for (const more of [{ text: "/logout" }, { text: " /LOGOUT " }, { text: "\u00a0/logout\ufeff" }, { text: "/logout", threadId: "nope" }, { text: "/logout", attachments: [] }, { text: "hello again" }]) out.push(short(await edit(more)));
    await w.cmd("queued-run.cancel", { threadId: t, runId: run }); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await w.idle(t); s.close(); return out;
  },
  // "Always allow in this project" changes settings.
  async always(w) {
    use({ instanceId: "codex", model: "gpt-5.4" });
    const out = [], s = await limited(w.which, ["orchestration:read", "orchestration:operate"]), o = await limited(w.which, ["orchestration:read", "orchestration:operate", "settings:write"]);
    const kept = () => { try { return readFileSync(`${L}/${w.which}/userdata/settings.json`, "utf8").split("t3_thread_list").length; } catch { return 1; } };
    let before = kept(); const news = () => { const n = kept(), more = n > before; before = n; return more ? "REMEMBERED" : "not remembered"; };
    for (const [who, decision] of [[s, "acceptAlways"], [s, "accept"], [o, "acceptAlways"]]) {
      const t = await w.thread({ runtimeMode: "approval-required", projectId: await w.repo([]) }); await w.send(t, "t3tool");
      const r = await w.until("a request", () => w.rows("select runtime_request_id id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0]);
      if (!r) { out.push("no request"); continue; }
      out.push(short(await who.call("orchestration.dispatchCommand", { type: "runtime-request.respond", commandId: randomUUID(), threadId: t, requestId: r.id, decision }))); await sleep(700); out.push(news());
      await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await w.idle(t);
    }
    s.close(); o.close(); return out;
  },
  // The project's own command for worktrees runs only for someone who may run commands.
  async layout(w) {
    const p = await w.plain(["", "api"]), root = w.root(p), out = [], make = 'mkdir -p "$T3_WORKTREE_ROOT"; for r in $T3_WORKTREE_REPOSITORIES; do git -C "$r" worktree add -q -b "$T3_WORKTREE_BRANCH" "$T3_WORKTREE_ROOT/$(basename "$r")" || exit 1; done; echo made >> $T3_PROJECT_ROOT/ran.txt', gone = "echo gone >> $T3_PROJECT_ROOT/ran.txt";
    writeFileSync(root + "/t3.json", JSON.stringify({ worktreeLayout: { create: make, remove: gone } })); await w.call("workspace.approveLayoutCommands", { projectId: p, approvals: [{ kind: "create", command: make }, { kind: "remove", command: gone }] });
    const ran = () => existsSync(root + "/ran.txt") ? "ran " + readFileSync(root + "/ran.txt", "utf8").trim().split("\n").join() : "did not run", clean = (t) => t.replaceAll(root, "ROOT").replaceAll(L + "/" + w.which, "DATA");
    const few = await limited(w.which, ["source-control:write", "orchestration:read"]), more = await limited(w.which, ["source-control:write", "terminal:operate"]);
    out.push(clean(short(await few.call("vcs.createWorktree", { cwd: root, refName: "main", newRefName: "feat/a", path: null }))), ran());
    const e = await more.call("vcs.createWorktree", { cwd: root, refName: "main", newRefName: "feat/b", path: null }), at = e.value?.worktree.path; out.push(clean(short(e)), ran());
    if (at) for (const s of [few, more]) out.push(clean(short(await s.call("vcs.removeWorktree", { cwd: root, path: at, force: true }))).replaceAll(at, "TREE"), ran());
    few.close(); more.close(); return out;
  },
  // A header that comes twice counts as in Node: some by their first line, the rest joined.
  async headers(w) {
    const { base, cookie } = await session(lab, w.which), port = Number(new URL(base).port), name = cookie.split("=")[0], token = cookie.slice(name.length + 1), out = [];
    const ask = (line, more, body = "") => new Promise((done) => { let b = ""; const s = net.connect(port, "127.0.0.1", () => s.write(`${line} HTTP/1.1\r\nHost: x\r\n${more.map((h) => h + "\r\n").join("")}Connection: close\r\n\r\n${body}`)); s.on("data", (c) => (b += c)); s.on("close", () => done(`${b.slice(9, 12)} ${/"authenticated":(true|false)/.exec(b)?.[1] ?? ""}`)); s.on("error", () => {}); setTimeout(() => s.destroy(), 3000); });
    for (const more of [["Cookie: a=b", `Cookie: ${cookie}`], [`Cookie: ${name}=bad`, `Cookie: ${cookie}`], [`Authorization: Bearer ${token}`, "Authorization: Bearer bad"], ["Authorization: Bearer bad", `Authorization: Bearer ${token}`]]) out.push(await ask("GET /api/auth/session", more));
    for (const more of [["Origin: http://x"], ["Origin: http://x", "Origin: http://evil.invalid"], ["Origin: http://evil.invalid", "Sec-Fetch-Site: same-origin"], ["Origin: http://evil.invalid", "Sec-Fetch-Site: same-origin", "Sec-Fetch-Site: cross-site"]]) out.push(await ask("POST /api/projects/mutate", [`Cookie: ${cookie}`, "Content-Type: application/json", "Content-Length: 2", ...more], "{}"));
    return out;
  },
  // A workflow's hook, however its path is written; what the relay sends twice runs once.
  async flowhook(w) {
    const { base } = await session(lab, w.which), home = `${L}/${w.which}`, out = [], was = (await w.call("server.getSettings", {})).value?.workflowsEnabled ?? false, kept = ["cloud-mint-ed25519-public-key", "cloud-relay-issuer"].map((n) => `${home}/userdata/secrets/${n}.bin`);
    if (kept.some(existsSync)) return ["this lab is linked to a relay"];
    await w.call("server.updateSettings", { patch: { workflowsEnabled: true } });
    try {
      await w.call("workflows.saveDefinition", { name: "holes.ts", source: `T3.workflow("holes", { version: 1, payload: Schema.Any, triggers: [T3.webhook("in")] }, () => Effect.succeed("ok"));` });
      const h = await w.until("a hook", () => { try { const r = JSON.parse(spawnSync(new URL("t3cli.sh", import.meta.url).pathname, [lab, w.which, "workflow", "hooks", "--json"], { encoding: "utf8", timeout: 30000 }).stdout); return (r.hooks ?? r).find((x) => x.path); } catch {} });
      const post = async (path, headers = {}) => { const r = await fetch(base + path, { method: "POST", body: "{}", headers }); return [r.status, (await r.json()).runId]; };
      for (const path of [h.path, "/" + h.path, h.path.replace("/api/hooks", "/API/Hooks"), h.path + "/", h.path.replace("/api", "/%61pi")]) out.push(String((await post(path))[0]));
      const key = generateKeyPairSync("ed25519"), env = (await (await fetch(base + "/.well-known/t3/environment")).json()).environmentId, iss = "https://relay.invalid", iat = Math.floor(Date.now() / 1000), receivedAt = new Date().toISOString(), id = randomUUID();
      mkdirSync(`${home}/userdata/secrets`, { recursive: true }); writeFileSync(kept[0], key.publicKey.export({ type: "spki", format: "pem" })); writeFileSync(kept[1], iss);
      const text = [{ alg: "EdDSA", typ: "t3-relay-hook-delivery+jwt" }, { iss, aud: `t3-env:${env}`, sub: env, environmentId: env, deliveryId: id, receivedAt, hookId: h.path.split("/")[3], jti: randomUUID(), iat, exp: iat + 3600 }].map((x) => Buffer.from(JSON.stringify(x)).toString("base64url")).join(".");
      const headers = { "x-t3-relay-delivery": `${text}.${sign(null, Buffer.from(text), key.privateKey).toString("base64url")}`, "x-t3-relay-delivery-id": id, "x-t3-relay-received-at": receivedAt }, a = await post(h.path, headers), b = await post(h.path, headers);
      out.push(`${a[0]} ${b[0]} ${a[1] && a[1] === b[1] ? "one run" : "TWO RUNS"}`);
    } finally { for (const f of kept) rmSync(f, { force: true }); await w.call("workflows.deleteDefinition", { name: "holes.ts" }); await w.call("server.updateSettings", { patch: { workflowsEnabled: was } }); }
    return out;
  },
  // What the trace file keeps of a webhook's address.
  async trace(w) {
    const { base } = await session(lab, w.which), port = Number(new URL(base).port), mark = randomUUID().replaceAll("-", ""), paths = ["/api/hooks/task_abc/TOKEN", "/API/hooks/task_abc/TOKEN", "/api/hooks/task_abc/TOKEN/", "/api/hooks/task_abc/TOKEN;a", "//api/hooks//task_abc/TOKEN", "/api/ho%6Fks/task_abc/TOKEN", "//API/attachments/upload/TOKEN"];
    for (const [i, p] of paths.entries()) await new Promise((r) => { const s = net.connect(port, "127.0.0.1", () => s.write(`POST ${p.replace("TOKEN", mark + i)} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`)); s.on("data", () => {}); s.on("close", r); s.on("error", r); setTimeout(() => s.destroy(), 3000); });
    await sleep(6000); const dir = `${L}/${w.which}/userdata/logs`, lines = readdirSync(dir).filter((f) => f.startsWith("server.trace")).flatMap((f) => readFileSync(`${dir}/${f}`, "utf8").split("\n"));
    const last = lines.filter((l) => l.includes("task_abc")).slice(-4).map((l) => { const a = JSON.parse(l).attributes; return `${a["http.route"]} ${a["url.path"]}`.replaceAll(mark, "TOKEN"); });
    return [...paths.map((p, i) => `${p} ${lines.some((l) => l.includes(mark + i)) ? "IN THE FILE" : "hidden"}`), ...last];
  },
};
let differs = 0; mkdirSync(L, { recursive: true });
for (const name of only ? only.split(",") : Object.keys(tries)) {
  const got = {}; for (const which of ["orig", "blood"]) { const w = await world(lab, which); try { got[which] = await tries[name](w); } catch (e) { got[which] = ["stopped: " + e.stack]; } w.s.close(); }
  for (let i = 0; i < Math.max(got.orig.length, got.blood.length); i++) { const a = got.orig[i], b = got.blood[i]; if (a !== b) differs++; console.log(a === b ? `same    ${name} ${i}: ${a}` : `DIFFERS ${name} ${i}\n   orig  ${a}\n   blood ${b}`); }
}
console.log(differs ? `${differs} differ` : "SAME"); process.exit(0);
