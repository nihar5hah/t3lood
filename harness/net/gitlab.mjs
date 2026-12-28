// A made-up GitLab behind the lab's `glab` (gitlab/glab.mjs): merge requests, pipelines, issues and projects in memory, one set per server.
// `POST /lab/set {name: value}` changes how it behaves: `version` (GraphQL lists since 17.9), `limited` (refuses that many calls), `signedOut`,
// `old` (no /diffs), `oldAuth` (a glab without `auth status --all`), `noNoteAwards`, `withheld` (a file too large to show), `hosts` {host: login}, `mr: {N: {...}}` (members of a merge request),
// `per` (its largest page), `slow` [words, ms] (calls with these words get what was true when they came, late), `say` [words, {code, out, err}] (what such calls print instead), `fresh` (everything as at the start). harness/net/gitlab/more.mjs uses them.
import { mkdirSync, writeFileSync } from "node:fs"; import { fileURLToPath } from "node:url";
const HOST = "gitlab.com", OWN = "gitlab.acme.invalid", REPO = "acme/gadgets", BASE = "b".repeat(40), START = "c".repeat(40);
const day = (d, h = 10) => `2026-12-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.000Z`, now = () => new Date().toISOString(), sha = (n) => String(n).padStart(40, "a");
const people = [["labby", 1], ["robin", 2], ["sam", 3], ["project_7_bot", 4]], user = (login) => ({ id: people.find((p) => p[0] === login)?.[1] ?? 9, username: login, name: login[0].toUpperCase() + login.slice(1), state: "active", avatar_url: `https://${HOST}/uploads/${login}.png`, web_url: `https://${HOST}/${login}` });
const labels = [{ id: 1, name: "bug", color: "#d9534f", description: "It breaks" }, { id: 2, name: "idea", color: "#5cb85c", description: null }, { id: 3, name: "gone", color: "#000000", description: "", archived: true }];
const note = (id, login, body, o) => ({ id, type: null, body, author: user(login), created_at: day(12), updated_at: day(12), system: false, resolvable: false, noteable_type: "MergeRequest", ...o });
const refs = (n) => ({ base_sha: BASE, head_sha: sha(n), start_sha: START });
const pipeline = (id, status) => ({ id, project_id: 7, status, source: "merge_request_event", web_url: `https://${HOST}/${REPO}/-/pipelines/${id}` });
const job = (id, name, status, o) => ({ id: `gid://gitlab/Ci::Build/${id}`, name, status, allowFailure: false, retried: false, webPath: `/${REPO}/-/jobs/${id}`, detailedStatus: { label: status.toLowerCase(), detailsPath: `/${REPO}/-/jobs/${id}` }, downstreamPipeline: null, ...o });
const stage = (name, status, jobs, more = false) => ({ name, status, detailedStatus: { label: status, detailsPath: `/${REPO}/-/pipelines/1#js-${name}` }, jobs: { nodes: jobs, pageInfo: { hasNextPage: more } } });
const pull = (iid, o) => ({ id: 1000 + iid, iid, project_id: 7, source_project_id: 7, target_project_id: 7, title: `Change ${iid}`, description: `What ${iid} does.`, state: "opened", draft: false, author: user("robin"), source_branch: `change-${iid}`, target_branch: "main", sha: sha(iid), merge_status: "can_be_merged", detailed_merge_status: "mergeable", has_conflicts: false, created_at: day(iid), updated_at: day(iid + 10), merged_at: null, closed_at: null, merge_commit_sha: null, squash_commit_sha: null, reviewers: [], labels: [], changes_count: "1", diff_refs: refs(iid), web_url: `https://${HOST}/${REPO}/-/merge_requests/${iid}`, user: { can_merge: true }, diverged_commits_count: 0, allow_collaboration: false, references: { short: `!${iid}`, full: `${REPO}!${iid}` }, head_pipeline: null, ...o, own: { stages: [], discussions: [], awards: [], approvedBy: [], reviews: {}, remove: true, ...o?.own } });
const issue = (iid, o) => ({ id: 2000 + iid, iid, project_id: 7, title: `Problem ${iid}`, description: `It ${iid} breaks.`, state: "opened", author: user("robin"), created_at: day(iid), updated_at: day(iid + 10), closed_at: null, assignees: [], labels: [], web_url: `https://${HOST}/${REPO}/-/issues/${iid}`, ...o, own: { notes: [], labelEvents: [], stateEvents: [], closedBy: [], related: [], awards: [], ...o?.own } });
const project = (host, path, id, o) => ({ id, path: path.split("/").pop(), name: path.split("/").pop(), path_with_namespace: path, default_branch: "main", visibility: "private", web_url: `https://${host}/${path}`, http_url_to_repo: `https://${host}/${path}.git`, ssh_url_to_repo: `git@${host}:${path}.git`, merge_method: "merge", squash_option: "default_off", ...o });
const fresh = () => ({
  seq: 900, version: "18.2.0-ee", limited: 0, per: 100, hosts: { [HOST]: "labby", [OWN]: "labby" },
  projects: [project(HOST, REPO, 7), project(HOST, "robin/gadgets", 8, { visibility: "public" }), project(OWN, "team/app", 7), project(HOST, "acme/taken", 9)], branches: {},
  pulls: [
    pull(1, { reviewers: [user("labby")], labels: ["bug"], head_pipeline: pipeline(51, "running"), diverged_commits_count: 2, own: {
      stages: [stage("build", "success", [job(71, "compile", "SUCCESS")]), stage("test", "running", [job(72, "unit", "FAILED", { allowFailure: true }), job(73, "slow", "RUNNING"), job(74, "old", "FAILED", { retried: true })])],
      discussions: [{ id: "N1", individual_note: true, notes: [note(101, "robin", "Have a look.", { created_at: day(11) })] }, { id: "T1", individual_note: false, notes: [note(102, "robin", "Why?", { type: "DiffNote", resolvable: true, resolved: false, position: { ...refs(1), position_type: "text", old_path: "src/a.ts", new_path: "src/a.ts", old_line: null, new_line: 2 } }), note(103, "labby", "Look at it.", { type: "DiffNote", resolvable: true, resolved: false, position: { ...refs(1), position_type: "text", old_path: "src/a.ts", new_path: "src/a.ts", old_line: null, new_line: 2 } })] }, { id: "T2", individual_note: false, notes: [note(104, "project_7_bot", "A finding.", { type: "DiscussionNote", resolvable: true, resolved: false })] }, { id: "S1", individual_note: true, notes: [note(105, "robin", "added 1 commit", { system: true })] }],
      awards: [{ id: 1, name: "thumbsup", user: user("robin") }], noteAwards: { 101: [{ id: 2, name: "heart", user: user("labby") }, { id: 3, name: "heart", user: user("robin") }] }, edited: { 103: day(13) } } }),
    pull(2, { draft: true, title: "Draft: Change 2", author: user("labby"), detailed_merge_status: "draft_status", allow_collaboration: true, source_project_id: 8 }),
    pull(3, { state: "merged", merged_at: day(14), closed_at: null, merged_by: user("robin"), merge_commit_sha: "3".repeat(40) }),
    pull(4, { author: user("labby"), has_conflicts: true, merge_status: "cannot_be_merged", detailed_merge_status: "conflict", head_pipeline: pipeline(54, "failed"), own: { stages: [stage("test", "failed", [job(75, "unit", "FAILED")]), stage("deploy", "success", [job(76, "child", "SUCCESS", { webPath: null, downstreamPipeline: { status: "SUCCESS", path: `/${REPO}/-/pipelines/99` } })])], approvedBy: ["sam"] } }),
  ],
  issues: [
    issue(1, { labels: ["bug"], assignees: [user("labby")], own: { notes: [note(201, "robin", "Me too."), note(202, "robin", "mentioned in merge request !1", { system: true, created_at: day(13) }), note(203, "robin", "assigned to @labby", { system: true, created_at: day(12) }), note(204, "robin", "changed title from **Pro{-x-}** to **Pro{+blem 1+}**", { system: true, created_at: day(12, 9) })], labelEvents: [{ id: 1, user: user("robin"), created_at: day(12, 11), action: "add", label: { id: 1, name: "bug" } }, { id: 2, user: user("robin"), created_at: day(12, 12), action: "add", label: null }], stateEvents: [{ id: 1, user: user("labby"), created_at: day(12, 13), state: "closed" }, { id: 2, user: user("labby"), created_at: day(12, 14), state: "reopened" }], closedBy: [1], related: [1, 4], awards: [{ id: 4, name: "tada", user: user("labby") }], noteAwards: { 201: [{ id: 5, name: "eyes", user: user("sam") }] } } }),
    issue(2, { state: "closed", closed_at: day(13) }),
  ],
});
const PATCH = "@@ -1 +1,2 @@\n-export const a = 1;\n+export const a = 2;\n+export const b = 3;\n", LOG = "$ npm test\n1 passing\n1 failing\nerror: it broke\n";
const files = (s) => [{ old_path: "src/a.ts", new_path: "src/a.ts", a_mode: "100644", b_mode: "100644", new_file: false, renamed_file: false, deleted_file: false, diff: PATCH, collapsed: false, too_large: false }, ...(s.withheld ? [{ old_path: s.withheld, new_path: s.withheld, a_mode: "100644", b_mode: "100644", new_file: false, renamed_file: false, deleted_file: false, diff: "", collapsed: true, too_large: true }] : [])];
const out = ({ own, ...m }, details) => ({ ...m, labels: details ? m.labels.map((n) => labels.find((l) => l.name === n) ?? { name: n }) : m.labels });
const no = (status, message) => ({ status, body: { message: `${status} ${message}` } }), gone = () => no(404, "Not found");
const notesOf = (p) => (p.own.discussions ? p.own.discussions.flatMap((d) => d.notes) : p.own.notes), byNew = (a, b) => (a.updated_at < b.updated_at ? 1 : -1);
const touch = (x) => { x.updated_at = now(); return x; }, moji = (l) => ({ nodes: (l ?? []).map((a) => ({ name: a.name, user: { username: a.user.username } })) });
const label = (l, x) => { const n = l.split(",").filter(Boolean); if (x) x.labels = n; return n; };

