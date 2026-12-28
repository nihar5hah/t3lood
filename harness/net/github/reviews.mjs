// Pull request writes, and the reads they and the watches need. The pulls part's own answers win when its file sorts first.
const gone = (what) => { throw { type: "NOT_FOUND", message: `Could not resolve to a ${what}.`, path: ["repository", "pullRequest"] }; };
const find = (s, n) => s.prs.find((p) => p.number === Number(n));
const need = (s, n) => find(s, n) ?? gone(`PullRequest with the number of ${n}`);
const page = (nodes, more = {}) => ({ __typename: "Connection", totalCount: nodes.length, filteredCount: nodes.length, pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: nodes.length ? "end" : null }, nodes, ...more });
const now = (s) => new Date((s.clock = (s.clock ?? Date.parse("2026-12-01T10:00:00Z")) + 60_000)).toISOString().replace(".000", "");
const id = (p) => `PR_${p.number}`;
const actor = (u) => (u ? { ...u, isBot: undefined } : null);
const remark = (s, p, c) => ({ __typename: "IssueComment", id: c.id, body: c.body, createdAt: c.at, lastEditedAt: c.edited ?? null, url: c.url ?? `https://github.com/acme/widgets/pull/${p.number}#${c.id}`, isMinimized: false, author: actor(c.author), pullRequest: { id: id(p) }, reactionGroups: groups(s, c.id), pullRequestReview: null });
const groups = (s, on) => ["THUMBS_UP", "HEART"].map((content) => { const who = s.reactions?.[`${on} ${content}`] ?? []; return { __typename: "ReactionGroup", content, viewerHasReacted: who.includes("labby"), reactors: { totalCount: who.length, nodes: who.map((login) => ({ __typename: "User", login })) } }; });
const thread = (s, p, t, v = {}) => ({ __typename: "PullRequestReviewThread", id: t.id, isResolved: t.resolved ?? false, isOutdated: false, path: t.path ?? "src/a.ts", line: t.line ?? 2, diffSide: t.side ?? "RIGHT", pullRequest: { id: id(p) }, comments: page(t.comments.map((c) => ({ ...remark(s, p, c), __typename: "PullRequestReviewComment" }))) });
const context = (c) => (c.context ? { __typename: "StatusContext", targetUrl: null, description: null, createdAt: "2026-12-01T10:00:00Z", isRequired: false, ...c } : { __typename: "CheckRun", startedAt: "2026-12-01T10:00:00Z", completedAt: c.status === "COMPLETED" ? "2026-12-01T10:05:00Z" : null, detailsUrl: null, isRequired: false, checkSuite: { __typename: "CheckSuite", workflowRun: null }, ...c });
const rollup = (p) => (p.checks.length ? { state: p.checks.some((c) => c.conclusion === "FAILURE") ? "FAILURE" : p.checks.some((c) => c.status !== "COMPLETED") ? "PENDING" : "SUCCESS", contexts: page(p.checks.map(context), { checkRunCountsByState: count(p.checks), statusContextCountsByState: [] }) } : null);
const count = (checks) => Object.entries(Object.groupBy(checks, (c) => c.conclusion ?? c.status)).map(([state, l]) => ({ state, count: l.length }));
const team = { __typename: "Team", slug: "core", combinedSlug: "acme/core", teamName: "Core", teamAvatarUrl: null };
// One pull request with every field any read asks for.
const whole = (s, p) => ({
  __typename: "PullRequest", id: id(p), number: p.number, title: p.title, url: `https://github.com/acme/widgets/pull/${p.number}`, body: p.body, state: p.state, isDraft: p.isDraft, mergeable: p.mergeable ?? "MERGEABLE", mergeStateStatus: p.mergeState ?? "CLEAN", reviewDecision: p.decision ?? null,
  additions: p.additions, deletions: p.deletions, changedFiles: p.changedFiles, createdAt: p.createdAt, updatedAt: p.updatedAt, mergedAt: p.mergedAt, closedAt: p.closedAt, mergeCommit: p.mergedAt ? { oid: "c".repeat(40) } : null, mergedBy: p.mergedAt ? actor(s.viewer) : null,
  headRefName: p.headRefName, baseRefName: p.baseRefName, headRefOid: p.headRefOid, isCrossRepository: p.cross ?? false, maintainerCanModify: p.maintainers ?? false, headRepositoryOwner: { __typename: p.cross ? "User" : "Organization", login: p.cross ? "octo" : "acme" },
  headRepository: { __typename: "Repository", id: "R_widgets", nameWithOwner: "acme/widgets", viewerPermission: s.repo.viewerPermission }, headRef: p.deleted ? null : { id: `REF_${p.number}` }, author: actor(p.author), autoMergeRequest: p.auto ? { mergeMethod: p.auto } : null, mergeQueueRemovals: page(p.removals ?? []),
  isInMergeQueue: !!p.queued, mergeQueueEntry: p.queued ? { state: "QUEUED", position: 1 } : null, isMergeQueueEnabled: !!s.repo.queue, viewerCanUpdate: true, viewerDidAuthor: p.author.login === "labby", viewerCanUpdateBranch: (p.behind ?? 0) > 0, viewerMergeBodyText: p.mergeText ?? p.body,
  reviewRequests: page(p.reviewers.map((r) => ({ requestedReviewer: s.users[r] ? { __typename: "User", ...s.users[r] } : { ...team, slug: r } }))), labels: page(p.labels.map((l) => ({ __typename: "Label", ...l }))), latestReviews: page(p.reviews.map((r) => ({ state: r.state, isMinimized: false, author: actor(r.author) }))),
  commits: page([{ commit: { id: "C_1", oid: p.headRefOid, messageHeadline: p.title, committedDate: p.createdAt, parents: { totalCount: 1 }, authors: page([{ name: "Octo", email: "octo@example.invalid", avatarUrl: "https://avatars.githubusercontent.com/u/2?v=4", user: { login: p.author.login } }]), statusCheckRollup: rollup(p) } }]),
  comments: page(p.comments.map((c) => remark(s, p, c))), reviews: page(p.reviews.map((r) => ({ __typename: "PullRequestReview", id: r.id, body: r.body, state: r.state, submittedAt: r.at, lastEditedAt: null, url: `https://github.com/acme/widgets/pull/${p.number}#${r.id}`, isMinimized: false, author: actor(r.author), reactionGroups: groups(s, r.id) }))),
  reviewThreads: page(p.threads.map((t) => thread(s, p, t))), reviewDismissals: page([]), timelineItems: page([]), reactionGroups: groups(s, id(p)), files: page(p.files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions, viewerViewedState: p.viewed?.includes(f.path) ? "VIEWED" : "UNVIEWED" }))),
  stack: p.stack?.prs ? { number: p.stack.number, size: p.stack.prs.length, baseRefName: "main" } : null, stackEntry: p.stack?.prs ? { position: p.stack.prs.indexOf(p.number) + 1 } : null,
  baseRef: { __typename: "Ref", compare: { behindBy: p.behind ?? 0 }, rules: page(s.repo.rules ?? []), refUpdateRule: null },
});
const repo = (s, v) => ({
  __typename: "Repository", ...s.repo, mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true, autoMergeAllowed: true, defaultBranchRef: { name: "main" }, ref: { __typename: "Ref", rules: page(s.repo.rules ?? []), refUpdateRule: null, target: { __typename: "Commit", oid: find(s, String(v.ref ?? "").match(/change-(\d+)/)?.[1])?.headRefOid ?? "b".repeat(40) } }, ...s.repo.over,
  pullRequest: v.number === undefined ? null : whole(s, need(s, v.number)), assignableUsers: page(Object.values(s.users).filter((u) => !v.query || u.login.includes(v.query))), mentionableUsers: page(Object.values(s.users)), labels: page(s.labels.map((l) => ({ __typename: "Label", ...l }))),
  pullRequests: page(s.prs.filter((p) => !v.head || (p.headRefName === v.head && p.state === "OPEN")).map((p) => whole(s, p))),
});
const read = (v, s) => ({ viewer: s.viewer, repository: v.owner !== undefined && `${v.owner}/${v.name}` !== "acme/widgets" ? gone("Repository") : repo(s, v), node: v.subjectId || v.threadId ? node(s, v.subjectId ?? v.threadId) : v.repositoryId ? repo(s, v) : null });
const node = (s, x) => { for (const p of s.prs) { if (id(p) === x) return whole(s, p); for (const c of p.comments) if (c.id === x) return remark(s, p, c); for (const r of p.reviews) if (r.id === x) return { __typename: "PullRequestReview", id: x, reviewPullRequest: { id: id(p) } }; for (const t of p.threads) { if (t.id === x) return { ...thread(s, p, t), threadPullRequest: { id: id(p) } }; for (const c of t.comments) if (c.id === x) return { __typename: "PullRequestReviewComment", id: x, reviewCommentPullRequest: { id: id(p) } }; } } return null; };
// `GraphQLResolver.aliased` repeats an operation's fields under r0_, r1_.. with variables of the same prefix.
const aliased = (make) => (v, s, q) => { const { query } = q.json(), out = {}, seen = new Map(); for (const [, alias, field] of query.matchAll(/(\w+)\s*:\s*(repository|markFileAsViewed|unmarkFileAsViewed)\b/g)) { const prefix = alias.slice(0, alias.length - field.length), mine = Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith(prefix)).map(([k, x]) => [k.slice(prefix.length), x])); if (!seen.has(prefix)) try { seen.set(prefix, make(mine, s)); } catch { seen.set(prefix, null); } out[alias] = seen.get(prefix)?.[field] ?? null; } return Object.keys(out).length ? out : make(v, s); };
const by = (s, x) => s.prs.find((p) => id(p) === x) ?? gone(`node with the global id of '${x}'`);
const change = (field, f, wrap = (pullRequest) => ({ pullRequest })) => (v, s) => { const p = by(s, v.pullRequestId ?? v.input?.pullRequestId); f(p, v, s); p.updatedAt = now(s); return { [field]: wrap(whole(s, p)) }; };
const refuse = (p) => { if (p.refuse) throw { type: "UNPROCESSABLE", message: p.refuse }; };
const graphql = {
  RoutingIdentityViewer: (v, s) => ({ viewer: s.viewer }),
  PullRequestMergeability: (v, s) => ({ nodes: v.ids.map((x) => { const p = s.prs.find((p) => id(p) === x); return p ? whole(s, p) : null; }) }),
  PullRequestCommitStats: () => ({ nodes: [] }), ActorAvatars: () => ({ nodes: [] }),
  AddComment: (v, s) => { const p = by(s, v.subjectId); p.comments.push({ id: `IC_${s.next = (s.next ?? 0) + 1}`, body: v.body, author: s.viewer, at: now(s) }); return { addComment: { clientMutationId: null } }; },
  AddReviewThreadReply: (v, s) => { for (const p of s.prs) for (const t of p.threads) if (t.id === v.threadId) { const x = `RC_${s.next = (s.next ?? 0) + 1}`; t.comments.push({ id: x, body: v.body, author: s.viewer, at: now(s) }); return { addPullRequestReviewThreadReply: { comment: { id: x } } }; } gone("thread"); },
  AddReaction: (v, s) => { ((s.reactions ??= {})[`${v.subjectId} ${v.content}`] ??= []).push("labby"); return { addReaction: { reaction: { content: v.content } } }; },
  RemoveReaction: (v, s) => { (s.reactions ??= {})[`${v.subjectId} ${v.content}`] = []; return { removeReaction: { reaction: { content: v.content } } }; },
  ResolveReviewThread: (v, s) => { for (const p of s.prs) for (const t of p.threads) if (t.id === v.threadId) t.resolved = true; return { resolveReviewThread: { thread: { isResolved: true } } }; },
  UnresolveReviewThread: (v, s) => { for (const p of s.prs) for (const t of p.threads) if (t.id === v.threadId) t.resolved = false; return { unresolveReviewThread: { thread: { isResolved: false } } }; },
  UpdatePullRequest: change("updatePullRequest", (p, v) => { if (v.title !== undefined) p.title = v.title; if (v.body !== undefined) p.body = v.body; if (v.maintainerCanModify !== undefined) p.maintainers = v.maintainerCanModify; }),
  RevertPullRequest: (v, s) => { by(s, v.pullRequestId); return { revertPullRequest: { revertPullRequest: { id: "PR_99" } } }; },
  UpdateIssueComment: (v, s) => { for (const p of s.prs) for (const c of p.comments) if (c.id === v.commentId) { c.body = v.body; c.edited = now(s); } return { updateIssueComment: { issueComment: { id: v.commentId } } }; },
  UpdateReviewComment: (v, s) => { for (const p of s.prs) for (const t of p.threads) for (const c of t.comments) if (c.id === v.commentId) { c.body = v.body; c.edited = now(s); } return { updatePullRequestReviewComment: { pullRequestReviewComment: { id: v.commentId } } }; },
  SetFileViewed: aliased((v, s) => { const p = by(s, v.pullRequestId); p.viewed = (p.viewed ?? []).filter((x) => x !== v.path); if (v.viewed) p.viewed.push(v.path); return { markFileAsViewed: { clientMutationId: null }, unmarkFileAsViewed: { clientMutationId: null } }; }),
  MergePullRequest: change("mergePullRequest", (p, v, s) => { refuse(p); p.state = "MERGED"; p.mergedAt = p.closedAt = now(s); }),
  EnablePullRequestAutoMerge: change("enablePullRequestAutoMerge", (p, v) => { refuse(p); p.auto = v.input.mergeMethod; }),
  DisablePullRequestAutoMerge: change("disablePullRequestAutoMerge", (p) => { p.auto = null; }),
  DisableStackAutoMerge: change("disablePullRequestAutoMerge", (p) => { p.auto = null; }),
  EnqueuePullRequest: change("enqueuePullRequest", (p) => { p.queued = true; }, (pullRequest) => ({ mergeQueueEntry: { pullRequest } })),
  DequeuePullRequest: change("dequeuePullRequest", (p) => { p.queued = false; }, (pullRequest) => ({ mergeQueueEntry: { pullRequest } })),
  UpdatePullRequestBranch: change("updatePullRequestBranch", (p) => { p.behind = 0; }),
  MarkPullRequestReadyForReview: change("markPullRequestReadyForReview", (p) => { p.isDraft = false; }),
  ConvertPullRequestToDraft: change("convertPullRequestToDraft", (p) => { p.isDraft = true; }),
  ClosePullRequest: change("closePullRequest", (p, v, s) => { p.state = "CLOSED"; p.closedAt = now(s); }),
  ReopenPullRequest: change("reopenPullRequest", (p) => { p.state = "OPEN"; p.closedAt = null; }),
  DeletePullRequestBranch: (v, s) => { for (const p of s.prs) if (v.input.refUpdates[0].name === `refs/heads/${p.headRefName}`) p.deleted = true; return { updateRefs: { clientMutationId: null } }; },
};
for (const op of ["PullRequestCore", "PullRequestCheckContexts", "PullRequestPreview", "PullRequestActivity", "PullRequestHeads", "PullRequestNodeId", "PullRequestSubject", "ViewerPermissions", "ReviewerCandidates", "LabelCandidates", "RepositoryLabels", "RepositoryAuthors", "PullRequestFilesViewed", "PullRequestFileStats", "PullRequestMergeMessage", "PullRequestActionState", "PullRequestBranchToDelete", "PullRequestSourceBranch", "PullRequestBaseMergeRules", "ReviewThreads", "ReviewThreadPages", "ReviewThreadComments", "ReviewDismissals", "PullRequestConversation", "ConversationThreadComments"]) graphql[op] = read;
for (const op of ["PullRequestSummary", "PullRequestSummaryWithStacks", "PullRequestStats", "PullRequestStackMembership", "PullRequestWatchFingerprint", "PullRequestBranchAccess"]) graphql[op] = aliased(read);
const search = (v, s) => { const state = /is:(open|closed|merged)/.exec(v.q)?.[1], word = v.q.split(" ").filter((w) => !w.includes(":")).join(" ").toLowerCase(); return { search: page(s.prs.filter((p) => (!state || p.state === state.toUpperCase()) && (!word || p.title.toLowerCase().includes(word)) && (!v.q.includes("author:") || p.author.login === "labby")).map((p) => ({ ...whole(s, p), repository: { nameWithOwner: "acme/widgets" } }))) }; };
graphql.PullRequestSearch = graphql.PullRequestSearchWithStacks = search;
graphql.PullRequestsByHead = aliased((v, s) => ({ repository: { pullRequests: { nodes: s.prs.filter((p) => p.headRefName === v.head && v.states.includes(p.state)).reverse().slice(0, v.first).map((p) => ({ ...whole(s, p), isCrossRepository: false, headRepository: { name: "widgets", nameWithOwner: "acme/widgets" }, headRepositoryOwner: { __typename: "Organization", login: "acme" } })) } } }));
graphql.PullRequestList = (v, s) => ({ repository: { pullRequests: page(s.prs.filter((p) => !v.states || v.states.includes(p.state)).map((p) => ({ ...whole(s, p), repository: { nameWithOwner: "acme/widgets" } }))) } });
const restPr = (s, p) => ({ id: p.number, node_id: id(p), number: p.number, title: p.title, body: p.body, state: p.state === "OPEN" ? "open" : "closed", draft: p.isDraft, html_url: `https://github.com/acme/widgets/pull/${p.number}`, merged_at: p.mergedAt, closed_at: p.closedAt, created_at: p.createdAt, updated_at: p.updatedAt, user: p.author, additions: p.additions, deletions: p.deletions, changed_files: p.changedFiles, commits: 1, head: { ref: p.headRefName, sha: p.headRefOid, repo: { full_name: "acme/widgets", owner: { login: "acme" }, name: "widgets" }, label: `acme:${p.headRefName}`, user: { login: "acme" } }, base: { ref: p.baseRefName, sha: p.baseRefOid, repo: { default_branch: "main", full_name: "acme/widgets" } } });
const R = String.raw`^\/repos\/acme\/widgets`, at = (x) => new RegExp(R + x + "$");
const stackRow = (s, st) => ({ id: 700 + st.number, number: st.number, url: `https://api.github.com/repos/acme/widgets/stacks/${st.number}`, html_url: `https://github.com/acme/widgets/stack/${st.number}`, base: { ref: "main" }, pull_requests: st.prs.map((n) => { const p = find(s, n); return { title: p.title, draft: p.isDraft, number: n, head: { ref: p.headRefName, sha: p.headRefOid }, state: p.state === "OPEN" ? "open" : "closed", merged_at: p.mergedAt }; }) });
const gone404 = { status: 404, body: { message: "Not Found", documentation_url: "https://docs.github.com/rest", status: "404" } };
export default {
  seed(s) {
    // Opened from the lab by a request to https://api.github.com/_lab (see harness/reviews.mjs), which edits this copy of the data.
    const p = find(s, 1), at = "2026-12-01T10:00:00Z"; s.next = 100;
    p.comments.push({ id: "IC_1", body: "Looks good.", author: s.users.robin, at }); p.reviews.push({ id: "RV_1", state: "COMMENTED", body: "One thing.", author: s.users.robin, at });
    p.threads.push({ id: "RT_1", comments: [{ id: "RC_1", body: "Why 2?", author: s.users.robin, at }] });
    p.checks.push({ name: "build", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "https://github.com/acme/widgets/actions/runs/50/job/501" }, { name: "lint", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/acme/widgets/actions/runs/50/job/502" }, { name: "deploy", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://ci.example.invalid/9" });
    s.prs.find((p) => p.number === 2).behind = 2; s.prs.find((p) => p.number === 1).behind = 0;
  },
  graphql,
  rest: [
    ["POST", /^\/_lab$/, (q, s) => { const { pr, repo: r, ...o } = q.json(); if (pr) { let p = find(s, pr); if (!p) s.prs.push(p = { ...structuredClone(find(s, 2)), number: pr, title: `Change ${pr}`, headRefName: `change-${pr}`, headRefOid: String(pr).padStart(40, "a"), author: s.users.labby }); Object.assign(p, o); if (o.stack) for (const n of o.stack.prs) { const l = find(s, n); if (l) l.stack = o.stack; } } if (r) Object.assign(s.repo, r); return { ok: true }; }],
    ["POST", at("/pulls/(\\d+)/requested_reviewers"), (q, s, m) => { const p = find(s, m[1]), b = q.json(); p.reviewers = [...new Set([...p.reviewers, ...b.reviewers, ...b.team_reviewers])]; return { status: 201, body: restPr(s, p) }; }],
    ["DELETE", at("/pulls/(\\d+)/requested_reviewers"), (q, s, m) => { const p = find(s, m[1]), b = q.json(); p.reviewers = p.reviewers.filter((r) => ![...b.reviewers, ...b.team_reviewers].includes(r)); return restPr(s, p); }],
    ["POST", at("/pulls/(\\d+)/reviews"), (q, s, m) => { const p = find(s, m[1]), b = q.json(); if (b.body === "refuse") return { status: 422, body: { message: "Unprocessable Entity", errors: ["Pull request review thread line must be part of the diff"] } }; p.reviews.push({ id: `RV_${++s.next}`, state: { COMMENT: "COMMENTED", APPROVE: "APPROVED", REQUEST_CHANGES: "CHANGES_REQUESTED" }[b.event], body: b.body, author: s.viewer, at: now(s) }); return { id: s.next, node_id: `RV_${s.next}`, state: b.event }; }],
    ["POST", at("/issues/(\\d+)/labels"), (q, s, m) => { const p = find(s, m[1]); for (const n of q.json().labels) if (!p.labels.some((l) => l.name === n)) p.labels.push(s.labels.find((l) => l.name === n) ?? { id: `L_${n}`, name: n, color: "ededed", description: null }); return { status: 200, body: p.labels }; }],
    ["DELETE", at("/issues/(\\d+)/labels/([^/]+)"), (q, s, m) => { const p = find(s, m[1]), n = decodeURIComponent(m[2]); if (!p.labels.some((l) => l.name === n)) return { status: 404, body: { message: "Label does not exist" } }; p.labels = p.labels.filter((l) => l.name !== n); return { status: 200, body: p.labels }; }],
    ["GET", at("/actions/runs"), (q, s) => ({ total_count: (s.repo.runs ?? []).length, workflow_runs: (s.repo.runs ?? []).filter((r) => q.query.get("status") !== "action_required" || r.status === "action_required") })],
    ["POST", at("/actions/runs/(\\d+)/approve"), (q, s, m) => { s.repo.runs = s.repo.runs.filter((r) => r.id !== Number(m[1])); return { status: 201, body: {} }; }],
    ["GET", at("/pulls/(\\d+)/artifacts"), (q, s, m) => { const l = m[1] === "1" ? [1, 2, 3, 4, 5, 6].map((n) => ({ number: n, name: `report ${n}`, type: "generic", commit_oid: q.query.get("commit_oid"), updated_at: "2026-12-01T10:00:00Z", updated_by_actor: { login: "robin" }, body: n === 6 ? "long ".repeat(5000) : `Words of ${n}.` })) : [], n = Number(q.query.get("page")); return { status: 200, headers: n * 5 < l.length ? { link: '<https://api.github.com/next>; rel="next"' } : {}, body: l.slice(n * 5 - 5, n * 5) }; }],
    ["GET", at("/actions/jobs/(\\d+)/logs"), (q, s, m) => (m[1] === "502" || m[1] === "503" ? { status: 302, headers: { location: `https://codeload.github.com/lab-logs/${m[1]}?sig=x%2By` }, body: "" } : gone404)],
    // Where GitHub keeps logs: it takes the signed address and refuses a credential. 503's log is above 16 MB.
    ["GET", /^\/lab-logs\/(\d+)$/, (q, s, m) => {
      if (q.host !== "codeload.github.com" || q.headers.authorization) return { status: 400, body: "Only one auth mechanism allowed" };
      const all = m[1] === "502" ? Array.from({ length: 300 }, (_, i) => `2026-12-01T10:00:00.0000000Z line ${i + 1}`).join("\n") + "\n" : "x".repeat(99).concat("\n").repeat(170_000), end = /^bytes=0-(\d+)$/.exec(q.headers.range ?? "")?.[1];
      return end ? { status: 206, headers: { "content-type": "text/plain", "content-range": `bytes 0-${end}/${all.length}` }, body: all.slice(0, Number(end) + 1) } : { status: 200, headers: { "content-type": "text/plain" }, body: all };
    }],
    ["GET", at("/actions/jobs/(\\d+)"), (q, s, m) => ({ id: Number(m[1]), run_id: 50, run_attempt: 1, name: "lint" })],
    ["GET", at("/actions/runs/(\\d+)/jobs"), () => ({ total_count: 2, jobs: [{ id: 501, conclusion: "success" }, { id: 502, conclusion: "failure" }] })],
    ["POST", at("/actions/(?:jobs|runs)/(\\d+)/(rerun|rerun-failed-jobs)"), () => ({ status: 201, body: {} })],
    ["GET", at("/check-runs/(\\d+)"), (q, s, m) => ({ id: Number(m[1]), conclusion: "failure", output: { title: "Lint", summary: "It broke." } })],
    ["GET", at("/check-runs/(\\d+)/annotations"), () => [{ annotation_level: "failure", message: "Unused variable" }]],
    ["GET", at("/stacks"), (q, s) => { const n = Number(q.query.get("pull_request")), st = find(s, n)?.stack; return { status: 200, body: st ? [stackRow(s, st)] : [] }; }],
    ["GET", at("/stacks/(\\d+)"), (q, s, m) => { const st = s.prs.find((p) => p.stack?.number === Number(m[1]))?.stack; return st ? stackRow(s, st) : gone404; }],
    ["POST", at("/stacks/(\\d+)/add"), (q, s, m) => { const st = s.prs.find((p) => p.stack?.number === Number(m[1])).stack; st.prs.push(...q.json().pull_requests); for (const n of st.prs) find(s, n).stack = st; return stackRow(s, st); }],
    ["POST", at("/stacks"), (q, s) => { const st = { number: 5, prs: q.json().pull_requests }; for (const n of st.prs) find(s, n).stack = st; return stackRow(s, st); }],
    ["PUT", at("/pulls/(\\d+)/merge-async"), (q, s, m) => ({ status: 202, body: { status: "pending", details: { uuid: `job ${m[1]}` } } })],
    ["GET", at("/pulls/(\\d+)/merge-async/(.+)"), (q, s, m) => { if (s.repo.mergeFails) return { status: 200, body: { status: "failed", details: { message: "no" } } }; for (const n of find(s, m[1]).stack.prs) { const p = find(s, n); p.state = "MERGED"; p.mergedAt = p.closedAt = now(s); if (n === Number(m[1])) break; } return { status: 200, body: { status: "merged", details: {} } }; }],
    ["GET", at("/pulls/(\\d+)/files"), (q, s, m) => find(s, m[1]).files.map((f) => ({ filename: f.path, status: f.status ?? "modified", additions: f.additions, deletions: f.deletions, changes: f.additions + f.deletions, patch: f.patch, sha: "f".repeat(40) }))],
    ["GET", at("/pulls/(\\d+)"), (q, s, m) => { const p = find(s, m[1]); if (!p) return gone404; if (/diff/.test(q.headers.accept ?? "")) return { status: 200, headers: { "content-type": "text/plain" }, body: p.files.map((f) => `diff --git a/${f.path} b/${f.path}\n--- a/${f.path}\n+++ b/${f.path}\n${f.patch}\n`).join("") }; return restPr(s, p); }],
    ["GET", at("/pulls"), (q, s) => { const head = (q.query.get("head") ?? "").replace(/^.*:/, ""); return s.prs.filter((p) => p.state === "OPEN" && (!head || p.headRefName === head)).map((p) => restPr(s, p)); }],
    ["POST", at("/pulls"), (q, s) => { const b = q.json(), p = { ...structuredClone(find(s, 2)), number: 40 + s.prs.length, title: b.title, body: b.body ?? "", isDraft: !!b.draft, headRefName: b.head.replace(/^.*:/, ""), baseRefName: b.base, author: s.users.labby, labels: [] }; p.headRefOid = String(p.number).padStart(40, "d"); s.prs.push(p); return { status: 201, body: restPr(s, p) }; }],
    ["POST", /^\/event-subscriptions$/, () => ({ status: 403, body: { message: "Forbidden" } })],
  ],
};
