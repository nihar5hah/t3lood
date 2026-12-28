// A made-up Bitbucket Cloud (api.bitbucket.org/2.0): change requests, repositories, people and Pipelines in memory, one set per server.
// What it answers has Bitbucket's own shape, with its oddities: `closed_on` and a list's reviewers only when asked for, pages by
// `next`, filters in its query language, statuses that repeat, comments deleted or pending. For harness/hosts.mjs, also with both servers
// started with T3CODE_BITBUCKET_API_BASE_URL=https://bitbucket.example-corp.invalid/2.0 and T3CODE_BITBUCKET_ACCESS_TOKEN=bitbucket_lab.
// Known to differ: opening a conversation again. Bitbucket answers 204, which the original reports as a failure although it is done.
import { cpSync, mkdirSync, rmSync } from "node:fs";
const HOST = "bitbucket.org", OWN = "bitbucket.example-corp.invalid", REPO = "acme/gadgets", LOG = "bbuseruploads.example-storage.invalid";
const day = (d, h = 10) => `2026-12-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.123456+00:00`, now = () => new Date().toISOString().replace("Z", "000+00:00"), sha = (n) => String(n).padStart(40, "a");
const who = (nickname) => ({ type: "user", nickname, username: `${nickname}_name`, display_name: nickname[0].toUpperCase() + nickname.slice(1), uuid: `{${nickname}}`, account_id: `70:${nickname}`, links: { avatar: { href: `https://avatars.example-storage.invalid/${nickname}.png` } } });
const repository = (name, o = {}) => ({ type: "repository", full_name: name, uuid: `{repo-${name}}`, mainbranch: { name: "main" }, workspace: { slug: name.split("/")[0] }, links: { html: { href: `https://${HOST}/${name}` }, clone: [{ name: "https", href: `https://labby@${HOST}/${name}.git` }, { name: "ssh", href: `git@${HOST}:${name}.git` }] }, ...o });
const small = ({ full_name, uuid, links, workspace }) => ({ type: "repository", full_name, uuid, workspace, links: { html: links.html } });
const pull = (id, o = {}) => ({ type: "pullrequest", id, title: `Change ${id}`, description: `What ${id} does.`, state: "OPEN", draft: false, author: who("robin"), created_on: day(id), updated_on: day(id + 10), closed_on: null, reviewers: [], participants: [], links: { html: { href: `https://${HOST}/${REPO}/pull-requests/${id}` } }, from: REPO, branch: `change-${id}`, into: "main", sha: sha(id), base: "b".repeat(12), comments: [], statuses: [], conflicts: [], ...o });
const comment = (id, o) => ({ type: "pullrequest_comment", id, content: { raw: `Said ${id}.` }, user: who("robin"), created_on: day(12, id % 24), updated_on: day(12), deleted: false, pending: false, links: { html: { href: `https://${HOST}/${REPO}/pull-requests/1/_/diff#comment-${id}` } }, ...o });
const status = (key, state, n, o = {}) => ({ type: "build", key, name: key, state, description: null, url: `https://ci.example-host.invalid/${key}`, created_on: day(12), updated_on: day(12), commit: { hash: sha(n) }, ...o });
const run = (n, name) => status(`pipe-${name}`, "FAILED", n, { name: `Pipeline ${name}`, url: `https://${HOST}/${REPO}/pipelines/results/${name}`, description: "Failed in 12 seconds" });
const step = (name, result, o = {}) => ({ type: "pipeline_step", uuid: `{step-${name}}`, name, started_on: day(12), state: { name: "COMPLETED", result: { name: result } }, ...o });
const pipeline = (build_number, n, o = {}) => ({ type: "pipeline", uuid: `{pipe-${build_number}}`, build_number, state: { name: "COMPLETED", result: { name: "FAILED" } }, target: { type: "pipeline_ref_target", ref_type: "branch", ref_name: `change-${n}`, commit: { type: "commit", hash: sha(n) }, selector: { type: "branches", pattern: "**" } }, steps: [step("Set up", "SUCCESSFUL"), step("Test", "FAILED"), step("Deploy", "NOT_RUN", { started_on: null })], ...o });
const inline = (path, to, o = {}) => ({ inline: { path, to, from: null, outdated: false, ...o } });
const fresh = () => ({
  pulls: [
    pull(1, { reviewers: [who("labby"), who("sam")], participants: [{ type: "participant", user: who("sam"), role: "REVIEWER", approved: true, state: "approved", participated_on: day(13) }, { type: "participant", user: who("robin"), role: "PARTICIPANT", approved: false, state: null, participated_on: day(12) }],
      statuses: [run(1, 11), status("lint", "SUCCESSFUL", 1), status("lint", "FAILED", 1, { description: "An older one" }), status("docs", "INPROGRESS", 1), status("odd", "WHO KNOWS", 1, { name: null, url: null }), status("ship", "STOPPED", 1)],
      comments: [comment(101, { content: { raw: "Have a look." } }), comment(102, { ...inline("src/a.ts", 1), content: { raw: "Why?" } }), comment(103, { parent: { id: 102 }, user: who("labby"), content: { raw: "Because." }, ...inline("src/a.ts", 1) }), comment(104, { deleted: true }), comment(105, { pending: true }), comment(106, { content: { raw: "  " } }), comment(107, { inline: { path: "src/a.ts", from: 1, to: null, outdated: true }, resolution: { type: "comment_resolution", user: who("sam"), created_on: day(13) }, content: { raw: "The old line." } }), comment(108, { parent: { id: 101 }, user: { type: "app_user", display_name: "Build bot" }, content: { raw: "Automatic." } })] }),
    pull(2, { draft: true, author: who("labby") }), pull(3, { state: "MERGED", closed_on: day(14) }), pull(4, { author: who("labby"), from: "robin/gadgets", conflicts: [{ type: "merge_conflict", path: "src/a.ts" }], statuses: [run(4, 14), status("lint", "SUCCESSFUL", 4)] }), pull(5, { state: "DECLINED", closed_on: day(15), author: null }), pull(6, { state: "SUPERSEDED", closed_on: day(16) }),
  ],
  repositories: { [REPO]: repository(REPO), "robin/gadgets": repository("robin/gadgets"), "acme/taken": repository("acme/taken") }, model: { development: { name: "main", branch: { name: "main" }, use_mainbranch: true } },
  pipelines: [pipeline(11, 1), pipeline(14, 4)], logs: { "{step-Test}": "one\ntwo\nthree\nIt broke.\n" }, members: ["labby", "robin", "sam", "kim"], permission: "write", limited: 0, wait: "2", next: 200, fail: {}, page: 0,
});
const no = (status, message, headers) => ({ status, headers, body: { type: "error", error: { message } } });
const PATCH = "diff --git a/src/a.ts b/src/a.ts\nindex 1111111..2222222 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n-export const a = 1;\n+export const a = 2;\n+export const b = 3;\n", TEXT = { "content-type": "text/plain" }, BYTES = { "content-type": "application/octet-stream" };
/** The filters both servers use: comparisons, AND, OR and brackets. */
function matches(text, row) {
  const t = text.match(/"(?:\\.|[^"\\])*"|[()]|!=|<=|>=|[~=<>]|[^\s()~=<>!]+/g) ?? []; let i = 0;
  const value = (path) => path.split(".").reduce((x, k) => x?.[k], row), literal = (x) => (x[0] === '"' ? JSON.parse(x) : x === "true" ? true : x === "false" ? false : /^\d+$/.test(x) ? Number(x) : x);
  const one = () => {
    if (t[i] === "(") { i++; const r = any(); if (t[i++] !== ")") throw new Error(`Bad query ${text}`); return r; }
    const [name, op, raw] = [t[i++], t[i++], t[i++]]; let a = value(name), b = literal(raw); if (/_on$/.test(name)) [a, b] = [Date.parse(a), Date.parse(b)];
    return op === "~" ? String(a).toLowerCase().includes(String(b).toLowerCase()) : op === "=" ? a === b : op === "!=" ? a !== b : op === "<" ? a < b : op === "<=" ? a <= b : a > b;
  };
  const all = () => { let r = one(); while (t[i] === "AND") { i++; r = one() && r; } return r; }, any = () => { let r = all(); while (t[i] === "OR") { i++; r = all() || r; } return r; };
  const r = any(); if (i !== t.length) throw new Error(`Bad query ${text}`); return r;
}
/** A change request as Bitbucket writes it; `list` leaves out what lists do not tell. */
const shown = (s, p, fields = "", list = false) => {
  const { from, branch, into, sha: h, base, comments, statuses, conflicts, closed_on, reviewers, participants, ...o } = p, end = (name, b, hash) => ({ branch: { name: b }, commit: { type: "commit", hash }, repository: s.repositories[name] ? small(s.repositories[name]) : null });
  return { ...o, source: end(from, branch, h), destination: end(REPO, into, base), ...(fields.includes("+closed_on") ? { closed_on } : {}), ...(!list || fields.includes("+values.reviewers") ? { reviewers } : {}), ...(list ? {} : { participants }) };
};
const paged = (s, q, all) => { const size = s.page || Number(q.query.get("pagelen") ?? 10), at = Number(q.query.get("page") ?? 1), to = new URLSearchParams(q.query); to.set("page", at + 1); return { body: { values: all.slice((at - 1) * size, at * size), pagelen: size, page: at, ...(at * size < all.length ? { next: `https://${q.host}${q.path}?${to}` } : {}) } }; };

