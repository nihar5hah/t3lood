// The made-up host behind src/host_example.blood, and the shortest example of a host's site for harness/hosts.mjs: change
// requests, issues and repositories in memory, one set per server. `POST /api/OPERATION` with the token "example_lab".
const HOST = "code.example-host.invalid", REPO = "acme/gadgets";
const day = (d, h = 10) => `2026-12-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.000Z`, now = () => new Date().toISOString();
const who = (login) => ({ login, name: login[0].toUpperCase() + login.slice(1), avatarUrl: null }), sha = (n) => String(n).padStart(40, "a");
const pull = (number, o) => ({ number, title: `Change ${number}`, body: `What ${number} does.`, state: "open", isDraft: false, author: who("robin"), headBranch: `change-${number}`, headSha: sha(number), baseBranch: "main", mergeability: "mergeable", createdAt: day(number), updatedAt: day(number + 10), closedAt: null, mergedAt: null, labels: [], reviewRequestLogins: [], reviewers: [], checks: [], comments: [], threads: [], private: false, ...o });
const issue = (key, o) => ({ key, title: `Problem ${key}`, body: `It ${key} breaks.`, state: "open", createdAt: day(Number(key)), updatedAt: day(Number(key) + 10), closedAt: null, comments: [], labels: [], ...o });
const fresh = () => ({
  pulls: [
    pull(1, { reviewRequestLogins: ["labby"], checks: [{ name: "build", status: "success", description: null, url: `https://${HOST}/ci/1` }, { name: "lint", status: "pending", description: null, url: null }], threads: [{ id: "T1", path: "src/a.ts", line: 1, comments: [{ id: "R1", author: who("robin"), body: "Why?", createdAt: day(12), url: null }] }], comments: [{ id: "C1", author: who("robin"), body: "Have a look.", createdAt: day(11) }] }),
    pull(2, { isDraft: true, author: who("labby") }), pull(3, { state: "merged", mergedAt: day(14), closedAt: day(14), mergedBy: who("robin"), mergeCommitSha: "3".repeat(40) }), pull(4, { mergeability: "conflicting", author: who("labby") }),
  ],
  issues: [issue("1", { comments: [{ id: "I1", author: who("robin"), body: "Me too.", createdAt: day(12), url: null }] }), issue("2", { state: "closed", closedAt: day(13) })],
  repositories: { [REPO]: "main", "acme/taken": "main" }, limited: 0,
});
const no = (status, message, headers) => ({ status, headers, body: { message } });
const PATCH = "diff --git a/src/a.ts b/src/a.ts\nindex 1111111..2222222 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n-export const a = 1;\n+export const a = 2;\n+export const b = 3;\n";
const row = (p) => ({ number: p.number, title: p.title, url: `https://${HOST}/${REPO}/pull/${p.number}`, author: p.author, headBranch: p.headBranch, baseBranch: p.baseBranch, state: p.state, isDraft: p.isDraft, mergeability: p.mergeability, additions: 2, deletions: 1, createdAt: p.createdAt, closedAt: p.closedAt, mergedAt: p.mergedAt, updatedAt: p.updatedAt, reviewRequestLogins: p.reviewRequestLogins, labels: p.labels, checksState: p.checks.length ? "pending" : null });
const may = (p) => ({ actions: p.state === "open" ? ["merge", p.isDraft ? "ready" : "draft", "close"] : p.state === "closed" ? ["reopen"] : ["delete-branch"], comment: true, resolve: false, verdicts: ["comment", "approve"], requestReviewers: true, editChangeRequest: true });
const whole = (p) => ({ ...row(p), headSha: p.headSha, body: p.body, changedFiles: 1, ...(p.mergedBy ? { mergedBy: p.mergedBy, mergeCommitSha: p.mergeCommitSha } : {}), reviewers: p.reviewers, checks: p.checks, mergeCapabilities: { merge: true, squash: true, rebase: false }, viewerPermissions: may(p) });
const said = (p) => ({ comments: p.comments.map((c) => ({ kind: "issue-comment", url: null, path: null, reviewState: null, canEdit: c.author.login === "labby", ...c })), commentCount: p.comments.length, commentsTruncated: false, reviewThreads: p.threads.map((t) => ({ side: "right", isResolved: false, isOutdated: false, ...t })), commits: [{ oid: p.headSha, messageHeadline: p.title, committedDate: p.createdAt }] });
const mine = (p) => ({ number: p.number, title: p.title, url: row(p).url, base: p.baseBranch, head: p.headBranch, sha: p.headSha, state: p.state, draft: p.isDraft, updated: p.updatedAt, cross: false, headRepository: REPO });
const short = (i) => ({ tracker: "example", host: HOST, scope: REPO, key: i.key, displayKey: `#${i.key}`, title: i.title, url: `https://${HOST}/${REPO}/issues/${i.key}`, author: who("robin"), state: i.state === "open" ? OPEN : CLOSED, createdAt: i.createdAt, updatedAt: i.updatedAt, closedAt: i.closedAt, assignees: [], labels: i.labels, commentCount: i.comments.length });
const OPEN = { name: "Open", category: "open" }, CLOSED = { name: "Closed", category: "closed", closeReason: "completed" };
const add = (l, o) => { l.push({ id: `N${l.length + 1}`, author: who("labby"), createdAt: now(), url: null, ...o }); return {}; };
const ops = {
  hello: () => ({}), getViewer: () => ({ viewer: "labby" }),
  listChangeRequests: (s, i) => { const q = (i.query ?? "").toLowerCase(), all = s.pulls.filter((p) => (i.state === "all" || p.state === i.state) && p.title.toLowerCase().includes(q) && (i.involvement !== "authored" || p.author.login === i.viewer) && (i.involvement !== "reviewing" || p.reviewRequestLogins.includes(i.viewer)) && (!i.cursor || p.updatedAt < i.cursor.updatedBefore)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)); return { items: all.slice(0, i.limit).map(row), truncated: all.length > i.limit, continues: true }; },
  getChangeRequest: (s, i, p) => whole(p), getChangeRequestSummary: (s, i, p) => whole(p), getChangeRequestActivity: (s, i, p) => said(p), getViewerPermissions: (s, i, p) => may(p),
  getDiff: () => ({ patch: PATCH, truncated: false, nextCursor: null }), getDiffFilePaths: () => ({ files: [{ oldPath: "src/a.ts", newPath: "src/a.ts" }], nextCursor: null }), getFileRevisions: (s, i, p) => ({ revisions: Object.fromEntries(i.paths.filter((x) => x === "src/a.ts").map((x) => [x, p.headSha])), complete: true }),
  listReviewerCandidates: (s, i, p) => ({ candidates: ["robin", "sam"].map((n) => ({ ...who(n), id: n, kind: "user", isRequested: p.reviewRequestLogins.includes(n) })), truncated: false }),
  searchRepositoryAuthors: () => ({ items: [who("labby"), who("robin")], truncated: false }), listRepositoryLabels: () => ({ items: [], truncated: false }),
  setReviewerRequest: (s, i, p) => { const n = i.reviewers.map((r) => r.id); p.reviewRequestLogins = i.requested ? [...new Set([...p.reviewRequestLogins, ...n])] : p.reviewRequestLogins.filter((x) => !n.includes(x)); return {}; },
  comment: (s, i, p) => add(p.comments, { body: i.body }), updateComment: (s, i, p) => { const c = p.comments.find((x) => x.id === i.commentId); if (!c) return no(404, "No such comment."); c.body = i.body; return {}; },
  replyToThread: (s, i, p) => { const t = p.threads.find((x) => x.id === i.threadId); return t ? add(t.comments, { body: i.body }) : no(404, "No such conversation."); },
  submitReview: (s, i, p) => { for (const c of i.comments ?? []) p.threads.push({ id: `T${p.threads.length + 1}`, path: c.path, line: c.position.newLine ?? c.position.oldLine, comments: [{ id: `R${p.threads.length + 1}`, author: who("labby"), body: c.body, createdAt: now(), url: null }] }); return add(p.comments, { kind: "review", body: i.body, reviewState: i.verdict }); },
  updateChangeRequest: (s, i, p) => { if (i.title !== undefined) p.title = i.title; if (i.body !== undefined) p.body = i.body; return {}; },
  runAction: (s, i, p) => { if (i.action === "merge" && p.mergeability !== "mergeable") return no(409, "The change request has conflicts."); if (i.action === "merge") Object.assign(p, { state: "merged", mergedAt: now(), closedAt: now() }); if (i.action === "close") Object.assign(p, { state: "closed", closedAt: now() }); if (i.action === "reopen") Object.assign(p, { state: "open", closedAt: null }); if (i.action === "ready") p.isDraft = false; if (i.action === "draft") p.isDraft = true; return whole(p); },
  // The git side.
  listByHead: (s, i) => s.pulls.filter((p) => p.headBranch === i.head.replace(/^.*:/, "") && (i.state === "all" || p.state === i.state)).slice(0, i.limit).map(mine),
  getByReference: (s, i) => { const p = s.pulls.find((x) => String(x.number) === i.reference.replace(/^.*\/pull\/|^#/, "")); return p ? mine(p) : no(404, "No such change request."); },
  create: (s, i) => { const p = pull(s.pulls.length + 1, { title: i.title, body: i.body, isDraft: i.draft, headBranch: i.head.replace(/^.*:/, ""), baseBranch: i.base, author: who("labby"), private: i.private, createdAt: now(), updatedAt: now() }); s.pulls.push(p); return mine(p); },
  getRepository: (s, i) => (s.repositories[i.repository] ? repository(i.repository, s) : no(404, "No such repository.")), createRepository: (s, i) => { if (s.repositories[i.repository]) return no(422, "That name is taken."); s.repositories[i.repository] = "main"; return repository(i.repository, s); },
  companion: (s, i) => repository(`${i.repository}.private`, s),
  // Issues.
  listIssues: (s, i) => { const l = s.issues.filter((x) => (i.state === "all" || x.state === i.state) && x.title.toLowerCase().includes((i.query ?? "").toLowerCase())).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)), from = Number(i.cursor || 0); return { items: l.slice(from, from + i.limit).map(short), next: from + i.limit < l.length ? String(from + i.limit) : "" }; },
  getIssues: (s, i) => s.issues.filter((x) => i.keys.includes(x.key)).map(short),
  getIssue: (s, i, _, x) => ({ head: short(x), tail: { writable: true, viewerPermissions: { edit: true, comment: true, setState: true, labels: true, assignees: false }, states: [OPEN, CLOSED], viewer: "labby", body: x.body, comments: x.comments, commentsCursor: null, events: [], linkedPullRequests: [] } }),
  getComments: (s, i, _, x) => ({ comments: x.comments, nextCursor: null }), createIssue: (s, i) => { const x = issue(String(s.issues.length + 1), { title: i.title, body: i.body }); s.issues.push(x); const { key, displayKey, url } = short(x); return { key, displayKey, url }; },
  commentIssue: (s, i, _, x) => add(x.comments, { body: i.body }), updateIssue: (s, i, _, x) => { for (const k of ["title", "body", "labels"]) if (i[k] !== undefined) x[k] = i[k]; return {}; }, stateIssue: (s, i, _, x) => { x.state = i.state === "Open" ? "open" : "closed"; x.closedAt = i.state === "Open" ? null : now(); return {}; },
  getCandidates: () => ({ labels: [{ name: "bug", color: null, description: null }], assignees: [], truncated: false }),
};
const repository = (name, s) => ({ name, url: `https://${HOST}/${name}.git`, ssh: `git@${HOST}:${name}.git`, defaultBranch: s.repositories[name] ?? "main" });
const issueOps = ["getIssue", "getComments", "commentIssue", "updateIssue", "stateIssue"];

