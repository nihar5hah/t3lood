// Compares the pull request writes of both servers: answers, and what each asked the made-up GitHub.
//   node harness/reviews.mjs LAB [SCENARIO ...]        rpc and tool scenarios below; all when none is named
//   node harness/reviews.mjs LAB set '{"pr":1,"behind":2}'     edits both made-up GitHubs (harness/net/github/reviews.mjs)
//   V=1 prints everything, not only differences.
import { connect, labs } from "./t3.mjs"; import { agent } from "./tool.mjs"; import { readFileSync } from "node:fs"; import { DatabaseSync } from "node:sqlite"; import { randomUUID } from "node:crypto"; import { execFileSync } from "node:child_process"; import { mkdtempSync, writeFileSync } from "node:fs";
const [lab, ...names] = process.argv.slice(2), sides = process.env.SIDE ? [process.env.SIDE] : ["orig", "blood"], L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const edit = async (o, only) => { for (const w of only ? [only] : sides) { const r = await fetch(`http://127.0.0.1:${readFileSync(`${L}/net.${w}.port`, "utf8").trim()}/_lab`, { method: "POST", headers: { "x-lab-host": "api.github.com", authorization: "Bearer gho_lab" }, body: JSON.stringify(o) }); if (!r.ok) throw new Error(await r.text()); } };
const log = (w) => readFileSync(`${L}/net.${w}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.path !== "/_lab" && l.host === "api.github.com" && !(l.method === "GET" && /actions.runs.*head_sha/.test(l.path) && !process.env.RUNS));
const tidy = (x) => (Array.isArray(x) ? x.map(tidy) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, tidy(x[k])])) : x);
const said = (l) => { if (l.path !== "/graphql") return `${l.method} ${l.path} ${l.body}`; const { query, variables } = JSON.parse(l.body); return `${query.match(/(?:query|mutation)\s+(\w+)/)?.[1]} ${JSON.stringify(tidy(variables ?? {}))}`; };
export async function side(w) {
  const s = await connect(lab, w), db = new DatabaseSync(`${L}/${w}/userdata/statev2.sqlite`, { readOnly: true }), rows = (q, ...a) => db.prepare(q).all(...a);
  let project = rows("select project_id p from projection_projects where workspace_root = ? and deleted_at is null", `${L}/proj`)[0]?.p;
  if (!project) { project = randomUUID(); await s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: project, title: "proj", workspaceRoot: `${L}/proj` }); await sleep(500); }
  const events = []; s.stream("pullRequests.subscribeRefreshes", { scoped: true }, (v) => events.push(v));
  return { w, s, project, rows, events, rpc: (tag, p) => Promise.race([s.call(`pullRequests.${tag}`, { projectId: project, repository: "acme/widgets", host: "github.com", number: 1, ...p }), sleep(20000).then(() => "no answer in time")]), tool: async (n, a) => (await agent(lab, w)).tool(n, a) };
}
// What differs between two runs of the same server.
const plain = (x, on) => JSON.stringify(tidy(x), (k, v) => (["observedAt", "streamId", "revision", "stack"].includes(k) && typeof v !== "object" ? `<${k}>` : v), 1)?.replaceAll(on.project, "<project>").replace(/feature-(orig|blood)-/g, "feature-").replaceAll(on.thread ?? "<none>", "<thread>").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>").replace(/2026-12-01T\d\d:\d\d:00Z/g, "<then>").replace(/2\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<now>").replaceAll(`${L}/${on.w}`, "<data>").replace(/\n\s+at [^\n]*/g, "").replace(/the (active gh account|gh account labby) for/g, "<account>");
export const show = (a, b) => { if (a === b) return process.env.V ? a : "same"; const x = String(a).split("\n"), y = String(b).split("\n"); let i = 0; while (x[i] === y[i]) i++; let j = 0; while (j < Math.min(x.length, y.length) - i && x.at(-1 - j) === y.at(-1 - j)) j++; const cut = (l) => l.slice(Math.max(0, i - 2), l.length - Math.max(0, j - 1)).slice(0, 60).join("\n"); return `DIFFERS at line ${i + 1}\n<<< orig\n${cut(x)}\n>>> blood\n${cut(y)}`; };
let bad = 0;
export async function step(on, name, run, { sort = false, quiet = 300 } = {}) {
  const got = {};
  for (const o of on) { const from = log(o.w).length; o.events.length = 0; const answer = await run(o); await sleep(quiet); const asked = log(o.w).slice(from).map(said); got[o.w] = { answer: plain(answer, o), asked: plain(sort ? asked.sort() : asked, o), events: plain(o.events, o) }; }
  if (sides.length < 2) { const g = Object.values(got)[0], one = (x) => (x ? JSON.stringify(JSON.parse(x)) : x); return console.log(`# ${name}\n  ${one(g.answer)}\n${JSON.parse(g.asked).map((l) => "  > " + l).join("\n")}\n  events ${JSON.parse(g.events).map((e) => e.reason + (e.scope ? " #" + e.scope.reference?.number : " all")).join(", ")}`); }
  const parts = ["answer", "asked", "events"].filter((k) => process.env.V || got.orig[k] !== got.blood[k]); if (parts.some((k) => got.orig[k] !== got.blood[k])) bad++;
  console.log(parts.length ? `# ${name}\n${parts.map((k) => `${k}: ${show(got.orig[k], got.blood[k])}`).join("\n")}` : `ok ${name}`);
}
const rpc = (tag, p) => (o) => o.rpc(tag, typeof p === "function" ? p(o) : p);
const scenarios = {
  async writes(on) {
    await step(on, "comment", rpc("comment", { body: " Hello there " }));
    await step(on, "comment empty", rpc("comment", { body: "  " }));
    await step(on, "comment nowhere", rpc("comment", { body: "x", number: 77 }));
    await step(on, "comment other repo", rpc("comment", { body: "x", repository: "acme/other" }));
    await step(on, "comment no host other repo", rpc("comment", { body: "x", repository: "acme/other", host: undefined }));
    await step(on, "comment other host", rpc("comment", { body: "x", host: "git.example.invalid" }));
    await step(on, "updateComment", rpc("updateComment", { commentId: "IC_1", kind: "issue-comment", body: "New words" }));
    await step(on, "updateComment review", rpc("updateComment", { commentId: "RC_1", kind: "review-comment", body: "New words" }));
    await step(on, "updateComment wrong pr", rpc("updateComment", { number: 2, commentId: "IC_1", kind: "issue-comment", body: "New words" }));
    await step(on, "updateComment empty", rpc("updateComment", { commentId: "IC_1", kind: "issue-comment", body: "\n" }));
    await step(on, "reply", rpc("replyToThread", { threadId: "RT_1", body: "Because." }));
    await step(on, "reply empty", rpc("replyToThread", { threadId: "RT_1", body: "" }));
    await step(on, "reply blank", rpc("replyToThread", { threadId: "RT_1", body: " " }));
    await step(on, "reply unknown", rpc("replyToThread", { threadId: "RT_9", body: "Because." }));
    await step(on, "resolve", rpc("setThreadResolution", { threadId: "RT_1", resolved: true }));
    await step(on, "unresolve", rpc("setThreadResolution", { threadId: "RT_1", resolved: false }));
    await step(on, "react", rpc("setReaction", { content: "heart", reacted: true }));
    await step(on, "react comment", rpc("setReaction", { subjectId: "IC_1", content: "thumbs-up", reacted: true }));
    await step(on, "unreact comment", rpc("setReaction", { subjectId: "IC_1", content: "thumbs-up", reacted: false }));
    await step(on, "react stranger", rpc("setReaction", { subjectId: "IC_9", content: "eyes", reacted: false }));
    await step(on, "reviewers", rpc("requestReviewers", { reviewers: [{ id: "robin", kind: "user" }, { id: "core", kind: "team" }], requested: true }));
    await step(on, "reviewers off", rpc("requestReviewers", { reviewers: [{ id: "core", kind: "team" }], requested: false }));
    await step(on, "labels", rpc("setLabels", { labels: ["docs"], applied: true }));
    await step(on, "labels off", rpc("setLabels", { labels: ["docs", "bug"], applied: false }));
    await step(on, "labels off missing", rpc("setLabels", { labels: ["a/b c"], applied: false }));
    await step(on, "title", rpc("update", { title: " Add two buttons " }));
    await step(on, "body and edits", rpc("update", { body: " x ", maintainerCanModify: false }));
    await step(on, "update nothing", rpc("update", {}));
    await step(on, "viewed", rpc("setFilesViewed", { files: [{ path: "src/a.ts", viewed: true }, { path: "b.ts", viewed: false }] }));
    await step(on, "viewed with revision", rpc("setFilesViewed", { files: [{ path: "src/a.ts", viewed: true, revision: "abc" }] }));
  },
  async review(on) {
    const added = { path: "src/a.ts", position: { kind: "added", newLine: 2 }, body: "First" };
    await step(on, "comment", rpc("submitReview", { verdict: "comment", body: "Hm", comments: [added, { ...added, body: "Second" }, { path: "src/a.ts", position: { kind: "context", oldLine: 1, newLine: 1, side: "left" }, startPosition: { kind: "deleted", oldLine: 1 }, body: "One line" }, { path: "src/a.ts", startPosition: { kind: "deleted", oldLine: 1 }, position: { kind: "added", newLine: 3 }, body: "Range" }] }));
    await step(on, "approve", rpc("submitReview", { verdict: "approve", body: "", comments: [] }));
    await step(on, "nothing said", rpc("submitReview", { verdict: "request-changes", body: " ", comments: [] }));
    await step(on, "own", rpc("submitReview", { number: 2, verdict: "approve", body: "", comments: [] }));
    await step(on, "head", rpc("submitReview", { verdict: "approve", body: "", comments: [], expectedHeadSha: "1".padStart(40, "a").slice(0, 9) }), { sort: true });
    await step(on, "old head", rpc("submitReview", { verdict: "approve", body: "", comments: [], expectedHeadSha: "0123456789" }), { sort: true });
    await step(on, "refused", rpc("submitReview", { verdict: "comment", body: "refuse", comments: [] }));
  },
  async actions(on) {
    const act = (name, p, o) => step(on, name, rpc("runAction", p), o);
    await act("ready", { number: 2, action: "ready", replyWithSummary: true });
    await act("draft", { number: 2, action: "draft" });
    await act("update", { number: 2, action: "update-branch" }, { sort: true });
    await edit({ pr: 2, behind: 2 }); await act("rebase", { number: 2, action: "update-branch", updateMethod: "rebase", replyWithSummary: true }, { sort: true });
    await act("up to date", { number: 2, action: "update-branch" }, { sort: true });
    await act("close", { number: 2, action: "close", replyWithSummary: true });
    await act("delete open", { number: 1, action: "delete-branch" });
    await act("delete", { number: 2, action: "delete-branch" });
    await act("reopen", { number: 2, action: "reopen" });
    await edit({ pr: 6, headRefName: "main", state: "CLOSED" }); await act("delete base", { number: 6, action: "delete-branch" });
    await edit({ pr: 21, mergeState: "BLOCKED" }); await act("auto merge", { number: 21, action: "enable-auto-merge", mergeMethod: "squash", replyWithSummary: true });
    await act("auto merge off", { number: 21, action: "disable-auto-merge", replyWithSummary: true });
    await act("merge", { number: 21, action: "merge", mergeMethod: "merge", replyWithSummary: true });
    await edit({ pr: 22 }); await act("merge by default", { number: 22, action: "merge" });
    await edit({ pr: 23 }); await act("merge fast-forward", { number: 23, action: "merge", mergeMethod: "fast-forward" });
    await act("merge at head", { number: 23, action: "merge", mergeMethod: "rebase", expectedHeadSha: "23".padStart(40, "a") }, { sort: true });
    await edit({ pr: 24, refuse: "Pull request is not mergeable" }); await act("merge refused", { number: 24, action: "merge", mergeMethod: "squash" });
    await edit({ repo: { rules: [{ type: "PULL_REQUEST", parameters: { __typename: "PullRequestParameters", allowedMergeMethods: ["SQUASH"] } }] } });
    await edit({ pr: 25 }); await act("method not allowed", { number: 25, action: "merge", mergeMethod: "rebase" }); await act("only method", { number: 25, action: "merge" });
    await edit({ repo: { rules: [], queue: true } }); await edit({ pr: 26 });
    await act("queue", { number: 26, action: "merge", replyWithSummary: true }); await act("leave queue", { number: 26, action: "disable-auto-merge", replyWithSummary: true });
    await edit({ pr: 26, mergeState: "BLOCKED" }); await act("queue later", { number: 26, action: "merge" });
    await edit({ repo: { queue: false } });
    await act("revert", { number: 3, action: "revert" });
    await edit({ repo: { runs: [{ id: 900, name: "CI", status: "action_required", conclusion: null, html_url: "https://github.com/acme/widgets/actions/runs/900", head_branch: "change-1", pull_requests: [{ number: 1 }] }] } });
    await act("approve workflows", { number: 1, action: "approve-workflows" }, { sort: true });
    await edit({ repo: { runs: [] } });
    await edit({ repo: { viewerPermission: "READ" } });
    for (const action of ["merge", "enable-auto-merge", "disable-auto-merge", "revert", "delete-branch", "approve-workflows", "update-branch", "close"]) await act(`no access ${action}`, { number: 1, action }, { sort: true });
    await step(on, "no access labels", rpc("setLabels", { labels: ["docs"], applied: true })); await step(on, "no access reviewers", rpc("requestReviewers", { reviewers: [{ id: "robin", kind: "user" }], requested: true })); await step(on, "no access resolve", rpc("setThreadResolution", { threadId: "RT_1", resolved: true }));
    await edit({ repo: { viewerPermission: "ADMIN" } });
  },
  async stacks(on) {
    const act = (name, p, o) => step(on, name, rpc("runAction", p), o), head = (n) => ({ number: n, headSha: String(n).padStart(40, "a") });
    for (const n of [31, 32, 33]) await edit({ pr: n, isDraft: false });
    await edit({ pr: 33, stack: { number: 5, prs: [31, 32, 33] } });
    await act("no heads", { number: 32, action: "merge", stackNumber: 5 });
    await act("wrong heads", { number: 32, action: "merge", stackNumber: 5, expectedStackHeads: [head(31)] });
    await act("other stack", { number: 32, action: "merge", stackNumber: 6, expectedStackHeads: [head(31), head(32)] });
    await act("auto", { number: 32, action: "enable-auto-merge", stackNumber: 5, expectedStackHeads: [head(31), head(32)], mergeMethod: "squash", replyWithSummary: true });
    await act("auto off", { number: 32, action: "disable-auto-merge", stackNumber: 5 });
    await act("merge", { number: 32, action: "merge", stackNumber: 5, expectedStackHeads: [head(31), head(32)], mergeMethod: "squash" });
    await act("rebase not the top", { number: 32, action: "update-branch", updateMethod: "rebase", stackNumber: 5, expectedStackHeads: [head(33)] }, { sort: true });
    await act("rebase by merge", { number: 33, action: "update-branch", updateMethod: "merge", stackNumber: 5, expectedStackHeads: [head(33)] });
    await act("close", { number: 33, action: "close", stackNumber: 5, expectedStackHeads: [head(33)] });
  },
  // A stack rebase fetches and pushes over https: the lab's own git settings send that address to its folder of remotes, checked before anything runs.
  async rebase(on) {
    const env = { HOME: `${L}/home`, PATH: "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1" }, git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim(), bare = `${L}/remotes/acme/widgets.git`;
    git("/", "config", "--global", `url.${bare}.insteadOf`, "https://github.com/acme/widgets.git");
    if (git("/", "ls-remote", "--get-url", "https://github.com/acme/widgets.git") !== bare) throw new Error("the made-up remote is not in place");
    const one = async (name, o2) => step(on, name, async (o) => {
      const d = mkdtempSync(`${L}/rebase-`), put = (f, t, m) => { writeFileSync(`${d}/${f}`, t); git(d, "add", "-A"); git(d, "commit", "-qm", m); return git(d, "rev-parse", "HEAD"); };
      git("/", "clone", "-q", bare, d); git(d, "checkout", "-q", "main");
      const heads = {}; let from = "main";
      for (const n of [41, 42, 43]) { git(d, "checkout", "-q", "-B", `change-${n}`, from); heads[n] = put(`f${n}.txt`, `layer ${n}\n`, `Layer ${n}`); from = `change-${n}`; git(d, "push", "-qf", "origin", from); }
      git(d, "checkout", "-q", "main"); put(o2.clash ? "f42.txt" : "main.txt", `main ${o.w} ${Date.now()}\n`, "Main moves"); git(d, "push", "-q", "origin", "main");
      for (const n of [41, 42, 43]) await edit({ pr: n, isDraft: false, headRefOid: heads[n], state: n === 41 && o2.merged ? "MERGED" : "OPEN", mergedAt: n === 41 && o2.merged ? "2026-12-01T10:00:00Z" : null, stack: { number: 7, prs: [41, 42, 43] } }, o.w);
      if (o2.repo) await edit({ repo: o2.repo }, o.w);
      const r = await o.rpc("runAction", { number: 43, action: "update-branch", updateMethod: "rebase", stackNumber: 7, expectedStackHeads: [41, 42, 43].filter((n) => n > 41 || !o2.merged).map((n) => ({ number: n, headSha: heads[n] })) });
      await edit({ repo: { viewerPermission: "ADMIN" } }, o.w);
      const log = Object.fromEntries([41, 42, 43].map((n) => [n, git(bare, "log", "--format=%s by %cn <%ce>, written by %an", `main~1..change-${n}`).split("\n").map((l) => l.trim())]));
      git(d, "push", "-qf", "origin", `${git(d, "rev-parse", "main~1")}:main`);
      return { r, log };
    }, { sort: true });
    await one("rebase", {}); await one("rebase over a merged layer", { merged: true }); await one("rebase with a conflict", { clash: true }); await one("rebase without access", { repo: { viewerPermission: "READ" } });
  },
};
if (names[0] === "set") { await edit(JSON.parse(names[1])); process.exit(0); }
if (process.argv[1].endsWith("reviews.mjs")) {
  const on = []; for (const w of sides) on.push(await side(w)); await sleep(500);
  const more = (await import("./reviews-tools.mjs").catch(() => ({}))).default ?? {};
  for (const n of names.length ? names : Object.keys({ ...scenarios, ...more })) { console.log(`== ${n}`); await ({ ...scenarios, ...more })[n](on, { step, edit, rpc, sleep, labs: L, plain, show }); }
  console.log(bad ? `${bad} steps differ` : "all the same"); process.exit(0);
}