/** One request to the API: `{status, body, next}`, `body` a text or JSON. */
function rest(s, host, method, path, q, b) {
  if (path === "user") return { body: { ...user(s.hosts[host] ?? "labby"), can_create_project: true } };
  if (path === "users") return { body: people.filter((p) => p[0] === q.get("username")).map((p) => user(p[0])) };
  if (path === "graphql") return { body: graphql(s, b) };
  if (path.startsWith("namespaces/")) { const n = decodeURIComponent(path.slice(11)); return n === "acme" ? { body: { id: 5, full_path: n } } : gone(); }
  if (path === "projects" && method === "POST") { const name = `${b.namespace_id === "5" ? "acme" : "labby"}/${b.path}`; if (s.projects.some((p) => p.path_with_namespace === name)) return no(400, "Bad request - path has already been taken"); const p = project(host, name, ++s.seq, { visibility: b.visibility }); s.projects.push(p); return { status: 201, body: p }; }
  const [, id, tail = ""] = /^projects\/([^/]+)\/?(.*)$/.exec(path) ?? [], p = s.projects.find((x) => x.web_url.startsWith(`https://${host}/`) && (String(x.id) === id || x.path_with_namespace.toLowerCase() === decodeURIComponent(id ?? "").toLowerCase()));
  if (!p) return no(404, "Project Not Found");
  if (!tail) return { body: p };
  const [what, n, ...more] = tail.split("/"), under = more.join("/"), page = Number(q.get("page") ?? 1), per = Math.min(Number(q.get("per_page") ?? 20), s.per), paged = (l) => ({ body: l.slice((page - 1) * per, page * per), next: page * per < l.length ? page + 1 : "" });
  const here = String(p.id) === "7" && host === HOST, details = q.get("with_labels_details") === "true";
  if (what === "labels") return n ? (labels.some((l) => l.name === decodeURIComponent(n)) ? { body: labels.find((l) => l.name === decodeURIComponent(n)) } : no(404, "Label Not Found")) : paged(labels.filter((l) => l.name.includes(q.get("search") ?? "")));
  if (what === "users") return paged(people.map((x) => user(x[0])).filter((u) => u.username.includes(q.get("search") ?? "")));
  if (what === "members") return paged(people.slice(0, 3).map((x) => user(x[0])));
  if (what === "templates") return under ? (under === "bug%20report" ? { body: { name: "bug report", content: "## What broke\n" } } : { body: { name: under, content: null } }) : { body: [{ key: "bug report", name: "bug report" }, { key: "idea" }] };
  if (what === "jobs") return under === "trace" ? (n === "73" ? { body: "" } : ["71", "72", "75"].includes(n) ? { body: `${LOG}job ${n}\n` } : gone()) : ["72", "75"].includes(n) ? { status: 201, body: { id: 80 } } : no(403, "Forbidden - Job is not retryable");
  if (what === "pipelines") return paged(n === "51" ? [{ id: 91, name: "child", allow_failure: false, status: "success", downstream_pipeline: { id: 99, status: "failed", web_url: `https://${HOST}/${REPO}/-/pipelines/99` } }] : []);
  if (what === "repository") {
    if (n === "files") { const f = decodeURIComponent(more[0]), old = q.get("ref") === BASE; return f === "src/a.ts" ? { body: old ? "export const a = 1;\n" : "export const a = 2;\nexport const b = 3;\n" } : f === "pic.png" ? { body: "\u0000PNG" } : no(404, "File Not Found"); }
    if (n === "branches") {
      if (method === "POST") { if (s.branches[b.branch]) return no(400, "Branch already exists"); s.branches[b.branch] = "main"; return { status: 201, body: { name: b.branch } }; }
      const name = decodeURIComponent(more[0]), m = s.pulls.find((x) => x.source_branch === name && x.source_project_id === p.id);
      if (method === "DELETE") { delete s.branches[name]; s.gone = [...(s.gone ?? []), name]; return { status: 204, body: "" }; }
      return !m || s.gone?.includes(name) ? no(404, "Branch Not Found") : { body: { name, default: false, protected: false, commit: { id: m.sha, authored_date: "2026-12-01T10:00:00.000+02:00" } } };
    }
    if (n === "commits") return more[1] === "diff" ? paged(files(s)) : more[1] === "revert" ? { status: 201, body: { id: sha(9) } } : { body: { id: more[0], parent_ids: more[0] === "f".repeat(40) ? [] : [BASE] } };
  }
  const list = what === "issues" ? s.issues : what === "merge_requests" ? s.pulls : null;
  if (!list) return gone();
  if (!n && method === "POST") {
    if (what === "merge_requests" && s.pulls.some((x) => x.source_branch === b.source_branch && x.state === "opened")) return no(409, "Conflict - Another open merge request already exists for this source branch: !1");
    const x = what === "issues" ? issue(s.issues.length + 1, { title: b.title, description: b.description, labels: label(b.labels), assignees: b.assignee_ids.map((i) => user(people.find((y) => y[1] === i)?.[0] ?? "sam")), author: user("labby"), created_at: now(), updated_at: now() }) : pull(s.pulls.length + 1, { title: b.title, description: b.description ?? "", draft: /^draft:/i.test(b.title), source_branch: b.source_branch, target_branch: b.target_branch, source_project_id: p.id, author: user("labby"), created_at: now(), updated_at: now() });
    list.push(x); return { status: 201, body: out(x) };
  }
  if (!n) {
    let l = here ? [...list] : []; const g = (k) => q.get(k), iids = q.getAll("iids[]"), state = g("state");
    if (iids.length) l = l.filter((x) => iids.includes(String(x.iid)));
    if (state && state !== "all") l = l.filter((x) => x.state === state); if (g("author_username")) l = l.filter((x) => x.author.username === g("author_username"));
    if (g("reviewer_username")) l = l.filter((x) => x.reviewers.some((r) => r.username === g("reviewer_username"))); if (g("assignee_username")) l = l.filter((x) => x.assignees.some((r) => r.username === g("assignee_username")));
    if (g("search")) l = l.filter((x) => `${x.title} ${g("in") === "title" ? "" : x.description}`.toLowerCase().includes(g("search").toLowerCase())); if (g("labels")) l = l.filter((x) => label(g("labels")).every((k) => x.labels.includes(k))); if (g("not[labels]")) l = l.filter((x) => !label(g("not[labels]")).some((k) => x.labels.includes(k)));
    if (g("wip")) l = l.filter((x) => x.draft === (g("wip") === "yes")); if (g("source_branch")) l = l.filter((x) => x.source_branch === g("source_branch"));
    return paged(l.sort(byNew).map((x) => ({ ...out(x, details), user_notes_count: notesOf(x).filter((c) => !c.system).length })));
  }
  const x = here && list.find((y) => String(y.iid) === n);
  if (!x) return gone();
  if (!under) {
    if (method === "PUT") {
      for (const [k, v] of Object.entries(b)) if (k === "reviewer_ids") x.reviewers = v.map((i) => user(people.find((y) => y[1] === i)[0])); else if (k === "assignee_ids") x.assignees = v.map((i) => user(people.find((y) => y[1] === i)[0])); else if (k === "add_labels") x.labels = [...new Set([...x.labels, ...label(v)])]; else if (k === "remove_labels") x.labels = x.labels.filter((y) => !label(v).includes(y)); else if (k === "labels") label(v, x); else if (k === "state_event") Object.assign(x, v === "close" ? { state: "closed", closed_at: now() } : { state: "opened", closed_at: null }); else x[k] = v;
      touch(x);
    }
    return { body: { ...out(x, details), user_notes_count: notesOf(x).filter((c) => !c.system).length } };
  }
  const [part, sub, part2, last] = more;
  if (part === "diffs" ) return s.old ? gone() : paged(files(s));
  if (part === "changes") return { body: { ...out(x), changes: files(s), overflow: false, changes_count: "1" } };
  if (part === "raw_diffs") return { body: `diff --git a/src/a.ts b/src/a.ts\nindex 1111111..2222222 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n${PATCH}` };
  if (part === "commits") return paged([{ id: x.sha, title: x.title, created_at: x.created_at, committed_date: x.created_at, author_name: "Robin", author_email: "robin@example.invalid", stats: { additions: 2, deletions: 1, total: 3 } }]);
  if (part === "closed_by") return paged(x.own.closedBy.map((i) => out(s.pulls[i - 1]))); if (part === "related_merge_requests") return paged(x.own.related.map((i) => out(s.pulls[i - 1])));
  if (part === "resource_label_events") return paged(x.own.labelEvents); if (part === "resource_state_events") return paged(x.own.stateEvents);
  if (part === "approve") { if (b?.sha && b.sha !== x.sha) return no(409, "SHA does not match HEAD of source branch"); x.own.approvedBy.push("labby"); return { status: 201, body: {} }; }
  if (part === "cancel_merge_when_pipeline_succeeds") return { status: 201, body: out(x) };
  if (part === "discussions" && !sub) { if (method === "POST") { const c = note(++s.seq, "labby", b.body, { type: "DiffNote", resolvable: true, resolved: false, position: { old_line: null, new_line: null, ...b.position }, created_at: now(), updated_at: now() }); x.own.discussions.push({ id: `T${s.seq}`, individual_note: false, notes: [c] }); touch(x); return { status: 201, body: {} }; } return paged(x.own.discussions); }
  if (part === "discussions") { const d = x.own.discussions.find((y) => y.id === decodeURIComponent(sub)); if (!d) return gone(); if (part2 === "notes") { d.notes.push(note(++s.seq, "labby", b.body, { type: d.notes[0].type, resolvable: true, resolved: false, position: d.notes[0].position, created_at: now(), updated_at: now() })); touch(x); return { status: 201, body: {} }; } for (const c of d.notes) c.resolved = b.resolved; return { body: d }; }
  const awards = (l, i) => { if (method === "POST") { l.push({ id: ++s.seq, name: q.get("name"), user: user("labby") }); return { status: 201, body: l.at(-1) }; } if (method === "DELETE") { l.splice(l.findIndex((a) => String(a.id) === i), 1); return { status: 204, body: "" }; } return paged(l); };
  if (part === "award_emoji") return awards(x.own.awards, sub);
  if (part === "notes" && !sub) {
    if (method === "POST") { const c = note(++s.seq, "labby", b.body, { created_at: now(), updated_at: now() }); if (x.own.discussions) x.own.discussions.push({ id: `N${s.seq}`, individual_note: true, notes: [c] }); else x.own.notes.push(c); touch(x); return { status: 201, body: c }; }
    const f = q.get("activity_filter"), l = notesOf(x).filter((c) => (f === "only_comments" ? !c.system : f === "only_activity" ? c.system : true)).sort((a, c) => (a.created_at < c.created_at ? -1 : 1)); return paged(q.get("sort") === "desc" ? l.reverse() : l);
  }
  const c = notesOf(x).find((y) => String(y.id) === sub); if (part !== "notes" || !c) return no(404, "Note Not Found");
  if (part2 === "award_emoji") return awards(((x.own.noteAwards ??= {})[sub] ??= []), last);
  c.body = b.body; (x.own.edited ??= {})[c.id] = now(); return { body: c };
}

