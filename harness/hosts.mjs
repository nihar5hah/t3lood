// One list of scenarios for any code host: change requests, git, issues, links, watches and the agents' tools, on both servers.
//   node harness/hosts.mjs LAB SITE env                 what LAB_ENV both servers must be started with, and puts the repository in place (before they start)
//   node harness/hosts.mjs LAB SITE [WORD]              runs every step (or those whose group or name holds WORD) and prints what differs
//   node harness/hosts.mjs LAB SITE save|show [WORD]    keeps Blood's answers in harness/golden/hosts-SITE.json, or prints every step
// Start with empty folders (`lab.sh LAB down`, remove LAB/orig and LAB/blood): what was read or written before changes the answers.
// SITE is a file of harness/net that exports, beside its site, `lab`:
//   kind, host, repository, remote (origin's address), page(number)        what the host is and what it calls things
//   env, settings (sourceControlHosts.KIND), bin { name: file }, prepare(L) credentials: variables of both servers, settings, made-up tools for LAB/bin, anything else
//   numbers { open, draft, merged, other, missing }                        change requests it starts with; "open" can be merged, "other" not
//   heads { branch: ref }                                                  branches the lab's repository gets, and the ref the host shows each under ("" for none)
//   thread, commentOf, reviewer, label                                     ids of a conversation, a comment, a person and a label for the writes
//   issues { open, closed, missing }, tracker, scope, closedState          left out for a host without issues; the name of the state that closes one ("Closed")
//   connect { token, fields }                                              for a tracker that is no code host (Jira, Linear): its issueTrackers.connect; such a site
//                                                                          has no repository, remote, numbers and heads, and "tracker" and "scope" are its own
//   calls [[tag, input]]                                                   the host's own cases: a call about it ("diff" for that page, "set" for POST /lab/set, a function instead of "input" to change the files of LAB); a member of "input" that is undefined is left out
//   limit                                                                  what POST /lab/set gets to answer the next request with a rate limit
//   more({ s, call, step, tool, busy, set, mine, pr, wanted, checkout })   steps of its own, under "more"
//   start()                                                                what POST /lab/set gets first
//   more: [[tag, input]]                                                   or: further calls, after "calls"
//   only: "blood"                                                          a host the original does not have: compared with the golden file instead
import { connect, labs } from "./t3.mjs"; import { agent } from "./tool.mjs"; import { randomUUID as id } from "node:crypto"; import { copyFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { DatabaseSync } from "node:sqlite";
const [lab, site, mode = "", word = ["save", "show"].includes(mode) ? "" : mode] = process.argv.slice(2), L = `${labs}/${lab}`, H = (await import(`./net/${site}.mjs`)).lab, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!H) throw new Error(`harness/net/${site}.mjs exports no lab`);
const git = (...a) => execFileSync("git", a, { env: { HOME: `${L}/home`, PATH: `${L}/bin:/usr/bin:/bin`, GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000 }).trim();
const owner = H.repository?.replace(/\/[^/]*$/, ""), MADE = H.repository && `${owner}/made`; // what publishing creates
// The lab's ssh and git over https (rewritten) both find the repository under LAB/remotes, by the path of its address. Give
// "remote" as git@HOST:PATH: git itself shows a rewritten https address, and no server would know the host then.
const path = H.remote?.replace(/^git@[^:]+:|^\w+:\/\/[^/]+\//, ""), bare = (name) => `${L}/remotes/${path.replace(H.repository.split("/").at(-1), name)}`, BARE = H.remote && bare(H.repository.split("/").at(-1)), PRIOR = `${L}/hosts-${site}`;
const fresh = (b) => { rmSync(b, { recursive: true, force: true }); git("init", "-q", "--bare", "-b", "main", b); };
if (mode === "env") {
  rmSync(PRIOR, { recursive: true, force: true }); if (H.repository) {
  fresh(BARE);
  // Git reaches the host's address here, so nothing leaves the machine.
  git("config", "--global", "--replace-all", `url.${L}/remotes/.insteadOf`, `https://${H.host}/`);
  git("clone", "-q", H.remote, PRIOR); const put = (f, t) => { mkdirSync(`${PRIOR}/${f}`.replace(/\/[^/]*$/, ""), { recursive: true }); writeFileSync(`${PRIOR}/${f}`, t); git("-C", PRIOR, "add", "-A"); git("-C", PRIOR, "commit", "-qm", `Add ${f}`); };
  git("-C", PRIOR, "switch", "-qc", "main"); put("src/a.ts", "export const a = 1;\n"); for (const [f, t] of Object.entries(H.files ?? {})) put(f, t); git("-C", PRIOR, "push", "-q", "origin", "main");
  for (const [b, ref] of Object.entries(H.heads)) { git("-C", PRIOR, "switch", "-qc", b, "main"); put("src/a.ts", "export const a = 2;\nexport const b = 3;\n"); put(`${b.replaceAll("/", "-")}.txt`, `${b}\n`); git("-C", PRIOR, "push", "-q", "origin", b, ...(ref ? [`${b}:${ref}`] : [])); }
  }
  for (const [n, f] of Object.entries(H.bin ?? {})) { copyFileSync(f, `${L}/bin/${n}`); chmodSync(`${L}/bin/${n}`, 0o755); }
  await H.prepare?.(L); console.log(H.env ?? ""); process.exit(0);
}
const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x, today = new Date().toISOString().slice(0, 10);
// Nor does the order of what stands behind an address's "?", or whether a blank there is "+" or "%20".
const address = (p) => { const [path, ...q] = p.split("?"); if (!q.length) return p; const u = new URLSearchParams(q.join("?")); u.sort(); return `${path}?${u}`; };
// In a request, neither the order of its fields nor a GraphQL request's name for its log says anything.
const body = (t) => { try { return { ...sorted(JSON.parse(t)), operationName: undefined }; } catch { return t; } };
async function run(w) {
  const s = await connect(lab, w), out = {}, ids = {}, D = `${L}/${w}-${site}`, P = id(), mine = (n) => ({ projectId: P, host: H.host, repository: H.repository, number: n }); ids[P] = "PROJECT"; ids[s.base] = "BASE";
  const net = () => readFileSync(`${L}/net.${w}.jsonl`, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.host === H.host || (H.hosts ?? []).includes(x.host));
  const plain = (v) => { let t = JSON.stringify(sorted(v), (k, x) => k === "cause" && !Array.isArray(x) ? undefined : k === "observedAt" ? 0 : x) ?? "null"; for (const [k, n] of Object.entries(ids)) t = t.replaceAll(k, n); return t.replaceAll(D, "CHECKOUT").replaceAll(L, "LAB").replaceAll(`/${w}/`, "/SIDE/").replaceAll(`-${w}-`, "-SIDE-").replaceAll(`${w}-${site}`, `SIDE-${site}`).replace(new RegExp(`${today}T[0-9:.]+Z`, "g"), "NOW").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "ID").replace(/"retryAt":\d+/g, '"retryAt":0').replace(/"durationMs":\d+/g, '"durationMs":0').replace(/"refsDigest":"[^"]*"/g, '"refsDigest":0').replace(/-[0-9a-f]{16}(?=["/])/g, "-HASH").replace(/\b[0-9a-f]{40}\b/g, (h) => (/^(.)\1{8}/.test(h) ? h : "SHA")).replace(/Retry at [\dT:.Z-]+/g, "Retry at T"); };
  let group = ""; const wanted = (n) => !word || group === "set" || `${group} ${n}`.includes(word);
  const step = async (name, f, wait = 80) => { if (!wanted(name)) return; const from = net().length; let v; try { v = await Promise.race([f(), sleep(30000).then(() => "TIMEOUT")]); } catch (e) { v = `THREW ${e.message}`; } await sleep(wait);
    const asked = net().slice(from).map((x) => plain({ asked: `${x.method} ${x.host}${address(x.path)}`, body: body(x.body), status: x.status })).sort(); let n = `${group}: ${name}`; while (n in out) n += "'"; out[n] = { answer: plain(v), asked }; return v; };
  const call = (tag, i, name = "", wait) => step(`${tag} ${name || plain(i).slice(0, 160)}`, () => s.call(tag, i), wait);
  const post = (name, i) => step(`diff ${name}`, async () => { const r = await fetch(`${s.base}/api/pull-requests/diff`, { method: "POST", headers: { cookie: s.cookie, "content-type": "application/json" }, body: JSON.stringify(i), signal: AbortSignal.timeout(20000) }); return { status: r.status, body: await r.text() }; });
  let a; const tool = (name, args) => step(`${name} ${JSON.stringify(args)}`, async () => { const r = await (a ??= await agent(lab, w)).tool(name, args); return r.structuredContent ?? r; }, 200);
  // The tools that change something need a running turn: "slow" keeps the agent's thread busy for half a minute.
  const busy = async () => { if (!wanted("")) return; a ??= await agent(lab, w); let threads; const q = s.stream("orchestration.subscribeShell", {}, (v) => { threads ??= v.snapshot?.threads; }); for (let i = 0; i < 50 && !threads; i++) await sleep(100); q.stop(); const t = threads.filter((x) => x.title === "Agent").sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))[0];
    await command("message.dispatch", { ...by, threadId: t.id, messageId: id(), text: "slow", attachments: [], dispatchMode: { type: "start_immediately" } }); await sleep(2500); };
  const command = async (type, o) => { const e = await s.call("orchestration.dispatchCommand", { type, commandId: id(), ...o }); if (e._tag !== "Success") throw new Error(JSON.stringify(e).slice(0, 400)); return e.value; };
  // The thread as it is stored: its links, and whether it settled.
  const stored = (t) => { const d = new DatabaseSync(`${L}/${w}/userdata/statev2.sqlite`, { readOnly: true }); try { const x = JSON.parse(d.prepare("select payload_json p from orchestration_v2_projection_threads where thread_id = ?").get(t).p); return { links: x.pullRequests, settled: x.settledOverride ?? null, at: x.settledAt ?? null }; } finally { d.close(); } };
  const T = id(), by = { createdBy: "user", creationSource: "web" }, { open, draft, merged, other, missing } = H.numbers ?? {}, all = [open, draft, merged, other, missing], pr = (m) => `pullRequests.${m}`;

  const set = (o) => fetch(`http://127.0.0.1:${readFileSync(`${L}/net.${w}.port`, "utf8").trim()}/lab/set`, { method: "POST", headers: { "x-lab-host": H.host }, body: JSON.stringify(o) });
  group = "set"; if (H.start) await set(H.start()); for (const x of ["", "-cloned", "-made"]) rmSync(D + x, { recursive: true, force: true }); if (H.remote) git("clone", "-q", H.remote, D); else { git("init", "-q", "-b", "main", D); writeFileSync(`${D}/a.txt`, "a\n"); git("-C", D, "add", "-A"); git("-C", D, "commit", "-qm", "First"); }
  await s.call("server.updateSettings", { patch: { textGenerationModelSelection: { instanceId: "claudeAgent", model: "claude-haiku-4-5", options: [] } } });
  if (H.settings) await s.call("server.updateSettings", { patch: { sourceControlHosts: { [H.kind]: H.settings } } });
  // What another run left would be read too.
  { let left = []; const listing = s.stream("orchestration.subscribeShell", {}, (v) => { left = (v.snapshot ?? {}).projects ?? left; }); await sleep(700); listing.stop(); for (const p of left) await s.call("projects.mutate", { type: "project.delete", commandId: id(), projectId: p.id, force: true }); }
  await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Hosted", workspaceRoot: D }); await sleep(800);

  if (H.numbers) {
  group = "find"; await step("discovery", async () => (await s.call("server.discoverSourceControl", {})).value?.sourceControlProviders.filter((x) => x.kind === H.kind));
  await call("vcs.refreshStatus", { cwd: D }); await call("sourceControl.publishHost", { cwd: D, provider: H.kind }); 
  for (const repository of [H.repository, `${owner}/none`, H.page(open)]) await call("sourceControl.lookupRepository", { provider: H.kind, repository, cwd: D });
  await call("sourceControl.cloneRepository", { provider: H.kind, repository: H.repository, destinationPath: `${D}-cloned` }, "by its name", 1500);
  if (wanted("publishRepository")) { fresh(bare("made")); git("init", "-q", "-b", "main", `${D}-made`); writeFileSync(`${D}-made/a.txt`, "a\n"); git("-C", `${D}-made`, "add", "-A"); git("-C", `${D}-made`, "commit", "-qm", "First"); }
  for (const repository of [MADE, H.repository]) await call("sourceControl.publishRepository", { cwd: `${D}-made`, provider: H.kind, repository, visibility: "private" }); await step("what publishRepository left", async () => git("-C", `${D}-made`, "remote", "-v") + git("-C", `${D}-made`, "status", "-sb"));

  group = "list"; for (const q of [{ state: "open" }, { state: "all" }, { state: "merged" }, { state: "all", limit: 2 }, { state: "all", query: "change 4" }, { state: "all", involvement: "authored" }, { state: "open", involvement: "reviewing" }, { state: "open", filters: { draft: "only" } }, { state: "open", filters: { draft: "hide", author: "robin" } }, { state: "open", projectId: P }, { state: "open", host: H.host }]) { const e = await call(pr("list"), q); if (q.limit && e?.value?.nextCursors) await call(pr("list"), { ...q, cursors: e.value.nextCursors }, "the next page"); }
  await call(pr("listStats"), { refs: [mine(open), mine(other)] }); for (const kind of ["labels", "authors", "references"]) await call(pr("filterOptions"), { kind }); await call(pr("routing"), mine(open)); await call(pr("routingIdentity"), { host: H.host });

  group = "read"; for (const m of ["summary", "stack", "preview", "detail", "checks", "activity", "linkedThreads", "filesViewed", "changeBreakdown", "reviewerCandidates", "labelCandidates"]) for (const n of all) await call(pr(m), mine(n), `${n}`);
  for (const n of all) await post(`${n}`, mine(n)); await post("one file", { ...mine(open), path: "src/a.ts" }); await post("bad cursor", { ...mine(open), cursor: "x" });
  await call(pr("diffFileContents"), { ...mine(open), changeType: "change", oldPath: "src/a.ts", newPath: "src/a.ts" }); await call(pr("artifacts"), { ...mine(open), page: 1 }); await call(pr("threadComments"), { ...mine(open), threadId: H.thread, cursor: "1" }); await call(pr("summary"), { ...mine(open), repository: H.repository.toUpperCase() }, "in capitals"); await call(pr("detail"), { ...mine(open), allowStale: false }, "fresh"); await call(pr("detail"), { ...mine(open), expectedAccountId: "1" }, "for an account");

  group = "write"; const act = (n, action, o = {}) => call(pr("runAction"), { ...mine(n), action, ...o }, `${n} ${action} ${JSON.stringify(o)}`), again = async (n) => { await call(pr("activity"), mine(n), `${n} after`); await call(pr("detail"), mine(n), `${n} after`); };
  await call(pr("comment"), { ...mine(open), body: "From here." }); await call(pr("comment"), { ...mine(missing), body: "Nowhere." }); await call(pr("updateComment"), { ...mine(open), commentId: H.commentOf, kind: "issue-comment", body: "Changed." }); await call(pr("replyToThread"), { ...mine(open), threadId: H.thread, body: "Because." }); await call(pr("setThreadResolution"), { ...mine(open), threadId: H.thread, resolved: true }); await call(pr("setReaction"), { ...mine(open), content: "heart", reacted: true });
  await call(pr("submitReview"), { ...mine(open), verdict: "comment", body: "Two things.", comments: [{ path: "src/a.ts", position: { kind: "added", newLine: 2 }, body: "Here." }] }); await call(pr("submitReview"), { ...mine(open), verdict: "approve", body: "", comments: [] }); await call(pr("submitReview"), { ...mine(open), verdict: "request-changes", body: "No.", comments: [] });
  await call(pr("update"), { ...mine(open), title: "Better name" }); await call(pr("requestReviewers"), { ...mine(open), reviewers: [{ id: H.reviewer, kind: "user" }], requested: true }); await call(pr("requestReviewers"), { ...mine(open), reviewers: [{ id: H.reviewer, kind: "user" }], requested: false }); await call(pr("setLabels"), { ...mine(open), labels: [H.label ?? "bug"], applied: true });
  await call(pr("setFilesViewed"), { ...mine(open), files: [{ path: "src/a.ts", viewed: true }] }); await call(pr("filesViewed"), mine(open), "after"); await again(open);
  await act(draft, "ready"); await act(draft, "draft"); await act(draft, "close"); await act(draft, "reopen"); await act(other, "merge", { mergeMethod: "squash" }); await act(open, "update-branch"); await act(draft, "enable-auto-merge"); await act(merged, "revert"); await act(merged, "merge"); await again(draft);

  group = "git"; for (const reference of [`${open}`, `#${other}`, H.page(draft), `${missing}`, "nothing"]) await call("git.resolvePullRequest", { cwd: D, reference });
  const thread = (threadId, title) => command("thread.create", { ...by, threadId, projectId: P, title, modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null });
  const branchOf = Object.keys(H.heads)[0]; if (wanted("branch lookup")) { git("-C", D, "fetch", "-q", "origin"); git("-C", D, "switch", "-qc", branchOf, `origin/${branchOf}`); } await call("vcs.refreshStatus", { cwd: D }, "on a change request's branch"); if (wanted("branch lookup")) git("-C", D, "switch", "-q", "main");
  await call("git.preparePullRequestThread", { cwd: D, reference: `${other}`, mode: "worktree" }, "in a worktree"); await call("git.preparePullRequestThread", { cwd: D, reference: `${draft}`, mode: "local" }, "in the checkout"); if (wanted("stacked")) git("-C", D, "switch", "-q", "main");
  const stacked = (name, o) => step(`stacked action ${name}`, async () => { const events = []; const end = await s.stream("git.runStackedAction", { actionId: id(), cwd: D, ...o }, (v) => events.push(v)).done; return { events: events.filter((e) => e.kind !== "hook_output"), end }; });
  if (wanted("stacked action")) { git("-C", D, "switch", "-qc", `made-${w}-one`); writeFileSync(`${D}/made.txt`, "made\n"); } await stacked("commit, push and a change request", { action: "commit_push_pr", commitMessage: "Add made.txt\n\nWith words." }); await stacked("again", { action: "create_pr" }); await call("vcs.refreshStatus", { cwd: D }, "after it"); if (wanted("stacked")) git("-C", D, "switch", "-q", "main");

  group = "links"; const linked = async () => stored(T);
  await step("link", async () => { await thread(T, "Linked"); await command("thread.pull-request.link", { threadId: T, host: H.host, repository: H.linked ?? H.repository, number: open, url: H.page(open), source: "manual" }); }, 4000); await step("the link, synced", linked); await call(pr("linkedThreads"), mine(open), "of a linked one");
  await step("watch", () => command("thread.pull-request.watch", { threadId: T, host: H.host, repository: H.linked ?? H.repository, number: open, watching: true }), 5000); await step("the watch, read", linked); await step("unwatch", () => command("thread.pull-request.watch", { threadId: T, host: H.host, repository: H.linked ?? H.repository, number: open, watching: false }), 500);
  await act(open, "merge", { mergeMethod: "squash" }); await sleep(wanted("merged") ? 5000 : 0); await step("the thread after its merge", linked);
  }

  if (H.connect) { group = "tracker"; const { tracker, scope } = H; await call("issueTrackers.list", {}); await call("issueTrackers.connect", { tracker, token: "wrong", ...(H.connect.fields ? { fields: H.connect.fields } : {}) }, "with a wrong token"); await call("issueTrackers.connect", { tracker, ...H.connect }, "connect"); await call("issueTrackers.list", {}); await call("issueTrackers.bindProject", { projectId: P, binding: { tracker, scope } }); await call("issueTrackers.list", {}, "bound"); }
  if (H.issues) { group = "issues"; const at = { projectId: P, tracker: H.tracker ?? H.kind, host: H.host, scope: H.scope ?? H.repository }, k = (key) => ({ ...at, key });
    for (const q of [{ state: "open" }, { state: "all" }, { state: "all", limit: 1 }, { state: "closed" }, { state: "all", query: "problem 2" }]) await call("issues.list", { projectId: P, ...q }); for (const key of Object.values(H.issues)) await call("issues.detail", k(key)); await call("issues.summaries", { ...at, keys: [H.issues.open, H.issues.missing] }); await call("issues.templates", at); await call("issues.candidates", at);
    await call("issues.comment", { ...k(H.issues.open), body: "Seen." }); await call("issues.update", { ...k(H.issues.open), title: "Clearer" }); await call("issues.setState", { ...k(H.issues.open), state: H.closedState ?? "Closed" }); await call("issues.create", { ...at, title: "New one", body: "Words.", labels: [], assignees: [] }); await call("issues.detail", k(H.issues.open), "after"); }

  group = "tools"; if (H.numbers) { await tool("pull_request_list", {}); await tool("pull_request_list", { state: "all", query: "change" }); await tool("pull_request_read", { number: other }); await tool("pull_request_read", { number: draft, include: ["body", "checks", "comments", "threads", "diff"] }); await tool("pull_request_read", { number: missing }); await tool("ci_logs", { number: other }); await busy();
    await tool("pull_request_respond", { number: other, body: "From an agent." }); await tool("pull_request_review", { number: other, verdict: "comment", body: "Fine." }); await tool("pull_request_update", { number: other, title: "Agent's name" }); await tool("pull_request_merge", { number: other, expectedHeadSha: "f".repeat(40) }); await tool("ci_rerun", { number: other }); await tool("link_pull_request", { number: draft }); await tool("watch_pull_request", { number: draft }); await tool("list_thread_pull_requests", {});
    if (wanted("pull_request_create")) { git("-C", D, "switch", "-qc", `made-${w}-two`, "main"); writeFileSync(`${D}/two.txt`, "two\n"); git("-C", D, "add", "-A"); git("-C", D, "commit", "-qm", "Add two.txt"); } await tool("pull_request_create", { title: "By an agent", body: "Its words." }); if (wanted("pull_request_create")) git("-C", D, "switch", "-q", "main"); }
  if (H.issues) { await tool("list_issues", {}); await tool("read_issue", { key: H.issues.closed }); await busy(); await tool("comment_on_issue", { key: H.issues.closed, body: "Agent." }); await tool("create_issue", { title: "An agent's", body: "Words." }); await tool("set_issue_state", { key: H.issues.closed, state: H.closedState ?? "Closed" }); }

  if (typeof H.more === "function") { group = "more"; const at = { projectId: P, tracker: H.tracker ?? H.kind, host: H.host, scope: H.scope ?? H.repository }; await H.more({ call, tool, step, set, s, git, stored, command, thread: T, mine, pr, at, k: (key) => ({ ...at, key }), P, D, checkout: D, L, w, sleep, wanted, busy }); }
  group = "own"; for (const [tag, i] of [...(H.calls ?? []), ...(Array.isArray(H.more) ? H.more : [])]) { if (tag === "set") await set(i); else if (typeof i === "function") i(L); else { const x = { ...mine(open), ...i }; await (tag === "diff" ? post(plain(x), x) : call(tag, x)); } }
  group = "limit"; if (H.limit && H.numbers && wanted("")) { await call(pr("invalidate"), {}); await set(H.limit); await call(pr("list"), { state: "open" }, "refused"); await call(pr("list"), { state: "open" }, "paused"); await call(pr("summary"), mine(draft), "paused"); await sleep(2500); await call(pr("list"), { state: "open" }, "after the pause"); }
  group = "none"; if (H.settings) await s.call("server.updateSettings", { patch: { sourceControlHosts: { [H.kind]: {} } } }); s.close(); return out;
}
const golden = new URL(`./golden/hosts-${site}.json`, import.meta.url), show = (x) => `  answer ${x?.answer}\n${(x?.asked ?? []).map((l) => `  > ${l}\n`).join("")}`;
const b = mode === "show" && process.env.SIDE === "orig" ? {} : await run("blood"), base = mode === "save" ? b : H.only === "blood" ? (existsSync(golden) ? JSON.parse(readFileSync(golden)) : {}) : await run("orig");
if (mode === "save") { writeFileSync(golden, JSON.stringify(b, null, 1) + "\n"); console.log(`${Object.keys(b).length} steps kept`); }
else if (mode === "show") for (const [k, v] of Object.entries(process.env.SIDE === "orig" ? base : b)) console.log(`## ${k}\n${show(v)}`);
else { const cut = (x, y) => { let i = 0; while (i < x.length && x[i] === y[i]) i++; return x.slice(Math.max(0, i - 120), i + 500); }, first = (x, y) => (x === y ? "" : `  orig  …${cut(x, y)}\n  blood …${cut(y, x)}\n`),
  // The requests only this side sent.
  only = (who, l, other) => { const left = [...other]; return l.filter((r) => { const i = left.indexOf(r); if (i >= 0) left.splice(i, 1); return i < 0; }).map((r) => `  ${who} ${r.slice(0, 400)}\n`).join(""); }; let bad = 0; const names = Object.keys(b);
  for (const k of names) { const x = base[k] ?? { answer: "(no such step)", asked: [] }, y = b[k]; if (x.answer === y.answer && x.asked.join() === y.asked.join()) continue; bad++; console.log(`DIFF ${k}\n${first(x.answer, y.answer)}${x.asked.join("\n") === y.asked.join("\n") ? "" : ` asked\n${only("orig ", x.asked, y.asked)}${only("blood", y.asked, x.asked)}`}`); }
  console.log(`${site}: ${names.length - bad} of ${names.length} the same`); }
process.exit(0);
