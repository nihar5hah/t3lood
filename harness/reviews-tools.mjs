// The agents' pull request tools, called on both servers from a thread whose turn is still going. Run through harness/reviews.mjs.
import { randomUUID } from "node:crypto"; import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync, appendFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { agent } from "./tool.mjs";
let rounds = 0;
/** A thread whose agent waits in the middle of a turn, on every side; `o.agent` is its tools. */
async function held(on, { labs, sleep }, more = {}) {
  for (const o of on) {
    const port = readFileSync(`${labs}/${o.w}.port`, "utf8").trim(), file = `${labs}/agent.${port}.json`, before = existsSync(file) ? statSync(file).mtimeMs : 0; o.thread = randomUUID();
    const r = await o.s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: o.project, threadId: o.thread, title: "Agent", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text: "hold", attachments: [] }, ...more });
    if (r._tag !== "Success") throw new Error(JSON.stringify(r));
    for (let i = 0; i < 100 && !(existsSync(file) && statSync(file).mtimeMs > before); i++) await sleep(100);
    o.agent = await agent(labs.split("/").at(-1), o.w); await sleep(300);
  }
}
// A failure is its class and message on both; each server's own wrapping is the mcp part's.
const outcome = (r) => { if (!r.isError) return r.structuredContent ?? r; const text = r.content?.[0]?.text ?? ""; try { const j = JSON.parse(text); return { failed: j._tag, message: j.message }; } catch { return { failed: r._meta?.["website.effect/toolError"]?.tag, message: text }; } };
const call = (name, args) => async (o) => outcome(await o.agent.tool(name, typeof args === "function" ? args(o) : args));
const git = (labs, cwd, ...a) => execFileSync("git", a, { cwd, env: { HOME: `${labs}/home`, PATH: `${labs}/bin:/usr/bin:/bin` }, encoding: "utf8" }).trim();
const U = "https://github.com/acme/widgets/pull";
export default {
  async links(on, t) {
    await held(on, t); const go = (name, args, what = JSON.stringify(args)) => t.step(on, `${name} ${what}`, call(name, args));
    await go("list_thread_pull_requests", {});
    for (const a of [{ number: 1 }, { number: 1 }, { url: `${U}/2/files` }, { url: "https://example.invalid/x" }, { number: 5, repository: "acme/other" }, { number: 6, repository: "widgets" }, { number: 7, host: "gitlab.com", repository: "a/b" }, {}, { repository: "acme/widgets" }, { url: `${U}/3`, number: 4 }]) await go("link_pull_request", a);
    await t.sleep(1500);
    await go("list_thread_pull_requests", {}); await go("list_thread_pull_requests", { states: ["merged"] }); await go("list_thread_pull_requests", { states: [] }); await go("list_thread_pull_requests", { cursor: "zzz" });
    await go("link_pull_requests", { urls: [`${U}/1`, `${U}/3`, `${U}/3#x`, "nope", "https://gitlab.com/a/b/-/merge_requests/9", "https://codeberg.org/a/b/pulls/4", "https://dev.azure.com/o/p/_git/r/pullrequest/8", "https://bitbucket.org/a/b/pull-requests/3"] });
    await t.sleep(1500);
    await go("unlink_pull_request", { number: 2 }); await go("unlink_pull_request", { number: 2 }); await go("unlink_pull_requests", { states: ["merged", "closed"] }); await go("list_thread_pull_requests", {});
    await go("link_pull_request", { number: 1, threadId: "nowhere" });
  },
  // Sweeps come every two minutes on both servers, so this takes about eight.
  async watch(on, t) {
    const user = (login) => ({ login, name: null, avatarUrl: "https://avatars.githubusercontent.com/u/3?v=4", __typename: "User" }), head = (n, c) => String(n).padStart(40, c), busy = { name: "ci", status: "IN_PROGRESS", conclusion: null, detailsUrl: "https://github.com/acme/widgets/actions/runs/60/job/601" }, ended = (conclusion) => ({ ...busy, status: "COMPLETED", conclusion });
    const told = (o) => ({ messages: o.rows("select json_object('text', json_extract(payload_json,'$.text'), 'notification', json_extract(payload_json,'$.notification')) j from orchestration_v2_projection_messages where thread_id = ? order by rowid", o.thread).slice(1).map((r) => JSON.parse(r.j)).filter((m) => !(o.heard ??= new Set()).has(m.text) && o.heard.add(m.text)), runs: o.rows("select json_extract(payload_json,'$.status') s from orchestration_v2_projection_runs where thread_id = ? order by ordinal", o.thread).map((r) => r.s), links: JSON.parse(o.rows("select payload_json j from orchestration_v2_projection_threads where thread_id = ?", o.thread)[0].j).pullRequests.map(({ number, watch, endedWatch, snapshot }) => ({ number, watch, endedWatch, snapshot })) });
    const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x), timeless = (f) => async (o) => sorted(JSON.parse(JSON.stringify(await f(o)).replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "<time>")));
    for (const n of [51, 52, 53]) await t.edit({ pr: n, isDraft: false, headRefOid: head(n, "a"), checks: [busy], comments: [], reviews: [], threads: [] });
    await held(on, t); const go = (name, args) => t.step(on, `${name} ${JSON.stringify(args)}`, timeless(call(name, args))), look = (name, ms) => t.sleep(ms).then(() => t.step(on, name, timeless(told), { sort: true }));
    await go("watch_pull_request", { number: 51 }); await go("watch_pull_request", { number: 51 }); await go("watch_pull_request", { number: 52, until: "merged" }); await go("watch_pull_request", { number: 53 }); await go("watch_pull_request", { number: 3 }); await go("watch_pull_request", { number: 77 }); await go("unwatch_pull_request", { number: 9 });
    await look("baselines", 4000);
    const at = new Date().toISOString();
    await t.edit({ pr: 51, checks: [ended("FAILURE")], comments: [{ id: "IC_51", body: "Please <b>rename</b> this.", author: user("robin"), at }, { id: "IC_52", body: "mine", author: user("labby"), at }] }); await t.edit({ pr: 52, checks: [ended("SUCCESS")] }); await t.edit({ pr: 53, state: "MERGED", mergedAt: at, closedAt: at });
    await look("three at once", 128000); await look("told once", 121000);
    await t.edit({ pr: 51, mergeable: "CONFLICTING", headRefOid: head(51, "b"), checks: [busy], threads: [{ id: "RT_51", comments: [{ id: "RC_51", body: "Why?", author: user("robin"), at: new Date().toISOString() }] }] }); await t.edit({ pr: 52, state: "CLOSED", closedAt: at });
    await look("a push, a conflict and a close", 121000);
    await go("list_thread_pull_requests", {}); await go("unwatch_pull_request", { number: 51 }); await go("unwatch_pull_request", { number: 51 }); await go("watch_pull_request", { number: 51 }); await look("after watching again", 4000);
    for (const o of on) await o.s.call("orchestration.dispatchCommand", { type: "run.interrupt", commandId: randomUUID(), threadId: o.thread, runId: o.rows("select run_id r from orchestration_v2_projection_runs where thread_id = ? order by ordinal limit 1", o.thread)[0].r });
    await look("what waited, once the turn stopped", 12000);
  },
  // What agents do in a shell, and a merge through the tool: links, fresh states and a watch that ends without a word.
  async shell(on, t) {
    const head = (n) => String(n).padStart(40, "a"), checks = [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "https://github.com/acme/widgets/actions/runs/60/job/601" }];
    for (const n of [21, 22, 23, 24]) await t.edit({ pr: n, state: "OPEN", isDraft: false, headRefOid: head(n), checks, comments: [], reviews: [], threads: [], mergedAt: null, closedAt: null });
    await held(on, t); const go = (name, args) => t.step(on, `${name} ${JSON.stringify(args)}`, call(name, args));
    const list = (name) => t.step(on, name, async (o) => { const r = await call("list_thread_pull_requests", {})(o); return r.pullRequests?.map((p) => [p.number, p.source, p.state, p.watching]).sort() ?? r; });
    const say = async (...did) => { for (const o of on) await o.s.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: randomUUID(), threadId: o.side, messageId: randomUUID(), text: `pretend ${JSON.stringify(did)}`, attachments: [], createdAt: new Date().toISOString(), createdBy: "user", creationSource: "web", dispatchMode: { type: "start_immediately" } }); await t.sleep(6000); };
    const stored = (name) => t.step(on, name, (o) => JSON.parse(o.rows("select payload_json j from orchestration_v2_projection_threads where thread_id = ?", o.side)[0].j).pullRequests.map((l) => [l.number, l.source, l.snapshot?.state ?? null, l.watch ? Object.keys(l.watch).sort() : null]).sort());
    for (const o of on) { o.side = randomUUID(); const r = await o.s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: o.project, threadId: o.side, title: "Shell", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text: `pretend ${JSON.stringify([["gh pr create --title x --body y", `Creating pull request\n${U}/21\n`], ["gh pr list", `${U}/24`], ["echo gh pr create", `${U}/24`]])}`, attachments: [] } }); if (r._tag !== "Success") throw new Error(JSON.stringify(r)); }
    await t.sleep(7000); await stored("a created one is linked");
    await t.edit({ pr: 21, state: "MERGED", mergedAt: new Date().toISOString(), closedAt: new Date().toISOString() }); await say(["cd /tmp && gh pr merge 21 --squash", "Merged"]); await stored("a merge is seen");
    await go("watch_pull_request", { number: 22 }); await go("watch_pull_request", { number: 23 }); await t.sleep(5000); await list("watched");
    await go("pull_request_merge", { number: 22, expectedHeadSha: head(22), method: "squash" }); await go("pull_request_update", { number: 23, state: "closed" }); await t.sleep(6000); await list("after its own merge and close");
    await t.step(on, "what it was told", (o) => o.rows("select json_extract(payload_json,'$.text') j from orchestration_v2_projection_messages where thread_id = ? order by rowid", o.thread).map((r) => r.j));
  },
  async reads(on, t) {
    await held(on, t); const go = (name, args) => t.step(on, `${name} ${JSON.stringify(args)}`, call(name, args));
    for (const a of [{}, { number: 1 }, { number: 77 }, { number: 2, include: ["body", "checks"] }, { number: 1, include: ["body", "checks", "threads", "comments", "diff", "artifacts"] }, { number: 1, include: ["threads"], includeResolved: true }, { number: 1, artifact: 6 }, { number: 1, artifact: "report 2" }, { number: 1, cursor: "zzz" }, { number: 1, cursor: Buffer.from('{"x":1}').toString("base64url") }, { number: 9, repository: "acme/other" }]) await go("pull_request_read", a);
    await t.step(on, "artifacts, next page", async (o) => { const a = outcome(await o.agent.tool("pull_request_read", { number: 1, include: ["artifacts"] })); return outcome(await o.agent.tool("pull_request_read", { number: 1, cursor: a.artifacts.nextCursor })); });
    for (const a of [{}, { state: "merged" }, { query: "button" }, { involvement: "authored", limit: 1 }]) await go("pull_request_list", a);
    for (const a of [{ number: 1 }, { number: 1, check: "lint", tailLines: 3 }, { number: 1, check: "deploy" }, { number: 1, check: "build" }, { number: 1, check: "none" }, { number: 2 }]) await go("ci_logs", a);
    for (const a of [{ number: 1, check: "lint" }, { number: 1, check: "deploy" }, { number: 1 }, { number: 2 }, { number: 1, check: "none" }]) await go("ci_rerun", a);
  },
  async changes(on, t) {
    await held(on, t); const go = (name, args) => t.step(on, `${name} ${JSON.stringify(args)}`, call(name, args));
    for (const a of [{ number: 1 }, { number: 1, title: "New title", body: "New body" }, { number: 1, addLabels: ["docs"], removeLabels: ["bug"] }, { number: 1, requestReviewers: ["robin"] }, { number: 1, requestReviewers: ["nobody"] }, { number: 2, ready: true }, { number: 2, ready: false }, { number: 1, state: "closed" }, { number: 1, state: "open" }]) await go("pull_request_update", a);
    for (const a of [{ number: 1 }, { number: 1, body: "Hi" }, { number: 1, resolved: true }, { number: 1, reviewThreadId: "RT_1", body: "Done", resolved: true }, { number: 1, reviewThreadId: "RT_1", resolved: false }, { number: 1, reviewThreadId: "RT_9", body: "x" }]) await go("pull_request_respond", a);
    const head = "1".padStart(40, "a");
    for (const a of [{ number: 1, verdict: "approve", body: "ok" }, { number: 1, verdict: "approve", expectedHeadSha: head, body: "ok" }, { number: 1, verdict: "comment", body: "see", comments: [{ path: "src/a.ts", line: 2, body: "here" }, { path: "src/a.ts", line: 1, side: "old", body: "gone" }, { path: "src/a.ts", startLine: 1, line: 3, body: "all" }] }, { number: 1, verdict: "comment", comments: [{ path: "src/a.ts", line: 90, body: "x" }] }, { number: 1, verdict: "comment", comments: [{ path: "src/a.ts", startLine: 70, line: 3, body: "x" }] }, { number: 1, verdict: "request-changes", expectedHeadSha: "b".repeat(40), body: "no" }]) await go("pull_request_review", a);
    for (const a of [{ number: 1, expectedHeadSha: "b".repeat(40) }, { number: 1, expectedHeadSha: head, stack: true }, { number: 1, expectedHeadSha: head, auto: true, method: "squash" }, { number: 1, expectedHeadSha: head, method: "squash" }, { number: 77, expectedHeadSha: head }]) await go("pull_request_merge", a);
    await t.edit({ pr: 31, state: "OPEN", isDraft: false, headRefName: "s-1" }); await t.edit({ pr: 32, state: "OPEN", isDraft: false, headRefName: "s-2", baseRefName: "s-1" });
    await go("pull_request_merge", { number: 32, expectedHeadSha: "32".padStart(40, "a"), stack: true, method: "squash" });
  },
  async options(on, t) {
    const viewer = "1", act = (name, p) => t.step(on, name, (o) => o.rpc("runAction", p));
    for (const id of [viewer, "999", ""]) for (const host of ["github.com", undefined]) await t.step(on, `comment as account ${JSON.stringify(id)} on ${host}`, (o) => o.rpc("comment", { body: "x", host, expectedAccountId: id }));
    await t.step(on, "comment as an account, other repository", (o) => o.rpc("comment", { body: "x", repository: "acme/other", expectedAccountId: viewer }));
    for (const o of on) await o.s.call("server.updateSettings", { patch: { removeAgentCreditsOnMerge: true } });
    const credit = "Adds it.\n\nCo-authored-by: Ann <ann@example.invalid>\nCo-Authored-By: Claude <noreply@anthropic.com>\n\nGenerated with [Claude Code](https://claude.com/claude-code)";
    for (const [n, mergeMethod] of [[61, "squash"], [62, "merge"], [63, "rebase"], [64, undefined]]) { await t.edit({ pr: n, isDraft: false, body: credit, mergeText: credit }); await act(`merge without credits ${mergeMethod}`, { number: n, action: "merge", mergeMethod }); }
    await t.edit({ pr: 65, isDraft: false, body: credit, mergeText: credit, mergeState: "BLOCKED" }); await act("auto merge without credits", { number: 65, action: "enable-auto-merge", mergeMethod: "squash" });
    await t.edit({ pr: 66, isDraft: false, body: "Plain.", mergeText: "Plain." }); await act("nothing to remove", { number: 66, action: "merge", mergeMethod: "squash" });
    for (const o of on) await o.s.call("server.updateSettings", { patch: { removeAgentCreditsOnMerge: false } });
  },
  async guides(on, t) {
    for (const o of on) await o.s.call("server.updateSettings", { patch: { reviewGuidesEnabled: true, reviewGuideModelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, reviewGuideInstructions: "Be brief." } });
    await held(on, t); const L = t.labs, d = `${L}/guide-${process.pid}`; git(L, L, "clone", "-q", `${L}/remotes/acme/widgets.git`, d);
    git(d.startsWith(L) ? L : L, d, "checkout", "-qB", "change-1"); writeFileSync(`${d}/src/a.ts`, "export const a = 2;\nexport const b = 3;\n"); writeFileSync(`${d}/new.txt`, "new\n"); git(L, d, "add", "-A"); git(L, d, "commit", "-qm", "Change one"); git(L, d, "push", "-qf", "origin", "change-1", "change-1:refs/pull/1/head");
    const head = git(L, d, "rev-parse", "HEAD"); await t.edit({ pr: 1, headRefOid: head });
    const go = (name, args) => t.step(on, `${name} ${JSON.stringify(args)}`, call(name, args));
    await go("read_pull_request_guide", { number: 1 });
    await t.step(on, "generateReviewGuide", (o) => o.rpc("generateReviewGuide", {})); await t.step(on, "again", (o) => o.rpc("generateReviewGuide", {})); await t.step(on, "reviewGuide while it runs", (o) => o.rpc("reviewGuide", {}));
    await t.sleep(6000); await t.step(on, "reviewGuide", (o) => o.rpc("reviewGuide", {})); await go("read_pull_request_guide", { url: `${U}/1` });
    await t.step(on, "other repository", (o) => o.rpc("generateReviewGuide", { repository: "acme/other" })); await t.step(on, "no head here", (o) => o.rpc("generateReviewGuide", { number: 2 })); await t.sleep(3000); await t.step(on, "how that ended", (o) => o.rpc("reviewGuide", { number: 2 }));
    await t.edit({ pr: 1, body: "fail the guide" });
    await go("write_pull_request_guides", { pullRequests: [{ number: 1 }, { url: `${U}/77` }, { repository: "acme/other", number: 1 }, { url: "nope" }] }); await t.sleep(5000); await t.step(on, "a failed run", (o) => o.rpc("reviewGuide", {}));
    await t.step(on, "what is left behind", () => [git(L, `${L}/proj`, "for-each-ref", "refs/t3/review-guide"), git(L, `${L}/proj`, "worktree", "list").split("\n").length]);
  },
  async create(on, t) {
    const L = t.labs, P = `${L}/proj`; await held(on, t); const go = (name, args) => t.step(on, `${name} ${JSON.stringify(args)}`, call(name, args));
    await go("pull_request_create", { title: "From main", body: "x" }); await go("pull_request_create", { title: "x", body: "x", head: "nowhere" });
    git(L, P, "branch", "-f", "loose", "main"); await go("pull_request_create", { title: "x", body: "x", head: "loose" }); await go("pull_request_create", { title: "x", body: "x", private: true });
    for (const o of on) { const b = `feature-${o.w}-${process.pid}`; o.tree = `${L}/tree-${b}`; o.branch = b; git(L, P, "worktree", "add", "-q", "-b", b, o.tree, "main"); writeFileSync(`${o.tree}/f.txt`, "f\n"); git(L, o.tree, "add", "-A"); git(L, o.tree, "commit", "-qm", "Work"); }
    const same = (f) => async (o) => JSON.parse(JSON.stringify(await f(o)).replaceAll(o.branch, "<branch>").replaceAll(o.tree, "<tree>"));
    await t.step(on, "create a draft with labels", same(call("pull_request_create", (o) => ({ title: "Made here", body: "Body\n", head: o.branch, draft: true, labels: ["docs"] }))));
    await t.step(on, "create again", same(call("pull_request_create", (o) => ({ title: "Made here", body: "Body\n", head: o.branch, stack: false }))));
    await t.step(on, "again with new commits", same(async (o) => { writeFileSync(`${o.tree}/g.txt`, "g\n"); git(L, o.tree, "add", "-A"); git(L, o.tree, "commit", "-qm", "More"); return call("pull_request_create", { title: "Made here", body: "Body\n", head: o.branch, stack: false })(o); }));
    await t.step(on, "what is linked", same(call("list_thread_pull_requests", {})));
    for (const o of on) git(L, P, "worktree", "remove", "--force", o.tree);
  },
};