const graphState = (s, p) => ({ iid: String(p.iid), approved: p.own.approvedBy.length > 0, approvedBy: { nodes: p.own.approvedBy.slice(0, 1).map((username) => ({ username })) }, reviewers: { nodes: p.reviewers.map((r) => ({ username: r.username, mergeRequestInteraction: { reviewState: p.own.reviews[r.username] ?? "UNREVIEWED" } })) }, headPipeline: p.head_pipeline && { status: p.head_pipeline.status.toUpperCase() } });
function graphql(s, { query, variables: v = {} }) {
  const on = (t) => query.includes(t), path = String(v.fullPath ?? v.projectPath ?? "").toLowerCase(), known = path === REPO, meta = { metadata: { enterprise: s.version.endsWith("-ee"), version: s.version } }, one = s.pulls.find((x) => String(x.iid) === v.iid), wrap = (m, more) => ({ data: { ...more, project: known ? m : null } });
  if (on("{ metadata { version } }")) return { data: meta };
  if (on("mergeRequestSetReviewers")) { if (!one.reviewers.some((r) => r.username === "labby")) one.reviewers.push(user("labby")); return { data: { mergeRequestSetReviewers: { errors: [] } } }; }
  if (on("mergeRequestRequestChanges")) { if (one.author.username === "labby") return { data: { mergeRequestRequestChanges: { errors: ["Reviewer not found"] } } }; one.own.reviews.labby = "REQUESTED_CHANGES"; return { data: { mergeRequestRequestChanges: { errors: [] } } }; }
  if (on("issue(iid")) { const x = s.issues.find((y) => String(y.iid) === v.iid); if (!s.noNoteAwards) return wrap({ mergeRequest: x ? { notes: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: x.own.notes.filter((c) => !c.system).map((c) => ({ id: `gid://gitlab/Note/${c.id}`, awardEmoji: moji(x.own.noteAwards?.[c.id]) })) } } : null }, { currentUser: { username: "labby" } }); return { errors: [{ message: "Field 'awardEmoji' doesn't exist on type 'Note'" }] }; }
  if (on("mergeRequests(iids") ) return wrap({ mergeRequests: { nodes: s.pulls.filter((p) => v.iids.includes(String(p.iid))).map((p) => (on("diffStatsSummary") ? { iid: String(p.iid), diffStatsSummary: { additions: 2, deletions: 1 } } : graphState(s, p))) } }, on("metadata") ? { metadata: { enterprise: meta.metadata.enterprise } } : {});
  if (on("mergeRequests(")) {
    let l = [...s.pulls].sort(byNew); const want = { opened: "opened", merged: "merged", closed: "closed" }[v.state];
    if (want) l = l.filter((p) => p.state === want); if (v.authorUsername) l = l.filter((p) => p.author.username === v.authorUsername); if (v.reviewerUsername) l = l.filter((p) => p.reviewers.some((r) => r.username === v.reviewerUsername)); if (v.search) l = l.filter((p) => `${p.title} ${p.description}`.toLowerCase().includes(v.search.toLowerCase()));
    if (v.draft !== undefined) l = l.filter((p) => p.draft === v.draft); if (v.labels) l = l.filter((p) => v.labels.every((n) => p.labels.includes(n))); if (v.notLabels) l = l.filter((p) => !v.notLabels.some((n) => p.labels.includes(n))); if (v.approvedBy) l = l.filter((p) => p.own.approvedBy.length); if (v.reviewStates) l = l.filter((p) => Object.values(p.own.reviews).some((r) => v.reviewStates.includes(r)));
    const from = v.after ? Number(atob(v.after)) : 0, to = from + v.first;
    return wrap({ mergeRequests: { pageInfo: { hasNextPage: to < l.length, endCursor: l.length ? btoa(String(Math.min(to, l.length))) : null }, nodes: l.slice(from, to).map((p) => ({ ...graphState(s, p), title: p.title, webUrl: p.web_url, state: p.state, draft: p.draft, createdAt: p.created_at, updatedAt: p.updated_at, mergedAt: p.merged_at, sourceBranch: p.source_branch, targetBranch: p.target_branch, conflicts: p.has_conflicts, mergeStatusEnum: p.has_conflicts ? "CANNOT_BE_MERGED" : "CAN_BE_MERGED", author: { username: p.author.username, name: p.author.name, avatarUrl: p.author.avatar_url }, labels: { nodes: p.labels.map((n) => { const x = labels.find((y) => y.name === n); return { title: n, color: x?.color, description: x?.description }; }) } })) } }, { metadata: { enterprise: meta.metadata.enterprise } });
  }
  if (on("blobs(")) return wrap({ repository: { blobs: { nodes: v.paths.filter((p) => p === "src/a.ts").map((p) => ({ path: p, oid: v.ref })) } } });
  if (!one) return wrap({ mergeRequest: null, visibility: "private" }, on("currentUser") ? { currentUser: { username: "labby" } } : {});
  if (on("adminMergeRequest")) return wrap({ mergeRequest: { userPermissions: { adminMergeRequest: true }, labels: { nodes: one.labels.map((n) => { const x = labels.find((y) => y.name === n); return { title: n, color: x?.color, description: x?.description }; }) } } });
  if (on("sourceBranchProtected")) return wrap({ visibility: "internal", mergeRequest: { author: { username: one.author.username }, userPermissions: { pushToSourceBranch: true }, sourceBranchProtected: false, sourceProject: { visibility: "public" } } }, { currentUser: { username: "labby" } });
  if (on("removeSourceBranch")) return wrap({ mergeRequest: { state: one.state, sourceBranch: one.source_branch, diffHeadSha: one.sha, sourceProject: { fullPath: REPO }, userPermissions: { removeSourceBranch: one.own.remove } } });
  if (on("defaultSquashCommitMessage")) return wrap({ mergeRequest: { title: one.title, squashOnMerge: false, defaultMergeCommitMessage: `Merge branch '${one.source_branch}' into 'main'\n\n${one.title}\n\nCo-authored-by: Claude <noreply@anthropic.com>`, defaultSquashCommitMessage: `${one.title}\n\nCo-authored-by: Claude <noreply@anthropic.com>` } });
  if (on("fileCount")) return wrap({ mergeRequest: { diffStatsSummary: { fileCount: files(s).length }, diffStats: files(s).map((f, i) => ({ path: f.new_path, additions: i ? 5000 : 2, deletions: i ? 0 : 1 })) } });
  if (on("detailedStatus")) return wrap({ mergeRequest: { headPipeline: one.head_pipeline && { path: `/${REPO}/-/pipelines/${one.head_pipeline.id}`, project: { id: "gid://gitlab/Project/7" }, stages: { nodes: one.own.stages, pageInfo: { hasNextPage: false } } } } });
  if (on("mergeStatusEnum")) return wrap({ mergeRequest: { state: one.state, mergeStatusEnum: "CAN_BE_MERGED", detailedMergeStatus: one.detailed_merge_status.toUpperCase(), conflicts: one.has_conflicts, diffHeadSha: one.sha, userPermissions: { updateMergeRequest: true }, headPipeline: one.head_pipeline && { id: `gid://gitlab/Ci::Pipeline/${one.head_pipeline.id}`, status: one.head_pipeline.status.toUpperCase(), succeeded: { count: 1 }, failed: { count: 0 }, stopped: { count: 0 }, jobs: { pageInfo: { hasNextPage: false }, nodes: [] } }, userNotesCount: notesOf(one).filter((c) => !c.system).length, notes: { nodes: [] } } });
  if (on("lastEditedAt")) return wrap({ mergeRequest: { awardEmoji: moji(one.own.awards), notes: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: notesOf(one).map((c) => ({ id: `gid://gitlab/Note/${c.id}`, author: { username: c.author.username, bot: c.author.username.endsWith("_bot") }, lastEditedAt: one.own.edited?.[c.id] ?? null, lastEditedBy: one.own.edited?.[c.id] ? { username: "labby" } : null, resolved: c.resolved ?? false, awardEmoji: moji(one.own.noteAwards?.[c.id]) })) } } }, { currentUser: { username: "labby" } });
  return { errors: [{ message: `The lab knows no such query: ${query.slice(0, 80)}` }] };
}

