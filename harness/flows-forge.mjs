// Workflows that read and change issues and pull requests, wait for one and start on new ones, against the made-up GitHub.
//   node harness/flows-forge.mjs diff|orig|blood     Needs `lab.sh LAB remote`; takes three minutes, the hosts are asked once a minute.
// Number 3 is opened again first: a wait for the checks of a merged one ends at the first look, which the two servers take at other moments.
// The made-up GitHub counts issues from the start again when the lab restarts, and both servers start on a number only once: then delete the `new issue` and `new pull` rows of `workflow_runs` in both databases first.
import { both, until, sleep } from "./flows.mjs"; import { labs } from "./t3.mjs"; import { mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { randomUUID } from "node:crypto";
const lab = process.env.LAB ?? "flows", U = "https://github.com/acme/widgets";
const SRC = (project) => `const P = ${JSON.stringify(project)};
const Seen = Schema.Array(Schema.Unknown), any = { returns: Schema.Unknown }, tell = (e) => Effect.catch(Effect.as(e, "ok"), (x) => Effect.succeed(x.message ?? String(x)));
const log = T3.store.entry("forge/log", Seen), note = (x) => log.update((was) => [...(Option.isSome(was) ? was.value : []), x]);
T3.workflow("forge", { version: 1, payload: Schema.Struct({ k: Schema.String }) }, (p) => Effect.gen(function* () {
  const out = {};
  out.issues = yield* T3.step("list issues", any, T3.issues.list({ project: P, limit: 3 }));
  out.closed = yield* T3.step("list closed", any, T3.issues.list({ project: P, state: "closed", labels: ["bug"], limit: 2 }));
  const made = yield* T3.step("create", any, T3.issues.create({ project: P, title: "From " + p.k, body: "b", labels: ["bug"] })); out.made = made;
  const at = { project: P, url: made.url };
  yield* T3.step("comment", { returns: Schema.Void }, T3.issues.comment(at, "Hello"));
  out.read = yield* T3.step("read", any, T3.issues.read(at));
  yield* T3.step("close", { returns: Schema.Void }, T3.issues.setState(at, out.read.states.at(-1).name));
  out.after = yield* T3.step("read again", any, Effect.map(T3.issues.read(at), (i) => i.state));
  out.pulls = yield* T3.step("list pulls", any, T3.pullRequests.list({ project: P, limit: 3 }));
  out.pull = yield* T3.step("read pull", any, Effect.map(T3.pullRequests.read({ project: P, url: "${U}/pull/4" }), ({ title, state, checks, url }) => ({ title, state, checks, url })));
  yield* T3.step("comment pull", { returns: Schema.Void }, T3.pullRequests.comment(out.pulls[0], "Hi"));
  out.act = yield* T3.step("act", { returns: Schema.String }, tell(T3.pullRequests.act({ project: P, url: "${U}/pull/2" }, "ready")));
  out.wrong = yield* T3.step("wrong", { returns: Schema.Array(Schema.String) }, Effect.all([
    tell(T3.issues.read({ project: P, url: "https://example.invalid/x" })), tell(T3.issues.read({ project: "/nowhere", url: "${U}/issues/1" })), tell(T3.issues.read({ project: P, url: "${U}/issues/9999" })), tell(T3.issues.setState(at, "nowhere")),
    tell(T3.pullRequests.read({ project: P, url: "https://example.invalid/x" })), tell(T3.pullRequests.read({ project: P, url: "${U}/pull/9999" })), tell(T3.pullRequests.act({ project: P, url: "${U}/pull/9999" }, "close")),
  ]));
  return out;
}));
T3.workflow("refused", { version: 1, payload: Schema.Struct({}) }, () => T3.step("state", { returns: Schema.Void }, T3.issues.setState({ project: P, url: "${U}/issues/1" }, "nowhere")));
T3.workflow("waits", { version: 1, payload: Schema.Struct({ n: Schema.Number, until: Schema.Literals(["checks", "merged", "closed"]) }) }, (p) => Effect.gen(function* () {
  const w = yield* T3.pullRequests.wait("it", { project: P, url: "${U}/pull/" + p.n }, { until: p.until, timeout: "10 minutes" });
  return Option.isSome(w) ? w.value : "nothing";
}));
T3.workflow("new issue", { version: 1, payload: T3.Issue, triggers: [T3.issues.opened({ project: P })] }, (i) => T3.step("note", { returns: Schema.Void }, note(["issue", i.title])));
T3.workflow("new pull", { version: 1, payload: T3.PullRequest, triggers: [T3.pullRequests.opened({ project: P })] }, (i) => T3.step("note", { returns: Schema.Void }, note(["pull", i.title])));
`;
await both(lab, async (w, say) => {
  const k = randomUUID().slice(0, 6), call = (t, p = {}) => w.call(`workflows.${t}`, p, 60000), port = readFileSync(`${labs}/${lab}/net.${w.which}.port`, "utf8").trim();
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null).replace(/"observedAt":\d+/g, '"observedAt":0').replace(/From [0-9a-f]{6}/g, "From KEY").replaceAll(k, "KEY").replaceAll(w.project, "PROJECT").replace(/"(threadId|commandId)":"[^"]*"/g, '"$1":"T"').replace(/issues\/\d+/g, "issues/N").replace(/"((?:display)?[kK]ey)":"#?\d+"/g, '"$1":"N"').replace(/widgets\\",\\"\d+/g, 'widgets\\",\\"N'));
  const change = (b) => fetch(`http://127.0.0.1:${port}/lab/change`, { method: "POST", headers: { "x-lab-host": "github.com" }, body: JSON.stringify(b) });
  const { spawnSync } = await import("node:child_process"), start = (name, input) => { const r = spawnSync(new URL("./t3cli.sh", import.meta.url).pathname, [lab, w.which, "workflow", "start", name, "--json", "--key", randomUUID(), "--input", JSON.stringify(input)], { encoding: "utf8", timeout: 40000 }); try { return JSON.parse(r.stdout).run.runId; } catch { return r.stderr + r.stdout; } };
  const run = async (id, ms = 30000) => { let v; await until(`the end of ${id}`, async () => ["completed", "failed", "cancelled", "paused"].includes((v = (await call("get", { runId: id })).value)?.run?.status), ms); return v; };
  await w.tidy(); mkdirSync(`${w.dir}/workflows`, { recursive: true }); await w.call("server.updateSettings", { patch: { workflowsEnabled: true } });
  await change({ number: 3, state: "OPEN", merged: false, mergedAt: null, checks: [{ name: "ci", status: "IN_PROGRESS" }] }); await change({ number: 5, checks: [{ name: "ci", status: "IN_PROGRESS" }] });
  say("saved", await call("saveDefinition", { name: "forge.ts", source: SRC(`${labs}/${lab}/proj`) })); await sleep(3000);
  const waits = [start("waits", { n: 3, until: "checks" }), start("waits", { n: 1, until: "merged" })];
  const id = start("forge", { k }), v = await run(id); say("run", clean({ ...v?.run, result: undefined })); for (const s of v?.steps ?? []) say(`step ${s.name}`, clean(s)); for (const [n, x] of Object.entries(v?.run?.result ?? {})) say(`result ${n}`, clean(x)); say("references", clean(v?.references)); if (v?.run?.status !== "completed") await call("cancel", { runId: id });
  { const id = start("refused", {}), v = await run(id); say("refused", clean([v?.run, v?.steps])); await call("cancel", { runId: id }); }
  // A thread's own watch on a pull request wakes it, and outside clients hear of that.
  const token = spawnSync(new URL("./t3cli.sh", import.meta.url).pathname, [lab, w.which, "auth", "session", "issue", "--subject", "mcp-client", "--ttl", "10m", "--token-only"], { encoding: "utf8" }).stdout.trim().split("\n").at(-1);
  const poll = async (cursor) => { const r = await fetch(`${w.base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": "events/poll", "mcp-name": "pr.watch_wake" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "events/poll", params: { name: "pr.watch_wake", cursor, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/events": {} } }, "io.modelcontextprotocol/clientInfo": { name: "harness", version: "1" } } } }) }), t = await r.text(), m = JSON.parse(t.startsWith("{") ? t : t.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("")); return m.result ?? m; };
  const { cursor } = await poll(null), watcher = await w.launch('t3 watch_pull_request {"number":5}'); await w.idle(watcher, 1);
  await sleep(1500); const now = new Date().toISOString(); await change({ number: 3, checks: [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }] }); await change({ number: 1, state: "MERGED", merged: true, mergedAt: now, updatedAt: now }); await change({ number: 5, createdAt: now, updatedAt: now, checks: [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE" }] }); await change({ issue: `From ${k}`, createdAt: now, updatedAt: now });
  for (const [n, id] of waits.entries()) { const v = await run(id, 120000); say(`wait ${n}`, clean({ status: v?.run?.status, result: v?.run?.result, references: v?.references, step: v?.steps })); }
  let woke; await until("the wake", async () => (woke = (await poll(cursor)).events?.filter((e) => JSON.stringify(e).includes(watcher)))?.length, 200000); say("watch wake", JSON.parse(JSON.stringify(clean(woke)).replaceAll(watcher, "WATCHER").replace(/"(eventId|cursor)":"[^"]*"/g, '"$1":"E"').replace(/"timestamp":"[^"]*"/g, '"timestamp":"T"'))); await w.cmd("thread.delete", { threadId: watcher });
  const noted = () => { const r = w.rows("select value_json v from workflow_store where key = 'forge/log'")[0]; return r ? JSON.parse(r.v) : []; };
  await until("the new ones", () => noted().some((x) => x[1].includes(k)) && noted().some((x) => x[0] === "pull"), 100000); say("started on", clean(noted().filter((x) => x[1].includes(k) || x[0] === "pull")));
  const listed = (await call("about", { subject: `${U}/pull/5` })).value; say("about", clean(listed)); say("problems", (await call("getDefinition")).value.problems);
  await w.tidy();
});
