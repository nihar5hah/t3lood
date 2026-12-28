// A workflow's calls, waits and triggers on GitLab's issues and merge requests, on both servers (started as for harness/hosts.mjs; two to four minutes).
//   LAB=gitlab T3_CHECK=1 node harness/net/gitlab/flows.mjs [diff|orig|blood]
import { both, sleep, sorted, until } from "../../flows.mjs"; import { labs } from "../../t3.mjs"; import { spawnSync, execFileSync } from "node:child_process"; import { randomUUID } from "node:crypto"; import { existsSync, readFileSync } from "node:fs";
const lab = process.env.LAB ?? "gitlab", L = `${labs}/${lab}`, B = "https://gitlab.com/acme/gadgets/-", pr = (n) => `${B}/merge_requests/${n}`, is = (n) => `${B}/issues/${n}`;
const calls = (p) => [
  ["issues.list", { project: p, limit: 3 }], ["issues.read", { project: p, url: is(1) }], ["issues.read", { project: p, url: is(999) }], ["issues.read", { project: p, url: pr(1) }], ["issues.comment", { project: p, url: is(1) }, "From a workflow."], ["issues.comment", { project: p, url: is(1) }, ""],
  ["issues.setState", { project: p, url: is(1) }, "Closed"], ["issues.setState", { project: p, url: is(1) }, "Nowhere"], ["issues.create", { project: p, title: "Made by a workflow", body: "Words." }],
  ["pullRequests.list", { project: p, limit: 3 }], ["pullRequests.read", { project: p, url: pr(1) }], ["pullRequests.read", { project: p, url: `${pr(1)}/diffs?x=1` }], ["pullRequests.read", { project: p, url: pr(999) }], ["pullRequests.read", { project: p, url: is(1) }], ["pullRequests.read", { project: p, url: "https://gitlab.com/robin/other/-/merge_requests/1" }],
  ["pullRequests.comment", { project: p, url: pr(4) }, "From a workflow."], ["pullRequests.comment", { project: p, url: pr(4) }, ""], ["pullRequests.act", { project: p, url: pr(4) }, "draft"], ["pullRequests.act", { project: p, url: pr(4) }, "merge"], ["pullRequests.act", { project: p, url: pr(4) }, "close"], ["pullRequests.act", { project: p, url: pr(1) }, "dance"],
];
const SOURCE = `const calls = (${calls})("PROJECT");
const order = (x) => Array.isArray(x) ? x.map(order) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).filter((k) => k !== "observedAt").sort().map((k) => [k, order(x[k])])) : x;
const show = (x) => JSON.stringify(x === undefined ? "nothing" : order(x));
T3.workflow("forge", { version: 1, payload: Schema.Struct({}) }, () => Effect.gen(function* () {
  const out = [];
  for (const [i, [name, ...args]] of calls.entries()) { const [a, b] = name.split("."); out.push(yield* T3.step(i + " " + name, { returns: Schema.String }, Effect.suspend(() => T3[a][b](...args)).pipe(Effect.match({ onSuccess: show, onFailure: (e) => "FAILED " + e._tag + ": " + e.message.split(": ")[0] })))); }
  yield* T3.pullRequests.wait("checks", { project: "PROJECT", url: pr(1) }, { until: "checks" }); yield* T3.pullRequests.wait("merged", { project: "PROJECT", url: pr(3) }, { until: "merged" });
  return out;
}));
T3.workflow("seen", { version: 1, triggers: [T3.issues.opened({ project: "PROJECT" }), T3.pullRequests.opened({ project: "PROJECT" })], payload: Schema.Unknown }, (x) => Effect.succeed(show(x)));`;
await both(lab, async (w, say) => {
  const at = `${L}/${w.which}-flows`, port = readFileSync(`${L}/net.${w.which}.port`, "utf8").trim(), site = (path, o) => fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "x-lab-host": "gitlab.com" }, body: JSON.stringify(o) }).then((r) => r.json());
  if (!existsSync(at)) execFileSync("git", ["clone", "-q", `${L}/remotes/acme/gadgets.git`, at]); execFileSync("git", ["-C", at, "remote", "set-url", "origin", "git@gitlab.com:acme/gadgets.git"]);
  await site("/lab/set", { fresh: true }); const project = randomUUID(); for (const p of w.rows("select project_id id from projection_projects where deleted_at is null")) await w.call("projects.mutate", { type: "project.delete", commandId: randomUUID(), projectId: p.id, force: true }); await w.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: project, title: "flows", workspaceRoot: at });
  await w.call("server.updateSettings", { patch: { workflowsEnabled: true } });
  const saved = await w.call("workflows.saveDefinition", { name: "gitlab.ts", source: `const B = ${JSON.stringify(B)}, pr = ${pr}, is = ${is};\n${SOURCE.replaceAll("PROJECT", project)}` }); say("saved", saved); await sleep(1500);
  const r = spawnSync(new URL("../../t3cli.sh", import.meta.url).pathname, [lab, w.which, "workflow", "start", "forge", "--json", "--key", `f-${Date.now()}`, "--input", "{}"], { encoding: "utf8", timeout: 40000 });
  const runId = JSON.parse(r.stdout || "{}").run?.runId; if (!runId) return say("start", r.stderr + r.stdout);
  const get = async () => (await w.call("workflows.get", { runId })).value, step = (g, n) => g?.steps.find((x) => x.name === n); await until("the wait", async () => step(await get(), "20 pullRequests.act")?.result, 60000); await sleep(3000);
  // The pipeline ends, and a new issue and a new merge request come in.
  await site("/lab/set", { mr: { 1: { head_pipeline: null, own: { stages: [], discussions: [], awards: [], approvedBy: [], reviews: {} }, state: "closed" } } });
  const make = (path, b) => site("/glab", { argv: ["api", path, "--method", "POST", "--input", "-"], host: "gitlab.com", remotes: [], tokens: [], stdin: b });
  await make("projects/7/issues", { title: "Opened", description: "x", labels: "", assignee_ids: [] }); await make("projects/7/merge_requests", { title: "Opened too", description: "y", source_branch: "opened", target_branch: "main" });
  await until("the end", async () => { const r = (await get())?.run; return r?.endedAt || r?.status === "paused"; }, 180000);
  const end = await get(), all = calls(project), told = (t) => { try { return sorted(JSON.parse(t)); } catch { return t; } }; say("run", [end.run.status, end.run.detail]); say("references", end.references);
  for (const [i, c] of all.entries()) say(`${i} ${c[0]} ${JSON.stringify(c.slice(1)).replaceAll(project, "P")}`, sorted(told(told(step(end, `${i} ${c[0]}`)?.result ?? '"not reached"'))));
  for (const n of ["checks", "merged"]) say(n, step(end, n)?.result);
  // The issue the workflow made itself may come before or after the first look, which only notes the time.
  const seen = () => w.rows("select input_json x from workflow_runs where workflow = 'seen' and ended_at is not null and input_json like ? and input_json like '%\"title\":\"Opened%'", `%${project}%`); await until("the triggers", () => seen().length >= 2, 180000);
  say("seen", seen().map((r) => ({ ...told(r.x), observedAt: 0 })).sort((a, b) => a.title.length - b.title.length));
  await w.call("projects.mutate", { type: "project.delete", commandId: randomUUID(), projectId: project, force: true });
});