/** What one call of glab prints: `{code, out, err}`, and `git` for commands to run in the checkout. */
function glab(s, { argv, host, remotes, stdin }) {
  const all = [...argv], flag = (n) => { const i = all.indexOf(n); return i < 0 ? undefined : all.splice(i, 2)[1]; }, many = (n) => { const l = []; for (let v; (v = flag(n)) !== undefined; ) l.push(v); return l; }, is = (n) => { const i = all.indexOf(n); return i >= 0 && !!all.splice(i, 1); };
  const bad = (err, code = 1) => ({ code, out: "", err: `${err}\n` }), hostIn = (u) => u.replace(/^\w+:\/\//, "").replace(/^[^@/]*@/, "").replace(/[:/].*$/, "").toLowerCase(), pathIn = (u) => u.replace(/^\w+:\/\/[^/]+\/|^[^@/]*@[^:]+:/, "").replace(/\.git$/, "");
  if (all[0] === "--version") return { code: 0, out: "glab 1.80.0 (lab)\n", err: "" };
  if (all[0] === "config") return { code: 0, out: "gitlab.com\n", err: "" };
  const named = flag("--hostname");
  if (all[0] === "auth") {
    if (s.oldAuth && all.includes("--all")) return bad("Unknown flag: --all");
    const hosts = s.signedOut ? {} : s.hosts, one = named ?? (is("--all") ? undefined : HOST), tell = (h) => `${h}\n  ✓ Logged in to ${h} as ${hosts[h]} (/lab/config.yml)\n  ✓ Git operations for ${h} configured to use ssh protocol.\n`;
    if (one) return hosts[one] ? { code: 0, out: "", err: tell(one) } : bad(`${one}\n  x ${one} has not been authenticated with glab. Run \`glab auth login --hostname ${one}\` to authenticate.`);
    return Object.keys(hosts).length ? { code: 0, out: "", err: Object.keys(hosts).map(tell).join("") } : bad("No GitLab instances have been authenticated with glab. Run `glab auth login` to authenticate.");
  }
  const remote = remotes.find((u) => s.hosts[hostIn(u)]), at = named ?? (host || (remote ? hostIn(remote) : HOST));
  if (s.signedOut || !s.hosts[at]) return bad(`glab: 401 Unauthorized (HTTP 401)\nTo authenticate, run \`glab auth login\`.`);
  if (s.limited > 0) { s.limited--; return bad("glab: 429 Too Many Requests (HTTP 429)"); }
  const answer = (r, include) => { const status = r.status ?? 200, body = typeof r.body === "string" ? r.body : JSON.stringify(r.body), head = include ? `HTTP/2.0 ${status} OK\r\nContent-Type: application/json\r\n${r.next === undefined ? "" : `X-Next-Page: ${r.next}\r\n`}\r\n` : ""; return { code: status < 400 ? 0 : 1, out: head + body, err: status < 400 ? "" : `glab: ${r.body.message} (HTTP ${status})\n` }; };
  if (all.shift() === "api") {
    const include = is("--include"), method = flag("--method"), input = flag("--input"); many("--header"); const raw = many("--raw-field"), typed = many("--field"), fields = [...raw, ...typed].map((f) => [f.slice(0, f.indexOf("=")), f.slice(f.indexOf("=") + 1)]);
    const b = input ? stdin : fields.length ? Object.fromEntries(fields.map(([k, v]) => [k, v === "@-" ? stdin : v])) : undefined, path = all[0].replace(":fullpath", encodeURIComponent(remote ? pathIn(remote) : "")), i = path.indexOf("?");
    return answer(rest(s, at, method ?? (b ? "POST" : "GET"), i < 0 ? path : path.slice(0, i), new URLSearchParams(i < 0 ? "" : path.slice(i + 1)), b), include);
  }
  const what = all.shift(), repo = flag("--repo") ?? (remote && pathIn(remote)), id = (r) => encodeURIComponent(r);
  if (what === "list") { const q = new URLSearchParams({ source_branch: flag("--source-branch") ?? "", state: is("--all") ? "all" : is("--closed") ? "closed" : is("--merged") ? "merged" : "opened", per_page: flag("--per-page"), page: flag("--page") ?? "1" }); return answer(rest(s, at, "GET", `projects/${id(repo)}/merge_requests`, q)); }
  const message = flag("--message"), squashed = flag("--squash-message"), head = flag("--sha"); flag("--output"); is("--"); const which = all[0] ?? "", page = /^https?:\/\/([^/]+)\/(.+?)\/-\/merge_requests\/(\d+)/.exec(which), p = page ? (page[1] === HOST && page[2] === REPO ? s.pulls.find((x) => String(x.iid) === page[3]) : undefined) : (repo ?? "").toLowerCase() === REPO && at === HOST ? s.pulls.find((x) => String(x.iid) === which.replace(/^[!#]/, "") || x.source_branch === which) : undefined;
  if (!p) return bad(/^\W?\d+$/.test(which) || page ? "ERROR\n\n  404 Not Found (HTTP 404)." : `ERROR\n\n  no open merge request available for "${which}".`);
  if (what === "view") return { code: 0, out: JSON.stringify(out(p)), err: "" };
  if (what === "checkout") return { code: 0, git: [["fetch", "-q", "origin", `+refs/merge-requests/${p.iid}/head:refs/heads/${p.source_branch}`], ["switch", "-q", p.source_branch]], err: `Switched to branch '${p.source_branch}'\n` };
  if (what === "close") Object.assign(p, { state: "closed", closed_at: now() }); else if (what === "reopen") Object.assign(p, { state: "opened", closed_at: null });
  else if (what === "update") { p.draft = is("--draft"); p.title = `${p.draft ? "Draft: " : ""}${p.title.replace(/^Draft: /, "")}`; } else if (what === "rebase") p.diverged_commits_count = 0;
  else if (what === "merge") { if (p.state !== "opened") return bad(`! Merge request !${p.iid} is already ${p.state}.`); if (head !== p.sha) return bad("409 SHA does not match HEAD of source branch: (HTTP 409)"); if (p.has_conflicts || p.draft) return bad("! Merge request is not mergeable (HTTP 405)"); if (!all.includes("--auto-merge=true")) Object.assign(p, { state: "merged", merged_at: now(), merge_commit_sha: "9".repeat(40), said: [message, squashed] }); } else return bad(`unknown command ${what}`);
  touch(p); return { code: 0, out: "", err: `✓ Merge request !${p.iid}\n` };
}

export default {
  hosts: [HOST],
  async handle(q, s) {
    if (!s.pulls) Object.assign(s, fresh());
    if (q.path === "/lab/set") { const { mr, fresh: again, ...o } = q.json(); if (again) { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, fresh()); } Object.assign(s, o); for (const [n, x] of Object.entries(mr ?? {})) Object.assign(s.pulls.find((p) => String(p.iid) === n), x); return { body: {} }; }
    if (q.path !== "/glab") return { status: 404, body: { message: "404 Not Found" } };
    const call = q.json(), has = (x) => x && `${call.argv.join(" ")} ${call.stdin?.query ?? ""}`.includes(x[0]), body = has(s.say) ? s.say[1] : glab(s, call); if (has(s.slow)) await new Promise((r) => setTimeout(r, s.slow[1])); return { body };
  },
};

/** What harness/hosts.mjs needs to know of this host (its first lines say what each is). */
export const lab = {
  kind: "gitlab", host: HOST, repository: REPO, remote: `git@${HOST}:${REPO}.git`,
  numbers: { open: 1, draft: 2, merged: 3, other: 4, missing: 99 }, heads: { "change-1": "refs/merge-requests/1/head", "change-2": "refs/merge-requests/2/head", "change-4": "refs/merge-requests/4/head" },
  page: (n) => `https://${HOST}/${REPO}/-/merge_requests/${n}`, thread: "T1", commentOf: "101", reviewer: "3", label: "idea", issues: { open: "1", closed: "2", missing: "99" }, closedState: "Closed", limit: { limited: 1 },
  // The servers' NODE_OPTIONS hold hooks that are not for glab.
  prepare(L) { mkdirSync(`${L}/bin`, { recursive: true }); writeFileSync(`${L}/bin/glab`, `#!/bin/sh\nunset NODE_OPTIONS\nexec ${process.execPath} ${fileURLToPath(new URL("./gitlab/glab.mjs", import.meta.url))} "$@"\n`, { mode: 0o755 }); },
};