export default {
  hosts: [`api.${HOST}`, OWN, HOST, LOG],
  handle(q, side) {
    const s = (side.bitbucket ??= fresh());
    if (q.path === "/lab/set") {
      const { pull: some, fresh: again, ...o } = q.json(); if (again) Object.assign(s, fresh());
      for (const [k, v] of Object.entries(some ?? {})) { const p = s.pulls.find((x) => x.id === Number(k)); p ? Object.assign(p, v) : s.pulls.push(pull(Number(k), v)); }
      Object.assign(s, o); return { body: {} };
    }
    if (q.host === LOG) return q.headers.authorization ? no(400, "A credential has no business here.") : { headers: BYTES, status: q.headers.range ? 206 : 200, body: "far\naway\n" };
    if (q.host === HOST || !q.path.startsWith("/2.0/")) return null;
    const auth = q.headers.authorization ?? "", known = auth === "Bearer bitbucket_lab" || auth === `Basic ${Buffer.from("labby@example.invalid:bitbucket_token").toString("base64")}`;
    if (s.limited > 0) { s.limited--; return no(429, "Rate limit for this resource has been exceeded", s.wait ? { "retry-after": s.wait } : {}); }
    if (auth && !known) return no(401, "Token is invalid, expired, or not supported for this endpoint.");
    const path = decodeURIComponent(q.path.slice(5)), [kind, ...rest] = path.split("/"), fields = q.query.get("fields") ?? "", write = q.method !== "GET";
    for (const [k, v] of Object.entries(s.fail)) if (`${q.method} ${path}`.endsWith(k)) return typeof v === "number" ? no(v, "Made to fail.") : { body: v };
    if (!known && (write || kind !== "repositories" || s.closed)) return no(kind === "repositories" && !write ? 404 : 401, "You may not have access to this repository or it no longer exists in this workspace.");
    if (path === "user") return { body: who("labby") };
    if (kind === "user" && rest.at(-1) === "repositories") return { body: { values: s.permission ? [{ type: "repository_permission", permission: s.permission, repository: { full_name: rest[1] } }] : [] } };
    if (kind === "workspaces" && rest[1] === "members") return paged(s, q, s.members.map((n) => ({ type: "workspace_membership", user: who(n) })));
    if (kind !== "repositories") return no(404, "Resource not found");
    const name = `${rest[0]}/${rest[1]}`, [what, n, more, id, last] = rest.slice(2), body = write && q.body ? q.json() : {};
    if (write && !what) { if (s.repositories[name]) return no(400, "Repository with this Slug and Owner already exists."); return { body: (s.repositories[name] = repository(name, { is_private: body.is_private })) }; }
    const repo = Object.entries(s.repositories).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1]; if (!repo) return no(404, `Repository ${name} not found`);
    if (!what) return { body: repo };
    if (what === "branching-model") return s.model ? { body: s.model } : no(404, "No branching model.");
    if (what === "diff") return { headers: TEXT, body: PATCH };
    if (what === "pipelines") {
      if (write) { s.pipelines.push(pipeline(20 + s.pipelines.length, 1, { target: body.target })); return { status: 201, body: s.pipelines.at(-1) }; }
      const p = s.pipelines.find((x) => String(x.build_number) === n || x.uuid === n); if (!p) return no(404, "No pipeline."); const { steps, ...o } = p;
      if (!more) return { body: o }; if (!id) return paged(s, q, steps);
      const log = s.logs[id]; return log === undefined ? no(404, "No log.") : log === "far" ? { status: 307, headers: { location: `https://${LOG}/log` } } : { headers: BYTES, body: typeof log === "number" ? `${"0123456789abcde\n".repeat(log)}end\n` : log };
    }
    if (what !== "pullrequests") return no(404, "Resource not found");
    if (!n) {
      if (write) { if (!body.title) return no(400, "title: This field is required."); const p = pull(Math.max(...s.pulls.map((x) => x.id)) + 1, { title: body.title, description: body.description, branch: body.source.branch.name, from: body.source.repository?.full_name ?? name, into: body.destination?.branch?.name ?? "main", author: who("labby"), draft: body.draft === true, created_on: now(), updated_on: now() }); s.pulls.push(p); return { status: 201, body: shown(s, p) }; }
      const states = q.query.getAll("state"), filter = q.query.get("q"); let all = s.pulls.filter((p) => !states.length || states.includes(p.state)).map((p) => shown(s, p, fields, true)); try { if (filter) all = all.filter((p) => matches(filter, p)); } catch (e) { return no(400, e.message); }
      return paged(s, q, all.sort((a, b) => Date.parse(b.updated_on) - Date.parse(a.updated_on)));
    }
    const p = name.toLowerCase() === REPO ? s.pulls.find((x) => String(x.id) === n) : undefined; if (!p) return no(404, `Pull request ${n} not found`);
    if (!more) { if (write) { if (body.title !== undefined) p.title = body.title; if (body.description !== undefined) p.description = body.description; if (body.reviewers) p.reviewers = body.reviewers.map((r) => who(r.uuid.slice(1, -1))); p.updated_on = now(); } return { body: shown(s, p, fields) }; }
    if (more === "diff") return { headers: TEXT, body: s.big ? `${PATCH}+${"x".repeat(s.big)}\n` : PATCH };
    if (more === "diffstat") return paged(s, q, [{ type: "diffstat", status: "modified", lines_added: 2, lines_removed: 1, old: { path: "src/a.ts" }, new: { path: "src/a.ts" } }]);
    if (more === "conflicts") return paged(s, q, p.conflicts); if (more === "statuses") return paged(s, q, p.statuses);
    if (more === "commits") return paged(s, q, [{ type: "commit", hash: p.sha, date: p.created_on, message: `${p.title}\n\nAt length.\n`, author: { raw: "Robin <robin@example.invalid>", user: who("robin") } }, { type: "commit", hash: sha(`${p.id}0`), date: day(1), message: "Start", author: { raw: "Someone <some@example.invalid>" } }]);
    if (["merge", "decline"].includes(more)) { if (p.state !== "OPEN") return no(400, "This pull request is already closed."); if (more === "merge" && p.conflicts.length) return no(409, "You can't merge until you resolve all merge conflicts."); Object.assign(p, { state: more === "merge" ? "MERGED" : "DECLINED", closed_on: now(), updated_on: now() }); return s.slow ? { status: 202, body: { type: "task", task_status: "PENDING" } } : { body: shown(s, p) }; }
    const mine = who("labby");
    if (more === "approve" || more === "request-changes") { if (p.author?.nickname === "labby") return no(400, "You can't review your own pull request."); const state = more === "approve" ? "approved" : "changes_requested"; p.participants = [...p.participants.filter((x) => x.user.nickname !== "labby"), { type: "participant", user: mine, role: "PARTICIPANT", approved: state === "approved", state, participated_on: now() }]; return { body: p.participants.at(-1) }; }
    if (more !== "comments") return no(404, "Resource not found");
    if (!id) { if (!write) return paged(s, q, p.comments); if (body.parent && !p.comments.some((c) => c.id === body.parent.id)) return no(400, "parent: Invalid comment."); p.comments.push(comment(s.next++, { user: mine, content: body.content, created_on: now(), ...(body.parent ? { parent: body.parent } : {}), ...(body.inline ? { inline: { from: null, to: null, ...body.inline } } : {}) })); return { status: 201, body: p.comments.at(-1) }; }
    const c = p.comments.find((x) => String(x.id) === id); if (!c) return no(404, "No such comment.");
    if (last === "resolve") { if (q.method === "DELETE") { delete c.resolution; return { status: 204 }; } return { body: (c.resolution = { type: "comment_resolution", user: mine, created_on: now() }) }; }
    if (write) { if (c.user.nickname !== "labby") return no(403, "You may only edit your own comments."); c.content = body.content; } return { body: c };
  },
};