export default {
  hosts: [HOST],
  handle(q, s) {
    if (!s.pulls) Object.assign(s, fresh());
    if (q.path === "/lab/set") { Object.assign(s, q.json()); return { body: {} }; }
    const op = q.path.replace(/^\/api\//, ""), i = q.json();
    if (q.method !== "POST" || !Object.hasOwn(ops, op)) return no(400, `No operation ${op}.`);
    if (q.headers.authorization !== "Bearer example_lab") return no(401, "Unknown token.");
    if (s.limited > 0) { s.limited--; return no(429, "Too many requests.", { "retry-after": "2" }); }
    const p = s.pulls.find((x) => x.number === i.number), x = s.issues.find((y) => y.key === i.key);
    if ((i.number !== undefined && !p) || (issueOps.includes(op) && !x)) return no(404, "Not found.");
    const out = ops[op](s, i, p, x); return "status" in out && "body" in out ? out : { body: out };
  },
};

/** What harness/hosts.mjs needs to know of this host (its first lines say what each is). */
export const lab = {
  kind: "example", only: "blood", host: HOST, repository: REPO, remote: `git@${HOST}:${REPO}.git`, env: "EXAMPLE_HOST_TOKEN=example_lab", settings: {},
  numbers: { open: 1, draft: 2, merged: 3, other: 4, missing: 99 }, heads: { "change-1": "refs/pull/1/head", "change-2": "refs/pull/2/head", "change-4": "refs/pull/4/head" },
  page: (n) => `https://${HOST}/${REPO}/pull/${n}`, thread: "T1", commentOf: "C1", reviewer: "sam", issues: { open: "1", closed: "2", missing: "99" }, limit: { limited: 1 },
};
