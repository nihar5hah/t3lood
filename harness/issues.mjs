// Runs the same calls of the issues part on a lab's two servers, checks every answer with the original's schemas and compares them,
// ids, times and data folders made stable.  T3_CHECK=1 node harness/issues.mjs LAB SCENARIO [show]
//   scenarios: see below; `show` prints every answer of the original too. Needs `lab.sh LAB remote` before the servers start.
import { connect, labs } from "./t3.mjs"; import { agent } from "./tool.mjs"; import { randomUUID as id } from "node:crypto"; import { readFileSync, existsSync, writeFileSync, appendFileSync, mkdirSync, rmSync, symlinkSync, readdirSync } from "node:fs"; import { execFileSync } from "node:child_process";
const [lab, scenario, show] = process.argv.slice(2), L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The text of an inner cause is for logs: it names the credential in use (the pulls part's) and stack frames. Its tag is compared.
const inner = (v) => v && typeof v === "object" ? { _tag: v._tag, name: v.name, } : typeof v;
// Longer ids go first: a short commit id of digits only would cut the long one otherwise.
const plain = (v, w, ids) => { let t = JSON.stringify(v, (k, x) => k === "cause" && !Array.isArray(x) ? inner(x) : x) ?? "undefined"; for (const [k, n] of Object.entries(ids).sort((a, b) => b[0].length - a[0].length)) t = t.replaceAll(k, n); return t.replaceAll(L, "LAB").replace(new RegExp(`-${w}(?![a-z])`, "g"), "-SIDE").replaceAll(`/${w}/`, "/SIDE/").replace(/\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z/g, "TIME").replace(/\b1[789]\d{11}\b/g, "MS").replace(/after \d+ ms/g, "after N ms").replace(/^({"_tag":"Success","value":{"sequence":)\d+}}$/, "$1N}}"); };
async function side(w) {
  const s = await connect(lab, w), out = [], ids = {}; let shell;
  const sub = s.stream("orchestration.subscribeShell", {}, (v) => { shell ??= v.snapshot; }); for (let i = 0; i < 50 && !shell; i++) await sleep(100);
  let project = shell.projects.find((p) => p.workspaceRoot.endsWith("/proj"))?.id; for (const p of shell.projects) if (p.id !== project) ids[p.id] ??= `P:${p.title}`;
  if (!project) { project = id(); const e = await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: project, title: "Lab", workspaceRoot: `${L}/proj` }); if (e._tag !== "Success") throw new Error(JSON.stringify(e)); await sleep(500); }
  ids[project] = "PROJECT";
  const note = (name, v) => { out.push([name, plain(v, w, ids)]); return v; };
  const call = async (tag, p, name = "") => { const at = out.push(null) - 1, e = await Promise.race([s.call(tag, p), sleep(20000).then(() => "TIMEOUT")]); note(`${tag} ${name || JSON.stringify(p).slice(0, 200).replaceAll(project, "PROJECT")}`, e); out[at] = out.pop(); return e.value; };
  let a; const tool = async (name, args) => { a ??= await agent(lab, w); let r = await a.tool(name, args);
    // How a refusal is wrapped is the mcp part's: compare the tag and the words.
    if (r.isError) { let t = r.content[0].text, tag = r._meta?.["website.effect/toolError"]?.tag; if (!tag || t.startsWith("{\"_tag\"")) { const e = JSON.parse(t); tag = e._tag; t = e.message; } r = { failed: tag, text: t }; }
    note(`tool ${name} ${JSON.stringify(args).slice(0, 160).replaceAll(project, "PROJECT")}`, r); return r.structuredContent; };
  // The tools that change something need a running turn: "slow" keeps the agent's thread busy for half a minute.
  const busy = async () => { a ??= await agent(lab, w); let threads; const q = s.stream("orchestration.subscribeShell", {}, (v) => { threads ??= v.snapshot?.threads; }); for (let i = 0; i < 50 && !threads; i++) await sleep(100); q.stop();
    const t = threads.filter((x) => x.title === "Agent").sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))[0]; ids[t.id] = "THREAD"; await s.call("orchestration.dispatchCommand", { type: "message.dispatch", createdBy: "user", creationSource: "web", commandId: id(), threadId: t.id, messageId: id(), text: "slow", attachments: [], dispatchMode: { type: "start_immediately" } }).then((e) => { if (e._tag !== "Success") throw new Error(JSON.stringify(e)); }); await sleep(2500); return t.id; };
  const ref = (key, o) => ({ projectId: project, tracker: "github", host: "github.com", scope: "acme/widgets", key: String(key), ...o });
  try { await scenarios[scenario]({ s, w, call, tool, note, project, ref, ids, busy, shell, id, L }); } catch (e) { note("THREW", String(e.stack)); }
  sub.stop(); s.close(); return out;
}
const RUN = `run${process.pid}`; // A folder that already had a project gives a clone to that project.
const scenarios = {
  async read({ call, ref, project }) {
    for (const q of [{ state: "open" }, { state: "all" }, { state: "closed" }, { state: "all", limit: 2 }, { state: "all", limit: 2, cursors: { "github.com acme/widgets": "2" } }, { state: "all", query: "long \"talk", sort: "created" }, { state: "all", labels: ["bug"], assignee: "labby" }, { state: "all", involvement: "assigned" }, { state: "all", involvement: "authored" }, { state: "all", involvement: "mentioned", host: "github.com" }, { state: "all", host: "gitlab.com" }, { state: "all", projectId: project }, { state: "all", projectId: "nope" }, { state: "all", excludeProjectIds: [project] }]) await call("issues.list", q);
    for (const k of [10, 11, 13, 99, "x", "0"]) await call("issues.detail", ref(k));
    await call("issues.detail", ref(10, { host: undefined })); await call("issues.detail", ref(10, { scope: "acme/empty" })); await call("issues.detail", ref(10, { scope: "acme/none" })); await call("issues.detail", ref(10, { scope: "bad scope" })); await call("issues.detail", ref(10, { projectId: "nope" })); await call("issues.detail", ref(10, { tracker: "linear" })); await call("issues.detail", ref(10, { tracker: "gitlab" })); await call("issues.detail", ref(10, { host: "other.invalid" })); await call("issues.detail", ref(10, { refresh: true }));
    await call("issues.comments", ref(13, { cursor: "105" })); await call("issues.comments", ref(13, { cursor: "5" })); await call("issues.comments", ref(99, { cursor: "5" }));
    const t = { projectId: project, tracker: "github", host: "github.com", scope: "acme/widgets" };
    for (const m of ["issues.templates", "issues.candidates"]) { await call(m, t); await call(m, { ...t, scope: "acme/none" }); await call(m, { ...t, scope: "acme/empty" }); await call(m, { ...t, query: "bug" }); }
    await call("issues.summaries", { projectId: project, tracker: "github", host: "github.com", scope: "acme/widgets", keys: ["10"] });
    await call("issues.linkedThreads", { tracker: "github", host: "github.com", scope: "acme/widgets", key: "10" });
  },
  async write({ call, ref, project }) {
    const t = { projectId: project, tracker: "github", host: "github.com", scope: "acme/widgets" };
    const made = await call("issues.create", { ...t, title: "New one", body: "Text", labels: ["bug"], assignees: ["octo"] });
    await call("issues.create", { ...t, title: "invalid", body: "", labels: [], assignees: [] }); await call("issues.create", { ...t, scope: "acme/none", title: "x", body: "", labels: [], assignees: [] }); await call("issues.create", { ...t, scope: "acme/empty", title: "x", body: "", labels: [], assignees: [] });
    await call("issues.detail", ref(made?.key ?? 20)); await call("issues.comment", ref(12, { body: "Hello." })); await call("issues.comment", ref(12, { body: "  " })); await call("issues.comment", ref(12, { body: "x", audience: "internal" })); await call("issues.comment", ref(12, { body: "x", audience: "public" })); await call("issues.comment", ref(99, { body: "x" })); await call("issues.comment", ref(12, { scope: "acme/empty", body: "x" }));
    await call("issues.detail", ref(12));
    await call("issues.update", ref(12, { title: "Renamed", labels: ["docs", "BUG"], assignees: [] })); await call("issues.update", ref(12, {})); await call("issues.update", ref(12, { labels: ["refused"] })); await call("issues.update", ref(12, { body: "" })); await call("issues.detail", ref(12));
    for (const state of ["Completed", "Duplicate", "Closed", "Open", "Not planned", "Completed", "Nope", "Open"]) { await call("issues.setState", ref(12, { state })); } await call("issues.detail", ref(12));
    const re = (o) => call("issues.react", ref(10, { content: "rocket", reacted: true, ...o })); await re({}); await re({ content: "thumbs-up", reacted: false }); await re({ subjectId: "IC_2" }); await re({ subjectId: "IC_L1" }); await re({ subjectId: "nope" }); await call("issues.detail", ref(10));
  },
  async tools({ s, tool, call, ref, project, ids, busy }) {
    await busy();
    const url = "https://github.com/acme/widgets/issues/10", at = { tracker: "github", host: "github.com", scope: "acme/widgets", key: "10" };
    for (const q of [{}, { state: "all", limit: 2 }, { state: "all", query: "long" }, { projectId: "nope" }, { projectId: project, state: "closed" }]) await tool("list_issues", q);
    for (const q of [{ url }, { key: "10" }, { key: "13" }, { url: "https://github.com/acme/empty/issues/1" }, { url: "https://example.invalid/x" }, { url: "nonsense" }, {}, { key: "99" }, { key: "10", projectId: "nope" }]) await tool("read_issue", q);
    for (const q of [{ title: "By tool", body: "B" }, { title: "invalid", body: "" }, { title: "By tool 2", body: "", labels: ["bug"], assignees: ["octo"], scope: "acme/widgets" }, { title: "x", body: "", scope: "acme/none" }]) await tool("create_issue", q);
    for (const q of [{ url, body: "By tool" }, { key: "12", body: "By tool" }, { key: "12", body: " " }, { key: "12", body: "x", audience: "internal" }, { key: "99", body: "x" }]) await tool("comment_on_issue", q);
    for (const q of [{ url, state: "Completed" }, { url, state: "Open" }, { key: "10", state: "Nope" }]) await tool("set_issue_state", q);
    for (const q of [{ url }, { key: "11" }, { key: "99" }, { key: "10", threadId: "nope" }]) await tool("link_issue", q);
    const linked = await s.call("issues.linkedThreads", at); for (const t of linked.value?.threads ?? linked.value ?? []) ids[t.threadId ?? t.id] = "THREAD";
    await call("issues.linkedThreads", at); await tool("link_issue", { url }); await tool("list_thread_issues", {}); await tool("list_thread_issues", { threadId: "nope" });
    for (const q of [{ url }, { url }, { key: "11" }, { key: "12", threadId: "nope" }]) await tool("unlink_issue", q);
    await tool("list_thread_issues", {}); await call("issues.linkedThreads", at);
  },
  async trackers({ call, project }) {
    await call("issueTrackers.list", {});
    for (const q of [{ tracker: "nope", token: "x" }, { tracker: "github", token: "x" }, { tracker: "linear", token: null }, { tracker: "jira", token: "x" }, { tracker: "jira", token: "x", fields: { site: "x.atlassian.net" } }, { tracker: "linear", token: null, accountId: "zz" }]) await call("issueTrackers.connect", q);
    for (const q of [{ projectId: project, binding: { tracker: "linear", scope: "ENG" } }, { projectId: "nope", binding: { tracker: "linear", scope: "ENG" } }, { projectId: project, binding: { tracker: "github", scope: "ENG" } }, { projectId: project, binding: { tracker: "linear", scope: "ENG", accountId: "zz" } }]) { await call("issueTrackers.bindProject", q); await call("issueTrackers.list", {}); }
    await call("issues.list", { state: "open", projectId: project }); await call("issueTrackers.bindProject", { projectId: project, binding: null }); await call("issueTrackers.list", {});
  },
  async lookups({ call }) {
    const at = (o) => ({ provider: "github", repository: "acme/widgets", ...o });
    for (const q of [at(), at({ repository: " https://github.com/acme/widgets.git " }), at({ repository: "github.com/acme/widgets" }), at({ repository: "mine" }), at({ repository: "none" }), at({ repository: "acme/none" }), at({ repository: "a/b/c" }), at({ repository: "a b" }), at({ provider: "unknown" }), at({ provider: "nope" }), at({ cwd: "/nonexistent" })]) await call("sourceControl.lookupRepository", q);
    for (const q of [{ cwd: `${L}/proj`, provider: "github" }, { cwd: `${L}/proj`, provider: "unknown" }]) await call("sourceControl.publishHost", q);
    for (const m of ["starred", "star", "starred"]) for (const q of [{ provider: "github", repository: "acme/widgets" }, { provider: "github", repository: "acme/.." }, { provider: "github", repository: "x" }, { provider: "gitlab", repository: "acme/widgets" }, { provider: "github", repository: "acme/widgets", host: "other.invalid" }]) await call(`sourceControl.${m}`, { host: "github.com", ...q });
  },
  // Branches looked up at the same moment share a request, and a person's own calls go out while a limited GitHub is left alone. Restart the lab afterwards.
  async waits({ s, call, note, w, ids, project, ref }) {
    const { git, clone } = work(L, w, ids, "waits"), d = clone("one"), log = `${L}/net.${w}.jsonl`, all = () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const set = (o) => fetch(`http://127.0.0.1:${readFileSync(`${L}/net.${w}.port`, "utf8").trim()}/lab/set`, { method: "POST", headers: { "x-lab-host": "github.com" }, body: JSON.stringify(o) });
    const names = Array.from({ length: 30 }, (_, i) => `together-${i}`); for (const n of names) { git(d, "branch", n); git(d, "push", "-q", "origin", n); git(d, "worktree", "add", "-q", `${d}-${n}`, n); git(`${d}-${n}`, "branch", "-q", `--set-upstream-to=origin/${n}`); }
    const from = all().length; await Promise.all(names.map((n) => s.call("vcs.refreshStatus", { cwd: `${d}-${n}` }))); await sleep(4000);
    const heads = all().slice(from).map((x) => Object.entries(/ByHead/.test(x.body) ? JSON.parse(x.body).variables : {}).filter(([k, v]) => /_head$/.test(k) && /^together-/.test(v)).map(([, v]) => v)).filter((x) => x.length);
    note("branches asked for", [...new Set(heads.flat())].sort()); note("each once, in a few requests", heads.flat().length === names.length && heads.length <= 4 || heads.map((x) => x.length));
    const pr = (number) => ({ projectId: project, repository: "acme/widgets", number });
    await set({ limited: 1 }); await call("issues.detail", ref(10), "limited"); await call("issues.comments", ref(10, { cursor: null }), "left alone"); await call("pullRequests.summary", pr(2), "left alone");
    for (const [t, p] of [["issues.candidates", { projectId: project, tracker: "github", host: "github.com", scope: "acme/widgets", kind: "labels", query: "" }], ["issues.comment", ref(10, { body: "Now" })], ["git.resolvePullRequest", { cwd: d, reference: "1" }], ["git.resolvePullRequest", { cwd: d, reference: "change-1" }], ["sourceControl.lookupRepository", { provider: "github", repository: "acme/widgets" }]]) await call(t, p, `${JSON.stringify(p.reference ?? "")} during the pause`);
    note("pullRequests.detail during the pause", (await s.call("pullRequests.detail", pr(1)))._tag);
  },
  // Needs the servers started with T3_LAB_ENV=T3CODE_FEATURE_FLAGS=github_app_client_id=Iv_lab. The made-up GitHub answers by turn.
  async signIn({ call, L, w, note }) {
    const on = (o) => ({ provider: "github", host: "github.com", ...o }), m = (x, o, n) => call(`sourceControl.signIn${x}`, on(o), n), access = () => Promise.all(["acme/widgets", "labby/one", "https://github.com/Labby/Two.git", "x"].map((repository) => call("sourceControl.appAccess", on({ repository }), repository)));
    const start = async (o, n) => { const v = await m("Start", o, n + " (time)"); return v; };
    await access(); await m("Wait", {}); await m("Cancel", {}); await m("Start", { host: "other.invalid" }); await m("Start", { provider: "gitlab" });
    const first = m("Start", {}, "refused"); await first; for (const how of ["denied", "expired", "odd", "ok"]) { await m("Start", {}, how); await m("Wait", {}, how); }
    await access(); await m("Wait", {}, "again"); await m("Start", {}, "slow"); const w1 = m("Wait", {}, "replaced"); await sleep(300); await m("Start", {}, "slow 2"); await w1; const w2 = m("Wait", {}, "cancelled"); await sleep(300); await m("Cancel", {}, "slow"); await w2;
    const f = `${L}/${w}/userdata/settings.json`; note("settings", existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).sourceControlHosts : "no file"); note("secret", readdirSync(`${L}/${w}/userdata/secrets`).filter((n) => n.startsWith("source-control")).map((n) => [n, readFileSync(`${L}/${w}/userdata/secrets/${n}`, "utf8").replace(/\d{13}/g, "MS")]));
  },
  async clones({ s, w, call, tool, note, ids, L }) {
    remotes(L); const root = `${L}/clones-${w}/${RUN}`; ids[RUN] = "RUN"; mkdirSync(root, { recursive: true });
    const git = "sourceControl.cloneRepository", from = (path, o) => ({ remoteUrl: "git@github.com:acme/widgets.git", destinationPath: `${root}/${path}`, ...o });
    for (const q of [from("a"), from("a"), from("b", { remoteUrl: undefined }), from("b", { remoteUrl: undefined, provider: "github", repository: "acme/widgets" }), from("c", { remoteUrl: undefined, provider: "github", repository: "acme/widgets", protocol: "https" }), from("d", { remoteUrl: "git@github.com:acme/none.git" }), from("e", { remoteUrl: "git@github.com:denied/x.git" }), from("f", { remoteUrl: "git@github.com:denied/x.git", protocol: "ssh" }), from("g", { remoteUrl: "https://github.com/locked/x.git" }), from("h", { remoteUrl: "https://github.com/locked/x.git", protocol: "https" }), from("i", { remoteUrl: "git@github.com:denied/none.git" }), from("j", { remoteUrl: "https://github.com/locked/none.git" }), from("k", { remoteUrl: "https://me:secret@github.com/locked/x.git" }), from("l", { remoteUrl: undefined, provider: "github", repository: "acme/none" }), from("deep/er/m"), from("n", { provider: "unknown", repository: "acme/widgets", remoteUrl: undefined })]) await call(git, q);
    writeFileSync(`${root}/file`, "x"); await call(git, from("file")); await call(git, from("file/under")); note("cloned", execFileSync("git", ["-C", `${root}/a`, "log", "--oneline", "-1", "--format=%s"], { encoding: "utf8" }));
    const seen = []; let last = [], shell; const sub = s.stream("subscribeProjectClones", {}, (v) => { last = v; seen.push(v.map((c) => [ids[c.projectId] ?? c.projectId, c.phase, c.stage, c.percent, c.detail, c.stalled, c.error].join("|")).join(" & ")); });
    const sh = s.stream("orchestration.subscribeShell", {}, (v) => { if (v.snapshot && !shell) shell = v.snapshot; if (v.kind === "project.updated") shell.projects = [...shell.projects.filter((p) => p.id !== v.project.id), v.project]; });
    const until = async (f) => { for (let i = 0; i < 150 && !f(); i++) await sleep(100); }, phase = (p) => last.find((c) => c.projectId === p)?.phase;
    const begin = async (name, o) => { const p = id(); ids[p] = `C:${name}`; await call("projectClone.start", { projectId: p, title: name, createdAt: new Date().toISOString(), ...from(name, o) }, name); return p; };
    const flush = async (name) => { await sleep(300); note(`stream ${name}`, seen.splice(0).map((x) => x.replace(/(running\|\w+)\|\d*\|/g, "$1|N|")).filter((x, i, a) => x !== a[i - 1])); note(`list ${name}`, last.map(({ sequence, ...c }) => c)); };
    const launch = (p, name) => call("orchestration.launchThread", { commandId: `launch-${RUN}-${name}`, projectId: p, threadId: id(), title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-opus-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" } }, `launch in ${name}`);
    await flush("first"); const one = await begin("one"); await until(() => phase(one) === "done"); await flush("one"); await call("projectClone.cancel", { projectId: one }); await call("projectClone.retry", { projectId: one }); await call("projectClone.cancel", { projectId: "nope" });
    const two = await begin("two", { subdirectory: "src" }); await until(() => phase(two) === "done"); await flush("two"); await sleep(1500); const p2 = shell.projects.find((p) => p.id === two); note("project two", { root: p2.workspaceRoot, identity: p2.repositoryIdentity });
    const bad = await begin("bad", { remoteUrl: "git@github.com:acme/none.git" }); await until(() => phase(bad) === "failed"); await flush("bad"); await call("orchestration.dispatchCommand", { type: "thread.create", createdBy: "user", creationSource: "web", commandId: id(), threadId: id(), projectId: bad, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-opus-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, createdAt: new Date().toISOString() }, "thread in failed clone"); await launch(bad, "failed clone");
    await call("projectClone.retry", { projectId: bad }); await until(() => phase(bad) === "failed"); await flush("bad again");
    const slow = await begin("slow", { remoteUrl: "git@github.com:slow/x.git" }); await sleep(500); await launch(slow, "running clone"); await begin("slow", { remoteUrl: "git@github.com:slow/x.git" }); await call("projectClone.retry", { projectId: slow }); await call("projectClone.cancel", { projectId: slow }); note("left", readdirSync(`${root}/slow`)); await flush("slow");
    await call("projectClone.retry", { projectId: slow }); await until(() => phase(slow) === "done"); await flush("slow again");
    const again = await begin("bad", {}); await until(() => phase(bad) === "done"); await flush("conflict"); await call("projects.mutate", { type: "project.delete", commandId: `delete-${RUN}`, projectId: bad }); await flush("not deleted");
    const gone = await begin("gone", { remoteUrl: "git@github.com:slow/x.git" }); await sleep(500); await call("projects.mutate", { type: "project.delete", commandId: `delete2-${RUN}`, projectId: gone }); note("left", readdirSync(root)); await flush("deleted");
    sub.stop(); sh.stop();
  },
  // Also worth running with T3_LAB_ENV="GH_TOKEN=gho_lab" or "GH_TOKEN=bad" (see lab.sh).
  async discover({ call, s, L }) {
    const look = (name) => call("server.discoverSourceControl", {}, name), set = (github) => call("server.updateSettings", { patch: { sourceControlHosts: { github } } }, JSON.stringify(github)).then(() => {});
    await look("plain");
    for (const g of [{ tokens: { "github.com": "gho_lab" } }, { tokens: { "github.com": "refused" } }, { tokens: { "github.com": { provider: "vault", reference: "op://a/b/c" } } }, { tokens: {}, hosts: { "github.com": { enabled: false } } }, { hosts: { "github.com": { account: "other" } } }, { hosts: {} }]) { await set(g); await look(`after ${JSON.stringify(g)}`); }
    // Tools a login shell finds since the servers started: one works, one is for a PowerPC Mac.
    const late = `${L}/home/late`, rc = `${L}/home/.zshrc`; mkdirSync(late, { recursive: true }); writeFileSync(`${late}/jj`, "#!/bin/sh\necho jj 1.2.3\n", { mode: 0o755 }); const old = Buffer.alloc(8192); old.writeUInt32BE(0xfeedface); old.writeUInt32BE(18, 4); old.writeUInt32BE(2, 12); writeFileSync(`${late}/glab`, old, { mode: 0o755 }); writeFileSync(rc, `export PATH="$HOME/late:$PATH"\n`);
    await sleep(11000); await look("later"); await sleep(3000); rmSync(rc, { force: true }); rmSync(late, { recursive: true, force: true });
  },
  // git.runStackedAction with real pushes, pull requests over HTTP and the link to the thread.
  async actions({ s, call, note, w, L, ids, id, project }) {
    const { git, clone, write } = work(L, w, ids, "actions"), D = clone("d");
    const run = async (name, action, o = {}) => { const events = [], at = `act-${name.replaceAll(" ", "-")}`; const e = await Promise.race([s.stream("git.runStackedAction", { actionId: at, cwd: D, action, ...o }, (v) => events.push(v)).done, sleep(30000).then(() => "TIMEOUT")]); for (const l of git(D, "log", "--all", "--format=%H").split("\n")) if (l) { ids[l] = "SHA"; ids[l.slice(0, 7)] = "SHORT"; } note(`${name}: events`, events.map((v) => ({ ...v, durationMs: undefined }))); note(`${name}: end`, e); note(`${name}: git`, git(D, "status", "-sb") + git(D, "log", "--format=%s%n%b", "-3") + git(D, "config", "--get-regexp", "^branch\\.").replace(/\n/g, " | ")); };
    await s.call("server.updateSettings", { patch: { textGenerationModelSelection: { instanceId: "claudeAgent", model: "claude-haiku-4-5", options: [] } } });
    // The digest is over names that differ between the two sides.
    const status = async (name) => { const e = await s.call("vcs.refreshStatus", { cwd: D }); if (e.value) e.value.refsDigest = "DIGEST"; note(`status ${name}`, e); }, b = (x) => `${x}-${RUN}-${w}`;
    await run("nothing", "commit", { commitMessage: "none" }); await run("pr on main", "create_pr");
    git(D, "switch", "-qc", b("feat/one")); write(D, "one.txt", "1"); await run("dirty pr", "create_pr"); await run("commit", "commit", { commitMessage: "Add one\n\nWith a body." }); await status("committed");
    await run("push", "push"); await status("pushed"); await run("pr", "create_pr"); await status("pr"); await run("pr again", "create_pr"); await run("push again", "push");
    git(D, "switch", "-q", "main"); write(D, "two.txt", "2"); await run("feature", "commit_push_pr", { featureBranch: true, commitMessage: `Add two ${RUN}-${w}` }); await status("feature");
    git(D, "switch", "-q", "main"); git(D, "switch", "-qc", b("three")); write(D, "three.txt", "3"); await run("written", "commit_push_pr"); await run("moved", "commit", { expectedBranch: "main" });
    git(D, "switch", "-q", "--detach"); write(D, "four.txt", "4"); await run("detached", "commit_push_pr", { commitMessage: `Add four ${RUN}-${w}` }); git(D, "checkout", "-q", "--", "."); 
    // A thread's pull request is linked to it.
    const thread = id(); ids[thread] = "THREAD"; await call("orchestration.dispatchCommand", { type: "thread.create", createdBy: "user", creationSource: "web", commandId: id(), threadId: thread, projectId: project, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-opus-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, createdAt: new Date().toISOString() }, "thread");
    git(D, "stash", "-qu"); git(D, "switch", "-q", "main"); git(D, "switch", "-qc", b("five")); write(D, "five.txt", "5"); await run("in a thread", "commit_push_pr", { commitMessage: `Add five ${RUN}-${w}`, threadId: thread, projectId: project }); await sleep(500);
    const p = await s.call("orchestration.getThreadProjection", { threadId: thread, fields: [] }); note("links", p.value?.thread?.pullRequests ?? p.value?.thread?.pullRequestLinks ?? Object.keys(p.value?.thread ?? p));
    // From a fork: origin is acme's, the branch goes to octo's.
    git(D, "switch", "-q", "main"); git(D, "remote", "add", "octo", "git@github.com:octo/widgets.git"); git(D, "switch", "-qc", b("six")); git(D, "config", `branch.${b("six")}.pushRemote`, "octo"); write(D, "six.txt", "6"); await run("fork", "commit_push_pr", { commitMessage: `Add six ${RUN}-${w}` }); await status("fork");
    git(D, "switch", "-q", "main"); git(D, "remote", "set-url", "origin", "git@github.com:denied/x.git"); git(D, "switch", "-qc", b("seven")); write(D, "seven.txt", "7"); await run("refused", "commit_push", { commitMessage: `Add seven ${RUN}-${w}` });
    git(D, "remote", "remove", "octo"); git(D, "remote", "remove", "origin"); write(D, "eight.txt", "8"); await run("no remote", "commit_push_pr", { commitMessage: `Add eight ${RUN}-${w}` });
  },
  // Which agents get GH_TOKEN: read from what the lab's claude logs, names only.
  async agentEnv({ s, note, w, L, ids, id }) {
    const { git, clone } = work(L, w, ids, "agents"), D = clone("d"), project = id(), hosts = (h) => s.call("server.updateSettings", { patch: { sourceControlHosts: { github: { hosts: h } } } });
    await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: project, title: "Agents", workspaceRoot: D });
    const env = async (name) => { const from = readFileSync(`${L}/claude.log`, "utf8").length, threadId = id(), modelSelection = { instanceId: "claudeAgent", model: "claude-opus-4-6" };
      await s.call("orchestration.dispatchCommand", { type: "thread.create", createdBy: "user", creationSource: "web", commandId: id(), threadId, projectId: project, title: "E", modelSelection, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, createdAt: new Date().toISOString() });
      await s.call("orchestration.dispatchCommand", { type: "message.dispatch", createdBy: "user", creationSource: "web", commandId: id(), threadId, messageId: id(), text: "hello", attachments: [], dispatchMode: { type: "start_immediately" } });
      for (let i = 0; i < 60; i++) { await sleep(250); const l = readFileSync(`${L}/claude.log`, "utf8").slice(from).split("\n"), pid = l.filter((x) => x.includes(" ARGS ") && x.includes("stream-json")).map((x) => x.split(" ")[0]).find((p) => l.some((x) => x.startsWith(`${p} CWD `) && x.endsWith(D))); if (!pid) continue; const e = JSON.parse(l.find((x) => x.startsWith(`${pid} ENV `)).slice(pid.length + 5)); return note(name, { token: "GH_TOKEN" in e }); } note(name, "no agent"); };
    await hosts({}); await env("no choice"); await hosts({ "github.com": { account: "labby" } }); await env("a login for the host"); await hosts({ "github.com": { account: "nobody" } }); await env("a login gh does not have");
    await hosts({ "github.com": { owners: { acme: "labby" } } }); await env("a login for the owner"); await hosts({ "github.com": { owners: { octo: "labby" } } }); await env("a login for another owner");
    await hosts({ "github.com": { account: "labby" } }); git(D, "remote", "set-url", "origin", "git@gitlab.com:acme/widgets.git"); await env("another host"); await hosts({}); await s.call("projects.mutate", { type: "project.delete", commandId: id(), projectId: project, force: true });
  },
  async media({ s, call, note, w, L }) {
    const lines = () => readFileSync(`${L}/net.${w}.jsonl`, "utf8").trim().split("\n"), from = lines().length, cwd = `${L}/proj`, port = readFileSync(`${L}/${w}.port`, "utf8").trim(), id = "0a1b2c3d-0000-4000-8000-00000000000";
    const get = async (name, url, o = {}, headers = {}, method = "GET") => { const r = await s.call("assets.createUrl", { resource: { _tag: "github-media", cwd, url, ...o } }), at = r.value?.relativeUrl; note(`${name}: link`, at ? at.split("/").at(-1) : r); if (!at) return;
      const a = await fetch(`http://127.0.0.1:${port}${at}`, { headers, method }), b = Buffer.from(await a.arrayBuffer()), h = Object.fromEntries(["content-type", "cache-control", "content-range", "accept-ranges", "etag", "last-modified", "x-content-type-options", "content-security-policy"].map((k) => [k, a.headers.get(k)?.replace(/max-age=(\d+)/, (m, n) => `max-age=${Math.ceil(n / 10) * 10}`)])); note(`${name}: answer`, { status: a.status, h, body: b.length > 200 ? b.length : b.toString("base64") }); return a; };
    const repository = "acme/widgets", raw = "https://github.com/acme/widgets/raw/main";
    await get("upload", `https://github.com/user-attachments/assets/${id}1`, { repository }); await get("upload of nowhere", `https://github.com/user-attachments/assets/${id}1`);
    await get("behind sign-on", `https://github.com/user-attachments/assets/${id}2`, { repository }); await get("behind sign-on again", `https://github.com/user-attachments/assets/${id}2`, { repository }); await get("behind sign-on, odd repository", `https://github.com/user-attachments/assets/${id}2`, { repository: "a/b/c" });
    await get("gone", `https://github.com/user-attachments/assets/${id}3`, { repository }); await get("old upload", "https://github.com/acme/widgets/assets/12/ab-cd");
    for (const f of ["a.png", "a%20b.svg", "big.mp4", "lfs.png", "text.md", "none.png", "loop.png", "plain.png", "broken.png"]) await get(f, `${raw}/${f}`);
    await get("a commit's", "https://github.com/acme/widgets/blob/0123456789012345678901234567890123456789/a.png?x=1"); await get("part", `${raw}/big.mp4`, {}, { range: "bytes=2-5" }); await get("known", `${raw}/a.png`, {}, { "if-none-match": '"a"' }); await get("head", `${raw}/a.png`, {}, {}, "HEAD");
    for (const u of ["https://example.invalid/x.png", "http://github.com/a/b/raw/main/x.png", "https://github.com/acme/widgets/issues/1", "nonsense"]) await get(u, u);
    const seen = lines().slice(from).map((l) => JSON.parse(l)).filter((q) => /^(?!.*pingdotgg).*(githubusercontent|amazonaws|user-attachments|markdown|assets)/.test(q.host + q.path)).map((q) => `${q.method} ${q.host}${q.path} ${q.headers.authorization ? "token" : ""} ${q.headers.range ?? ""} ${q.status}`); note("asked for", seen);
  },
  async pullThreads({ s, call, note, w, L, ids, id }) {
    const { git, clone, write } = work(L, w, ids, "pulls"), D = clone("d");
    const show = (name, d = D) => note(`${name}: git`, existsSync(d) ? git(d, "status", "-sb") + git(d, "log", "--format=%s", "-2") + git(d, "remote", "-v") + git(d, "config", "--get-regexp", "^branch\\.").replace(/\n/g, " | ") + git(d, "worktree", "list").replace(/ +/g, " ") : "gone");
    for (const reference of ["1", "#2", "3", "40", "41", "99", "https://github.com/acme/widgets/pull/1", "https://github.com/acme/widgets/pull/1/files", "https://github.com/octo/other/pull/1", "gh pr checkout 1", "change-1", "octo:fork-fix", "nothing-like-it", "https://gitlab.com/a/b/-/merge_requests/1", "a b"]) await call("git.resolvePullRequest", { cwd: D, reference });
    await call("git.resolvePullRequest", { cwd: `${L}/none`, reference: "1" });
    const prep = async (name, reference, mode = "local") => { const q = { cwd: D, reference, mode, threadId: id() }, v = (await s.call("git.preparePullRequestThread", q)); const tree = v.value?.worktreePath; if (tree) ids[tree.split("/").at(-1)] ??= `TREE ${name}`; note(`git.preparePullRequestThread ${name}`, v); show(name); if (tree) { show(`${name} tree`, tree); } };
    await prep("local", "1"); await prep("local again", "1"); await prep("other", "2"); await prep("fork", "40"); await prep("gone", "41"); await prep("missing", "99");
    write(D, "README.md", "changed"); await prep("dirty", "1"); git(D, "checkout", "-q", "--", "."); git(D, "switch", "-q", "main");
    await prep("tree", "1", "worktree"); await prep("tree again", "1", "worktree"); await prep("fork tree", "40", "worktree"); await prep("merged tree", "3", "worktree"); git(D, "switch", "-q", "change-2"); await prep("tree of the current", "2", "worktree");
    await prep("lost tree", "42", "worktree"); git(D, "fetch", "-q", "origin", "+refs/pull/43/head:refs/heads/stale-fix"); await prep("stale tree", "43", "worktree"); await prep("stale tree again", "43", "worktree");
    // A branch that was here before, with and without a commit of its own.
    git(D, "fetch", "-q", "origin", "+refs/pull/2/head:refs/heads/other"); git(D, "switch", "-q", "main"); git(D, "branch", "-f", "change-2", "main"); await prep("old branch tree", "2", "worktree");
    git(D, "branch", "-f", "fork-own", "main"); git(D, "branch", "-D", "change-3"); git(D, "branch", "change-3", "main"); await prep("old branch of a merged one", "3", "worktree");
  },
  async publish({ call, note, w, L, ids }) {
    remotes(L); ids[RUN] = "RUN"; const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, HOME: `${L}/home` } });
    const work = (name, commits = true) => { const d = `${L}/publish-${w}/${RUN}/${name}`; mkdirSync(d, { recursive: true }); git("init", "-q", "-b", "main", d); if (commits) git("-C", d, "commit", "-q", "--allow-empty", "-m", "first"); return d; };
    const bare = (full) => { if (!existsSync(`${L}/remotes/${full}.git`)) git("init", "-q", "--bare", "-b", "main", `${L}/remotes/${full}.git`); return full; };
    const go = async (name, repository, o = {}, commits, before) => { const d = work(name, commits); before?.(d); await call("sourceControl.publishRepository", { cwd: d, provider: "github", repository, visibility: "private", ...o }, name); note(`${name} after`, git("-C", d, "remote", "-v") + git("-C", d, "status", "-sb") + (existsSync(`${d}/.git/config`) ? readFileSync(`${d}/.git/config`, "utf8").replace(/\s+/g, " ") : "")); };
    const n = (x) => `${x}-${RUN}-${w}`;
    bare(`labby/${n("own")}`); await go("own", n("own")); await go("own twice", n("own"));
    await go("org", bare(`acme/${n("org")}`), { visibility: "public", protocol: "https" }); await go("taken", "acme/widgets"); await go("empty", bare(`acme/${n("empty")}`), {}, false);
    await go("remote taken", bare(`acme/${n("second")}`), {}, true, (d) => git("-C", d, "remote", "add", "origin", "git@github.com:acme/widgets.git"));
    await go("named", bare(`acme/${n("named")}`), { remoteName: "up" }); await go("odd name", bare(`acme/${n("odd")}`), { remoteName: "a b" });
    await go("refused", bare(`denied/${n("ssh")}`)); await go("refused ssh", bare(`denied/${n("ssh2")}`), { protocol: "ssh" }); await go("refused https", bare(`locked/${n("https")}`), { protocol: "https" }); await go("no such remote", `acme/${n("gone")}`);
    await go("bad name", "a/b/c/d"); await go("gitlab", "a/b", { provider: "gitlab" }); await go("unknown", "a/b", { provider: "unknown" });
    for (const provider of ["github", "gitlab", "unknown"]) await call("sourceControl.publishHost", { cwd: `${L}/proj`, provider });
    await call("sourceControl.publishRepository", { cwd: `${L}/none`, provider: "github", repository: n("nowhere"), visibility: "private" }, "no folder");
  },
  async cloneTool({ tool, w, L, busy }) {
    remotes(L); await busy(); const root = `${L}/clones-${w}`; rmSync(`${root}/tool`, { recursive: true, force: true });
    for (const q of [{ remoteUrl: "git@github.com:acme/widgets.git", destinationPath: `${root}/tool` }, { remoteUrl: "git@github.com:acme/widgets.git", destinationPath: `${root}/tool` }, { destinationPath: `${root}/tool2` }]) await tool("t3_project_clone", q);
  },
};
// A working copy of acme/widgets for one side; `clone` starts from the lab's remote, which holds the made-up pull requests' commits.
function work(L, w, ids, what) {
  remotes(L); ids[RUN] = "RUN"; const env = { PATH: process.env.PATH, HOME: `${L}/home`, GIT_SSH: `${L}/bin/ssh`, GIT_COMMITTER_DATE: "2026-12-01T10:00:00Z", GIT_AUTHOR_DATE: "2026-12-01T10:00:00Z" };
  const git = (d, ...a) => { try { return execFileSync("git", ["-C", d, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env }); } catch (e) { return `(${e.status}) `; } };
  const write = (d, f, t) => writeFileSync(`${d}/${f}`, `${t}\n`), root = `${L}/work-${w}/${RUN}-${what}`; mkdirSync(root, { recursive: true });
  const wire = "git@github.com:acme/widgets.git", clone = (name, url = wire) => { git(root, "clone", "-q", url, name); return `${root}/${name}`; };
  const bare = `${L}/remotes/acme/widgets.git`;
  if (w === "orig" && git(bare, "rev-parse", "--verify", "--quiet", "refs/pull/43/head").startsWith("(")) {
    const d = clone("seed"); for (const [n, b] of [[1, "change-1"], [2, "change-2"], [3, "change-3"], [40, "fork-fix"], [41, "gone-fix"], [42, "lost-fix"], [43, "stale-fix"]]) { git(d, "switch", "-q", "main"); git(d, "switch", "-qc", b); write(d, `${b}.txt`, b); git(d, "add", "-A"); git(d, "commit", "-qm", `Work on ${b}`); git(d, "push", "-q", "origin", `${b}:refs/pull/${n}/head`); if (n < 3) git(d, "push", "-q", "origin", b); }
    if (!existsSync(`${L}/remotes/octo/widgets.git`)) git(L, "clone", "-q", "--bare", bare, `${L}/remotes/octo/widgets.git`); git(d, "push", "-q", "git@github.com:octo/widgets.git", "fork-fix");
  }
  return { git, clone, write };
}
// The lab's ssh: `denied/` is refused, `slow/` takes three seconds. Git's own requests to github.com go to the lab's folder,
// those for `locked/` to a refusal. Nothing here may reach a real host.
function remotes(L) {
  for (const n of ["denied", "locked", "slow"]) { mkdirSync(`${L}/remotes/${n}`, { recursive: true }); if (!existsSync(`${L}/remotes/${n}/x.git`)) symlinkSync("../acme/widgets.git", `${L}/remotes/${n}/x.git`); }
  writeFileSync(`${L}/bin/ssh`, `#!/bin/sh\nfor last; do :; done\nc=\${last%% *}; r=\${last#* }; r=$(printf %s "$r" | tr -d "'"); r=\${r#/}\ncase $r in denied/*) echo "git@github.com: Permission denied (publickey)." >&2; exit 255 ;; slow/*) sleep 3 ;; esac\nexec git \${c#git-} "${L}/remotes/$r"\n`);
  const f = `${L}/home/.gitconfig`, c = readFileSync(f, "utf8"); if (!c.includes("insteadOf")) appendFileSync(f, `[url "${L}/remotes/"]\n\tinsteadOf = https://github.com/\n[url "ssh://git@locked.invalid/denied/"]\n\tinsteadOf = https://github.com/locked/\n\tinsteadOf = https://me:secret@github.com/locked/\n`);
}
if (!scenarios[scenario]) { console.log(Object.keys(scenarios).join(" ")); process.exit(1); }
if (scenario === "actions" || scenario === "pullThreads") work(L, "orig", {}, "seed"); // Before both sides start.
const [a, b] = await Promise.all([side("orig"), side("blood")]); let bad = 0;
for (let i = 0; i < Math.max(a.length, b.length); i++) { const [name, x] = a[i] ?? b[i], y = b[i]?.[1]; const same = x === y && a[i]; if (!same) { bad++; let k = 0; while (x?.[k] === y?.[k] && k < (x?.length ?? 0)) k++; console.log(`DIFF ${name}\n  orig  ${x?.length > 700 ? "…" + x.slice(Math.max(0, k - 200), k + 400) : x}\n  blood ${y?.length > 700 ? "…" + y.slice(Math.max(0, k - 200), k + 400) : y}`); } else if (show) console.log(`same ${name}\n  ${x.slice(0, 1500)}`); }
console.log(`${scenario}: ${a.length - bad} of ${a.length} the same`); process.exit(bad ? 1 : 0);