/** What harness/hosts.mjs needs to know of this host (its first lines say what each is). */
export const lab = {
  kind: "bitbucket", host: HOST, hosts: [`api.${HOST}`, OWN, LOG], repository: REPO, remote: `git@${HOST}:${REPO}.git`, env: "", settings: { email: "labby@example.invalid", apiToken: "bitbucket_token" },
  numbers: { open: 1, draft: 2, merged: 3, other: 4, missing: 99 }, heads: { "change-1": "", "change-2": "", "change-4": "" }, page: (n) => `https://${HOST}/${REPO}/pull-requests/${n}`,
  thread: "102", commentOf: "103", reviewer: "{kim}", limit: { limited: 1 }, start: () => ({ fresh: true }),
  async more({ s, call, step: said, tool, busy, set, mine, pr, wanted }) {
    const as = (name, o) => said(`settings ${name}`, async () => { const r = await s.call("server.updateSettings", { patch: { sourceControlHosts: { bitbucket: o } } }); return r._tag; }), again = () => s.call(pr("invalidate"), {}), found = (name) => said(`discovery ${name}`, async () => (await s.call("server.discoverSourceControl", {})).value?.sourceControlProviders.filter((x) => x.kind === "bitbucket"));
    const look = async (n, name) => { await again(); for (const m of ["summary", "detail", "checks", "activity", "reviewerCandidates"]) await call(pr(m), mine(n), `${n} ${name}`); };
    if (!wanted("")) return;
    // Many: pages by the host's own `next`, one time shared by several, and people beyond the first page.
    const many = {}; for (let n = 100; n < 175; n++) many[n] = { title: `Many ${n}`, created_on: day(20), updated_on: n < 160 ? day(21) : day(22) }; await set({ fresh: true, pull: many }); await again();
    let q = { state: "open", limit: 30 }; for (let i = 0; i < 4 && q; i++) { const e = await call(pr("list"), q, `page ${i} of many`); q = e?.value?.nextCursors ? { ...q, cursors: e.value.nextCursors } : null; } await call(pr("list"), { state: "all", query: 'say "x" \\ (y)' }); await call(pr("list"), { state: "all", filters: { author: "Robin" }, limit: 3 }); await call(pr("list"), { state: "closed" });
    await set({ fresh: true, page: 1, members: ["labby", "robin", "sam", "kim", "pat"] }); await look(1, "one to a page"); for (const query of ["Pat", "70:kim", "{sam}", "nobody"]) await call(pr("reviewerCandidates"), { ...mine(1), query }); await set({ page: 0 });
    // Reads that are missing, and answers nobody can read.
    for (const [k, v] of [["/conflicts", 500], ["/diffstat", 500], ["/statuses", 403], ["/comments", 500], ["/commits", 404], ["/repositories", 410], ["/repositories", 500], ["/statuses", {}], ["/pullrequests/1", { id: 1 }], ["/pullrequests/1", 403], ["/members", 403]]) { await set({ fail: { [`GET repositories/acme/gadgets/pullrequests/1${k}`]: v, ...(k.startsWith("/pull") || k === "/members" || k === "/repositories" ? { [k]: v } : {}) } }); await look(1, `with ${k} ${JSON.stringify(v)}`); }
    await set({ fail: {}, permission: "read" }); await look(1, "read only"); await set({ permission: "" }); await look(1, "without a word on permissions"); await set({ permission: "admin" });
    // Reviews: old lines, a refused verdict after its comments, and a merge that takes long.
    await call(pr("submitReview"), { ...mine(1), verdict: "comment", body: "", comments: [{ path: "src/a.ts", position: { kind: "deleted", oldLine: 1 }, body: "Gone?" }, { path: "src/a.ts", position: { kind: "context", oldLine: 3, newLine: 4, side: "left" }, body: "Left." }, { path: "src/a.ts", position: { kind: "context", oldLine: 3, newLine: 4, side: "right" }, body: "Right." }] }); await call(pr("submitReview"), { ...mine(4), verdict: "approve", body: "Mine.", comments: [] }, "one's own");
    await call(pr("replyToThread"), { ...mine(1), threadId: "x1", body: "To nobody." }); await call(pr("setThreadResolution"), { ...mine(1), threadId: "102", resolved: false }, "open again"); await call(pr("updateComment"), { ...mine(1), commentId: "101", kind: "issue-comment", body: "Not mine." }); await call(pr("update"), { ...mine(1), body: "New words." }); await look(1, "reviewed");
    await set({ slow: true }); await call(pr("runAction"), { ...mine(1), action: "merge", mergeMethod: "rebase" }, "a slow merge"); await set({ slow: false }); await call(pr("runAction"), { ...mine(5), action: "close" }, "close a closed one");
    // Pipelines: every way one can be started again, logs that are far away, long or gone.
    const of = (n, target, o = {}) => ({ ...pipeline(n, 2, o), target: { ...pipeline(n, 2).target, ...target } }), ref = (n) => run(2, n);
    await set({ pull: { 2: { statuses: [36, 37, 35, 30, 31, 32, 33, 34].map(ref) } }, pipelines: [of(30, { selector: { type: "custom", pattern: "nightly" } }), of(31, { type: "pipeline_pullrequest_target", source: "change-2", destination: "main", destination_commit: { hash: "b".repeat(12) }, pullrequest: { id: 2 }, selector: { type: "pull-requests", pattern: "**" } }), of(32, { type: "pipeline_commit_target" }), of(33, {}, { state: { name: "IN_PROGRESS" } }), of(34, {}, { has_variables: true }), of(35, { commit: { hash: sha(9) } }), of(36, {}, { steps: ["far", "long", "gone", "more", "last"].map((n) => step(n, "FAILED")) }), of(37, {}, { steps: [step("fine", "SUCCESSFUL"), step("empty", "SUCCESSFUL")] })], logs: { "{step-far}": "far", "{step-long}": 5000, "{step-empty}": "" } });
    await again(); await busy(); await tool("ci_logs", { number: 2 }); await tool("ci_logs", { number: 2, tailLines: 2 }); await tool("ci_rerun", { number: 2 }); await set({ fail: { "/steps": 403 } }); await tool("ci_logs", { number: 2 }); await set({ fail: { "POST repositories/acme/gadgets/pipelines/": 403 } }); await tool("ci_rerun", { number: 2 });
    // Longer than either server reads.
    await set({ fail: {}, big: 9_000_000, logs: { "{step-far}": "far", "{step-long}": 1_100_000 } }); await said("a long diff", async () => { const r = await fetch(`${s.base}/api/pull-requests/diff`, { method: "POST", headers: { cookie: s.cookie, "content-type": "application/json" }, body: JSON.stringify(mine(2)) }), t = await r.text(); return [r.status, t.length, t.slice(-80)]; }); await tool("ci_logs", { number: 2 });
    // Credentials: a token before the pair, a wrong one, and none; each side's own pause.
    await as("a token beside a wrong pair", { accessToken: "bitbucket_lab", apiToken: "wrong" }); await found("with a token"); await look(4, "with a token"); await as("a wrong token", { accessToken: "wrong" }); await found("with a wrong token"); await look(4, "with a wrong token"); await call(pr("comment"), { ...mine(4), body: "No." }, "with a wrong token");
    await as("a pair without its address", { accessToken: "", email: "", apiToken: "bitbucket_token" }); await found("without"); await as("nothing", { accessToken: "", email: "", apiToken: "" }); await found("with nothing"); await look(4, "with nothing"); await call(pr("list"), { state: "open" }, "with nothing"); await call(pr("comment"), { ...mine(4), body: "No." }, "with nothing"); await tool("ci_logs", { number: 4 }); await call("sourceControl.lookupRepository", { provider: "bitbucket", repository: "acme/gadgets" }, "with nothing"); await set({ closed: true }); await look(4, "closed to strangers"); await set({ closed: false, limited: 1 }); await again(); await call(pr("list"), { state: "open" }, "refused with nothing"); await call(pr("list"), { state: "open" }, "paused with nothing"); await as("the pair again", lab.settings); await again(); await call(pr("list"), { state: "open" }, "another credential, another pause"); await set({ limited: 0 });
  },
  // Change 4 comes from a fork.
  prepare: (L) => { rmSync(`${L}/remotes/robin`, { recursive: true, force: true }); mkdirSync(`${L}/remotes/robin`, { recursive: true }); cpSync(`${L}/remotes/acme/gadgets.git`, `${L}/remotes/robin/gadgets.git`, { recursive: true }); },
};
