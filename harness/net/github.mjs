// A made-up GitHub for the labs: api.github.com and github.com. Sign-in token: gho_lab (bin/gh hands it out).
// Each part adds its own answers in harness/net/github/PART.mjs:
//   export default {
//     seed(state) {},                                     adds to the data below, once per server
//     graphql: { OperationName: (variables, state, q) => ({ ...data }) },   may throw { type: "NOT_FOUND", message }, { data, errors } or a whole { status, headers, body }
//     rest: [["GET", /^\/repos\/([^/]+)\/([^/]+)\/labels$/, (q, state, match) => body or { status, headers, body }]],
//   }
// Files load in name order and the first answer wins. An operation nobody knows is logged and answered with an error naming
// it: read its query in LABDIR/net.orig.jsonl, then add it. Extra fields do no harm, so answer with whole objects.
// Both servers get their own copy of the same state, so a write on one does not show on the other.
import { readFileSync, readdirSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const here = join(dirname(fileURLToPath(import.meta.url)), "github"), parts = [];
for (const f of readdirSync(here).sort()) if (f.endsWith(".mjs")) parts.push((await import(join(here, f))).default);
const T = "2026-12-01T10:00:00Z", user = (login, id) => ({ __typename: "User", id: `U_${login}`, databaseId: id, login, name: login[0].toUpperCase() + login.slice(1), avatarUrl: `https://avatars.githubusercontent.com/u/${id}?v=4`, avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`, url: `https://github.com/${login}`, html_url: `https://github.com/${login}`, node_id: `U_${login}`, type: "User" });
export const seed = () => {
  const users = { labby: user("labby", 1), octo: user("octo", 2), robin: user("robin", 3) }, repo = { id: "R_widgets", databaseId: 100, name: "widgets", nameWithOwner: "acme/widgets", owner: user("acme", 9), url: "https://github.com/acme/widgets", isPrivate: false, defaultBranch: "main", viewerPermission: "ADMIN" };
  const pr = (number, o) => ({ number, title: `Change ${number}`, body: `Body of ${number}.`, state: "OPEN", isDraft: false, author: users.octo, baseRefName: "main", headRefName: `change-${number}`, headRefOid: String(number).padStart(40, "a"), baseRefOid: "b".repeat(40), createdAt: T, updatedAt: T, mergedAt: null, closedAt: null, additions: 3, deletions: 1, changedFiles: 1, labels: [], reviewers: [], comments: [], reviews: [], threads: [], checks: [], files: [{ path: "src/a.ts", additions: 3, deletions: 1, patch: "@@ -1 +1,3 @@\n-export const a = 1;\n+export const a = 2;\n+export const b = 3;\n+export const c = 4;" }], ...o });
  const issue = (number, o) => ({ number, title: `Problem ${number}`, body: `Details of ${number}.`, state: "OPEN", author: users.robin, createdAt: T, updatedAt: T, closedAt: null, labels: [], assignees: [], comments: [], ...o });
  const labels = [{ id: "L_bug", name: "bug", color: "d73a4a", description: "Something is broken" }, { id: "L_docs", name: "docs", color: "0075ca", description: null }];
  return { viewer: users.labby, users, repo, labels, prs: [pr(1, { title: "Add a button", labels: [labels[0]] }), pr(2, { title: "Draft of a page", isDraft: true, author: users.labby }), pr(3, { title: "Old fix", state: "MERGED", mergedAt: T, closedAt: T })], issues: [issue(10, { labels: [labels[0]] }), issue(11, { state: "CLOSED", closedAt: T }), issue(12, { assignees: [users.labby] })] };
};
const limits = { "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4990", "x-ratelimit-used": "10", "x-ratelimit-reset": "4102444800", "x-oauth-scopes": "repo, read:org, workflow", date: "Tue, 01 Dec 2026 10:00:00 GMT" };
export default {
  hosts: ["api.github.com", "github.corp.invalid", "github.com", "raw.githubusercontent.com", "codeload.github.com"],
  async handle(q, all) {
    if (!all.github) { all.github = seed(); for (const p of parts) p.seed?.(all.github); }
    const state = all.github, answer = (status, body, headers = {}) => ({ status, body, headers: { ...limits, "x-ratelimit-resource": q.path === "/graphql" ? "graphql" : "core", ...headers } });
    if (state.down && !q.path.startsWith("/lab/")) return { drop: true };
    // POST anything to github.com/lab/set changes the data itself: {clock: MS} the time of the next writes, {limited: N} refuses that many requests.
    if (q.path === "/lab/set") { Object.assign(state, q.json()); return answer(200, {}); }
    if (state.limited > 0 && q.host === "api.github.com") { state.limited--; return answer(403, { message: "You have exceeded a secondary rate limit." }, { "retry-after": "2" }); }
    // POST {slow: MS} to github.com/lab/event makes every answer wait.
    if (state.slow && !q.path.startsWith("/lab/")) await new Promise((r) => setTimeout(r, state.slow));
    // An enterprise server: the same data below its own addresses.
    if (q.host === "github.corp.invalid") q = { ...q, host: "api.github.com", path: q.path.replace(/^\/api\/(v3(?=\/)|(?=graphql))/, "").replace(/^(?!\/)/, "/") };
    if (q.host === "api.github.com" && !q.path.startsWith("/repos/BerriAI/") && !/^(bearer|token) gho_/i.test(q.headers.authorization ?? "")) return answer(401, { message: "Bad credentials" });
    if (q.path === "/graphql") {
      const { query, variables = {} } = q.json(), op = query.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? "(unnamed)";
      for (const p of parts) if (p.graphql?.[op]) try { return answer(200, { data: { rateLimit: { cost: 1 }, ...(await p.graphql[op](variables, state, q)) } }); } catch (e) { if (e.status) return answer(e.status, e.body, e.headers); if (e.errors) return answer(200, e); return answer(200, { data: null, errors: [{ type: e.type ?? "FAKE", path: e.path, message: e.message ?? String(e) }] }); }
      return answer(200, { data: null, errors: [{ message: `The fake GitHub does not know ${op}.` }] });
    }
    for (const p of parts) for (const [method, path, fn] of p.rest ?? []) { const m = method === q.method && path.exec(q.path); if (m) { const r = await fn(q, state, m); if (typeof r?.open === "function") return r; return r?.status ? answer(r.status, r.body, r.headers) : answer(200, r); } }
    return answer(404, { message: "Not Found" });
  },
};

/** For harness/hosts.mjs. */
export const lab = {
  kind: "github", host: "github.com", hosts: ["api.github.com"], repository: "acme/widgets", remote: "git@github.com:acme/widgets.git",
  numbers: { open: 1, draft: 2, merged: 3, other: 4, missing: 99 }, heads: { "change-1": "refs/pull/1/head", "change-2": "refs/pull/2/head", "change-4": "refs/pull/4/head" },
  page: (n) => `https://github.com/acme/widgets/pull/${n}`, thread: "RT_1", commentOf: "IC_1", reviewer: "U_robin", issues: { open: "10", closed: "11", missing: "999" }, closedState: "completed", limit: { limited: 1 }, start: () => ({ clock: Date.now() }),
  // A person looks again after the branch's pull request changed on GitHub.
  async more({ call, git, wanted, D, L, w }) {
    if (!wanted("vcs.refreshStatus")) return; git("-C", D, "fetch", "-q", "origin", "change-2"); git("-C", D, "switch", "-qC", "change-2", "--track", "origin/change-2");
    await call("vcs.refreshStatus", { cwd: D }, "before a change elsewhere");
    await fetch(`http://127.0.0.1:${readFileSync(`${L}/net.${w}.port`, "utf8").trim()}/lab/change`, { method: "POST", headers: { "x-lab-host": "github.com" }, body: JSON.stringify({ number: 2, title: "Renamed elsewhere" }) });
    await call("vcs.refreshStatus", { cwd: D }, "after it");
  },
};
