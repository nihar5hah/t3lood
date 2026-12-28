// A workflow's calls on issues and pull requests, on both servers (start them fresh: it writes). Blood adds the cause to the message of a caught failure; that is left out here.   LAB=hosts node harness/flows-forge.mjs [diff|orig|blood]
import { both, sleep, sorted, until } from "./flows.mjs"; import { spawnSync } from "node:child_process";
const lab = process.env.LAB ?? "flows", pr = (n) => `https://github.com/acme/widgets/pull/${n}`, is = (n) => `https://github.com/acme/widgets/issues/${n}`;
const calls = (p) => [
  ["issues.list", { project: p, limit: 3 }], ["issues.list", { project: "nobody" }], ["issues.read", { project: p, url: is(13) }], ["issues.read", { project: p, url: is(999) }], ["issues.read", { project: p, url: "https://example.invalid/x" }],
  ["issues.comment", { project: p, url: is(13) }, "From a workflow."], ["issues.comment", { project: p, url: is(13) }, ""], ["issues.setState", { project: p, url: is(13) }, "Completed"], ["issues.setState", { project: p, url: is(13) }, "Nowhere"], ["issues.create", { project: p, title: "Made by a workflow", body: "Words." }],
  ["pullRequests.list", { project: p, limit: 3 }], ["pullRequests.read", { project: p, url: pr(1) }], ["pullRequests.read", { project: p, url: pr(999) }], ["pullRequests.read", { project: p, url: is(1) }],
  ["pullRequests.comment", { project: p, url: pr(4) }, "From a workflow."], ["pullRequests.comment", { project: p, url: pr(4) }, ""], ["pullRequests.act", { project: p, url: pr(4) }, "draft"], ["pullRequests.act", { project: p, url: pr(4) }, "close"], ["pullRequests.act", { project: p, url: pr(1) }, "merge", { mergeMethod: "squash" }], ["pullRequests.act", { project: p, url: pr(1) }, "dance"],
];
const SOURCE = `const calls = (${calls})("PROJECT");
const order = (x) => Array.isArray(x) ? x.map(order) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).filter((k) => k !== "observedAt").sort().map((k) => [k, order(x[k])])) : x;
const show = (x) => JSON.stringify(x === undefined ? "nothing" : order(x));
T3.workflow("forge", { version: 1, payload: Schema.Struct({}) }, () => Effect.gen(function* () {
  const out = [];
  for (const [i, [name, ...args]] of calls.entries()) { const [a, b] = name.split("."); out.push(yield* T3.step(i + " " + name, { returns: Schema.String }, Effect.suspend(() => T3[a][b](...args)).pipe(Effect.match({ onSuccess: show, onFailure: (e) => "FAILED " + e._tag + ": " + e.message.split(": ")[0] })))); }
  yield* T3.step("not caught", { returns: Schema.Void }, T3.pullRequests.comment({ project: "PROJECT", url: "https://github.com/acme/widgets/pull/999" }, "x"));
  return out;
}));`;
await both(lab, async (w, say) => {
  await w.call("server.updateSettings", { patch: { workflowsEnabled: true } });
  const at = `const pr = ${pr}, is = ${is};\n`, saved = await w.call("workflows.saveDefinition", { name: "forge.ts", source: at + SOURCE.replaceAll("PROJECT", w.project) }); say("saved", saved._tag); await sleep(1500);
  const r = spawnSync(new URL("./t3cli.sh", import.meta.url).pathname, [lab, w.which, "workflow", "start", "forge", "--json", "--key", `f-${Date.now()}`, "--input", "{}"], { encoding: "utf8", timeout: 40000 });
  const runId = JSON.parse(r.stdout || "{}").run?.runId; if (!runId) return say("start", r.stderr + r.stdout);
  const get = async () => (await w.call("workflows.get", { runId })).value; await until("the end", async () => { const r = (await get())?.run; return r?.endedAt || r?.status === "paused"; }, 60000);
  const end = await get(), all = calls(w.project), told = (t) => { try { return sorted(JSON.parse(t)); } catch { return t; } }; say("run", [end.run.status, end.run.detail]);
  say("references", end.references); for (const [i, c] of all.entries()) say(`${i} ${c[0]} ${JSON.stringify(c.slice(1)).replaceAll(w.project, "P")}`, sorted(told(told(end.steps.find((x) => x.name === `${i} ${c[0]}`)?.result ?? '"not reached"'))));
});
process.exit(0);
