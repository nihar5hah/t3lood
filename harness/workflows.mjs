// Workflows on both servers: files, runs, questions, streams, hooks, the tool.   node harness/workflows.mjs diff|orig|blood
// The tool is hidden from threads, so the original's own command line calls it on both.
import { both, world, sorted, until, sleep } from "./flows.mjs"; import { labs } from "./t3.mjs"; import { spawnSync } from "node:child_process"; import { rmSync, readdirSync, writeFileSync, readFileSync, mkdirSync } from "node:fs"; import { randomUUID } from "node:crypto";
const only = process.env.ONLY?.split(",");
const RICH = `
const count = T3.store.entry("rich/ended", Schema.Array(Schema.String));
const lock = T3.workflow("lock", { version: 1, payload: Schema.Struct({ id: Schema.String }), returns: Schema.String }, (p) =>
  T3.within("one place", { limit: 1 }, Effect.gen(function* () { yield* T3.wait("free", { returns: Schema.String, channel: "free-" + p.id, timeout: "5 minutes" }); return p.id; })));
T3.workflow("ends", { version: 1, payload: Schema.Struct({ id: Schema.String }), onEnd: (p, end) => count.update((was) => [...(Option.isSome(was) ? was.value : []), p.id + " " + end.outcome + " " + end.reason]) }, (p) => Effect.gen(function* () {
  yield* T3.sleep("long", "1 hour");
}));
T3.workflow("driver", { version: 1, payload: Schema.Struct({ id: Schema.String }) }, (p) => Effect.gen(function* () {
  const made = yield* T3.step("start", { returns: Schema.String }, Effect.map(T3.start(lock, { id: p.id }, { key: "of-" + p.id }), (r) => r.runId));
  const late = yield* T3.wait("never", { returns: Schema.String, timeout: "1 second" });
  yield* T3.step("tell", { returns: Schema.String }, T3.signal({ workflow: "lock", channel: "free-" + p.id }, "go", { id: "sig-" + p.id }));
  const mine = yield* T3.step("look", { returns: Schema.Number }, Effect.map(T3.runs({ workflow: "lock", keyPrefix: "of-" + p.id }), (r) => r.length));
  return { late: Option.isNone(late), mine };
}));
T3.workflow("tries", { version: 1, payload: Schema.Struct({}), resumeAfter: ["1 second"] }, () => Effect.gen(function* () {
  let n = 0;
  yield* T3.step("third time", { returns: Schema.Number, retry: { times: 3, schedule: Schedule.spaced("100 millis") } }, Effect.suspend(() => ++n < 3 ? Effect.fail(new Error("try " + n)) : Effect.succeed(n)));
  return yield* T3.stop("enough of that");
}));
T3.workflow("shaped", { version: 1, payload: Schema.Struct({ project: Schema.String, brief: Schema.String }) }, (p) => T3.agent("make", { project: p.project, brief: p.brief, quiet: "1 second", returns: Schema.Struct({ ok: Schema.Boolean }), model: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" } }));
`;
const HELLO = `T3.workflow("hello", { version: 1, payload: Schema.Struct({ name: Schema.String }), asks: { ok: "OK?" } }, (p, run) => Effect.gen(function* () {
  const a = yield* T3.step("one", { returns: Schema.Number }, Effect.succeed(41));
  yield* T3.sleep("nap", "2 seconds");
  const w = yield* T3.wait("go", { returns: Schema.Struct({ n: Schema.Number }), timeout: "1 hour" });
  yield* T3.step("two", { returns: Schema.String }, Effect.sync(() => "x" + a));
  return { a, w: w._tag ?? w };
}));`;
const MORE = `import { word } from "./lib/word.ts";
const flaky = { n: 0 };
T3.workflow("ask", { version: 1, payload: Schema.Struct({ q: Schema.String }), asks: { ship: "Ship it?" }, triggers: [T3.webhook("in"), T3.every("2 hours"), T3.daily("09:00", { weekdays: [2, 1] })] }, (p) => Effect.gen(function* () {
  yield* T3.title("Ask " + word); yield* T3.tags(["t1", "t2"]); yield* T3.subject("https://example.invalid/x/1");
  const a = yield* T3.ask("ship", { kind: "ship", title: "Ship " + (p.q ?? "") + "?", choices: ["yes", { value: "no", requireReason: true }], timeout: "1 hour" });
  return Option.isSome(a) ? { ...a.value } : "none";
}));
T3.workflow("fails", { version: 1, payload: Schema.Struct({ ok: Schema.optional(Schema.Boolean) }), resumeAfter: [] }, () => Effect.gen(function* () {
  yield* T3.step("bad", { returns: Schema.Void }, Effect.suspend(() => ++flaky.n % 2 === 1 ? Effect.fail(new Error("nope")) : Effect.void));
  return "fine";
}));
const kid = T3.workflow("kid", { version: 2, payload: Schema.Struct({ n: Schema.Number }), returns: Schema.Number }, (p) => Effect.succeed(p.n * 2));
T3.workflow("parent", { version: 1, payload: Schema.Struct({}) }, () => Effect.gen(function* () {
  const all = yield* Effect.all([T3.invoke("k1", kid, { n: 1 }), T3.invoke("k2", kid, { n: 2 })], { concurrency: 2 });
  yield* T3.step("keep", { returns: Schema.Void }, T3.store.entry("lab/total", Schema.Array(Schema.Number)).set(all.map((x) => x.value)));
  return all;
}));
T3.workflow("skipper", { version: 1, payload: Schema.Struct({}) }, () => T3.skip("nothing to do"));
T3.workflow("agent", { version: 1, payload: Schema.Struct({ project: Schema.String }) }, (p) => Effect.gen(function* () {
  const r = yield* T3.agent("say", { project: p.project, brief: "say Hi there", model: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" } });
  return r;
}));
`;
await both(process.env.LAB ?? "flows", async (w, say0) => {
  const say = (l, x) => say0(l, x), k = randomUUID().slice(0, 8), part = (n) => !only || only.includes(n);
  const call = (t, p = {}) => w.call(`workflows.${t}`, p, 60000);
  let mcp;
  {
    const cli = (...a) => { const r = spawnSync(new URL("./t3cli.sh", import.meta.url).pathname, [process.env.LAB ?? "flows", w.which, "workflow", ...a], { encoding: "utf8", timeout: 40000, maxBuffer: 1e8 }); if (r.status !== 0) return { error: r.stderr.trim() || r.stdout.trim() }; try { return JSON.parse(r.stdout); } catch { return { text: r.stdout.trim() }; } };
    const opt = (o) => Object.entries(o).flatMap(([k, v]) => (v === undefined ? [] : [`--${k}`, String(v)])), list = (r, key) => Array.isArray(r) ? { [key]: r } : r;
    mcp = async (a) => {
      if (a.action === "start") return cli("start", a.workflow, "--json", ...opt({ key: a.idempotencyKey, input: JSON.stringify(a.input) }));
      if (a.action === "signal") return cli("signal", ...opt({ run: a.runId, wait: a.wait, workflow: a.workflow, channel: a.channel, id: a.signalId }), JSON.stringify(a.value));
      if (a.action === "withdraw") return cli("withdraw", ...opt({ run: a.runId, wait: a.wait, reason: a.reason }));
      if (a.action === "questions") return list(cli("questions", "--json", ...opt({ kind: a.kind })), "questions");
      if (a.action === "hooks") return list(cli("hooks", "--json"), "hooks");
      if (a.action === "list") return list(cli("list", "--json", ...opt({ status: a.status, tag: a.tag, subject: a.subject, limit: a.limit, before: a.before })), "runs");
      if (a.action === "store") return list(cli("store", "list", "--json", a.key), "entries");
      return cli("store", a.action.slice(6), a.key, ...(a.action === "store_set" ? [JSON.stringify(a.value)] : []));
    };
  }
  const status = async (runId) => (await call("get", { runId })).value?.run?.status;
  const till = (runId, ...s) => until(`${runId} ${s}`, async () => s.includes(await status(runId)), 30000);
  const start = async (workflow, input, key = `${k}-${randomUUID().slice(0, 4)}`) => { const r = await mcp({ action: "start", workflow, input, idempotencyKey: key }); return r.run?.runId ?? r; };
  const clean = (x) => JSON.parse(JSON.stringify(x ?? null, (n, v) => n === "threadId" && typeof v === "string" ? "T" : v).replaceAll(k, "KEY").replace(/KEY-[0-9a-f]{4}/g, "KEY-N"));

  const sent = (r) => r.delivery ?? (r.text && (/Kept/.test(r.text) ? "buffered" : "delivered")) ?? r;
  await w.call("server.updateSettings", { patch: { workflowsEnabled: true } });
  await w.tidy(); const dir = `${w.dir}/workflows`; mkdirSync(`${dir}/lib`, { recursive: true }); writeFileSync(`${dir}/lib/word.ts`, `export const word: string = "one";\n`);
  for (const r of (await mcp({ action: "list" })).runs ?? []) if (!r.endedAt) await call("cancel", { runId: r.runId });
  if (part("files")) {
    for (const [name, source] of [["bad name.ts", ""], ["../x.ts", ""], [".x.ts", ""], ["x.json", ""], ["syntax.ts", "const = 1"], ["throws.ts", "\n\nthrow new Error('top');"], ["shape.ts", "export default 3"], ["list.ts", "export default [{ name: 1 }]"], ["opt.ts", `T3.workflow("o", { version: 1, payload: Schema.Struct({}), nope: 1 }, () => Effect.void);`], ["types.ts", "enum A { b }"], ["hello.ts", HELLO], ["more.ts", MORE], ["rich.ts", RICH], ["twice.ts", HELLO]]) say(`save ${name}`, await call("saveDefinition", { name, source }));
    say("files", (await call("getDefinition")).value);
    say("delete none", await call("deleteDefinition", { name: "none.ts" })); say("delete bad", await call("deleteDefinition", { name: "a/b.ts" }));
    say("save no name", (await call("saveDefinition", { source: "" }))._tag);
  }
  for (const [name, source] of [["hello.ts", HELLO], ["more.ts", MORE], ["rich.ts", RICH]]) { const r = await call("saveDefinition", { name, source }); if (!r.value?.changed || r.value.problems.length) say(`did not save ${name}`, r); }
  if (part("hello")) {
    const id = await start("hello", { name: "z" }, k); await till(id, "waiting"); say("start", clean(await call("get", { runId: id })).value?.run?.status);
    say("start again is the same", (await start("hello", { name: "z" }, k)) === id);
    say("start bad input", clean(await start("hello", { name: 3 }))); say("start unknown", clean(await start("nope", {})));
    await until("the wait", async () => (await call("get", { runId: id })).value.steps.some((x) => x.name === "go"), 30000); say("waiting", clean(await call("get", { runId: id })));
    say("signal wrong shape", clean(await mcp({ action: "signal", runId: id, wait: "go", value: { n: "x" } })));
    say("signal", sent(await mcp({ action: "signal", runId: id, wait: "go", value: { n: 7 }, signalId: `s-${k}` }))); say("signal again", sent(await mcp({ action: "signal", runId: id, wait: "go", value: { n: 7 }, signalId: `s-${k}` })));
    await till(id, "completed"); say("completed", clean(await call("get", { runId: id })));
    say("resume a completed run", await call("resume", { runId: id })); say("cancel a completed run", await call("cancel", { runId: id }));
    say("get none", await call("get", { runId: "none" })); say("cancel none", await call("cancel", { runId: "none" })); say("resume none", await call("resume", { runId: "none" }));
  }
  if (part("ask")) {
    const seen = [], s1 = w.s.stream("workflows.subscribe", { changes: true }, (v) => seen.push(v)), counts = [], s2 = w.s.stream("workflows.counts", {}, (v) => counts.push(v)), wholes = [], s3 = w.s.stream("workflows.subscribe", {}, (v) => wholes.push(v));
    await until("first list", () => seen.length && counts.length && wholes.length); say("list keys", Object.keys(seen[0]).sort()); say("list workflows", seen[0].workflows); say("definition", seen[0].definition?.problem);
    const id = await start("ask", { q: "now" }); await till(id, "waiting"); await sleep(400);
    say("asked", clean(await call("get", { runId: id })));
    say("answer wrong choice", clean(await call("answer", { runId: id, name: "ship", choice: "maybe" }))); say("answer without reason", clean(await call("answer", { runId: id, name: "ship", choice: "no" }))); say("answer unknown question", await call("answer", { runId: id, name: "nope", choice: "yes" }));
    say("answer no choice", (await call("answer", { runId: id, name: "ship" }))._tag);
    say("questions", clean((await mcp({ action: "questions", kind: "ship" })).questions?.filter((q) => q.runId === id))); say("about", clean((await call("about", { subject: "https://example.invalid/x/1" })).value?.runs?.filter((r) => r.runId === id)));
    say("answer", await call("answer", { runId: id, name: "ship", choice: "no", reason: "later" })); await till(id, "completed");
    const done = clean(await call("get", { runId: id })), st = JSON.stringify(sorted(done)).replace(/"answeredBySession":"[^"]*"/g, '"answeredBySession":"S"').replace(/"answeredBy":"[^"]*"/g, '"answeredBy":"B"'); say("answered", st);
    say("answer again", await call("answer", { runId: id, name: "ship", choice: "yes" }));
    const two = await start("ask", { q: "b" }); await till(two, "waiting"); await mcp({ action: "withdraw", runId: two, wait: "ship", reason: "moot" }); await till(two, "completed"); say("withdrawn", JSON.stringify(sorted(clean(await call("get", { runId: two })))).replace(/"by":"[^"]*"/g, '"by":"B"').replace(/thread [\w-]{36}|t3 thread cli/g, "B"));
    const three = await start("ask", { q: "c" }); await till(three, "waiting"); say("cancel", await call("cancel", { runId: three, reason: "enough" })); await till(three, "cancelled"); await sleep(500); say("cancelled", clean(await call("get", { runId: three }))); say("cancel again", await call("cancel", { runId: three }));
    say("resume cancelled", await call("resume", { runId: three })); await sleep(500);
    say("stream kinds", [...new Set(seen.map((v) => v._tag ?? "whole"))]); const mine = seen.slice(1).flatMap((v) => v.runs?.filter((r) => r.runId === id).map((r) => `${r.status} ${r.progress?.done}`)); say("run in stream", mine.at(-1)); say("asked in stream", clean(seen.flatMap((v) => v._tag ? v.questions.filter((q) => q.runId === id) : [])[0])); say("closed in stream", seen.some((v) => v.closed?.some((q) => q.runId === id && q.name === "ship")));
    say("whole lists", wholes.every((v) => !v._tag && v.workflows.length)); say("whole list's newest", clean(wholes.at(-1).runs.slice(0, 3))); say("counts keys", Object.keys(counts[0]).sort()); say("counts moved", counts.some((c) => c.needsYou === counts[0].needsYou + 1)); say("counts back", counts.at(-1).needsYou === counts[0].needsYou && counts.at(-1).total === counts[0].total + 3);
    s1.stop?.(); s2.stop?.(); s3.stop?.();
  }
  if (part("fails")) {
    const id = await start("fails", {}); await till(id, "paused", "completed"); say("paused", clean(await call("get", { runId: id }))); say("resume", await call("resume", { runId: id })); await till(id, "completed"); say("resumed", clean(await call("get", { runId: id })));
  }
  if (part("kids")) {
    const id = await start("parent", {}); await till(id, "completed"); const d = clean(await call("get", { runId: id })); d.value?.children?.sort((a, b) => a.parentStep < b.parentStep ? -1 : 1); d.value?.steps?.sort((a, b) => a.name < b.name ? -1 : 1); say("parent", d);
    say("store", await mcp({ action: "store", key: "lab/" })); await mcp({ action: "store_set", key: "lab/x", value: { a: [1] } }); say("store set", await mcp({ action: "store", key: "lab/" })); await mcp({ action: "store_delete", key: "lab/x" }); say("store delete", await mcp({ action: "store", key: "lab/" }));
    const s = await start("skipper", {}); await till(s, "skipped"); say("skipped", clean(await call("get", { runId: s })));
    const page = await mcp({ action: "list", limit: 2 }); say("page", [page.runs?.length, clean(page.runs?.[0])]); const next = await mcp({ action: "list", limit: 1, before: page.runs?.[1]?.runId }); say("next page", next.runs?.length); say("list after none", await mcp({ action: "list", before: "none" })); say("by tag", (await mcp({ action: "list", tag: "t1", limit: 1 })).runs?.map((r) => r.workflow)); say("skipped by status", (await mcp({ action: "list", status: "skipped" })).runs?.some((r) => r.runId === s));
  }
  if (part("rich")) {
    const show = async (l, id) => say(l, clean(await call("get", { runId: id })));
    const t = await start("tries", {}); await till(t, "stopped", "paused"); await show("tries", t);
    const d = await start("driver", { id: k }); await until("the lock's wait", async () => (await call("get", { runId: d })).value.steps.length > 1, 30000); const rival = await start("lock", { id: `r-${k}` }); await till(rival, "waiting"); await show("rival", rival);
    await till(d, "completed"); await show("driver", d); const first = (await mcp({ action: "list", limit: 500 })).runs.find((r) => r.workflow === "lock" && r.runId !== rival && r.title.includes(k))?.runId; await till(first, "completed"); await show("lock", first); await until("the place", async () => (await call("get", { runId: rival })).value.steps.length > 1, 30000); await show("rival's turn", rival);
    say("signal a channel", sent(await mcp({ action: "signal", workflow: "lock", channel: `free-r-${k}`, value: "x" }))); await till(rival, "completed"); await show("rival done", rival); say("signal a channel nobody waits on", sent(await mcp({ action: "signal", workflow: "lock", channel: `later-${k}`, value: "x" }))); 
    const e = await start("ends", { id: k }); await until("its sleep", async () => (await call("get", { runId: e })).value.steps.length > 0); await call("cancel", { runId: e, reason: "why" }); await until("onEnd", async () => (await call("get", { runId: e })).value.steps.length > 1, 40000); await sleep(500); await show("ended", e); say("onEnd ran", (await mcp({ action: "store", key: "rich/ended" })).entries?.[0]?.value.filter((x) => x.startsWith(k)).map((x) => x.replace(k, "K")));
  }
  if (part("shaped")) {
    const id = await start("shaped", { project: `${labs}/${process.env.LAB ?? "flows"}/proj`, brief: `submit {"ok":true}` }); await till(id, "completed", "paused"); say("shaped", clean(await call("get", { runId: id })));
    const two = await start("shaped", { project: `${labs}/${process.env.LAB ?? "flows"}/proj`, brief: "say no result" }); await till(two, "completed", "paused"); say("shaped without its result", clean(await call("get", { runId: two })));
    const three = await start("shaped", { project: "/nowhere", brief: "say hi" }); await till(three, "completed", "paused"); say("shaped nowhere", clean(await call("get", { runId: three })));
    const four = await start("shaped", { project: `${labs}/${process.env.LAB ?? "flows"}/proj`, brief: "long" }); await until("its agent", async () => (await call("get", { runId: four })).value.steps[0]?.threadId, 20000); await sleep(1500); const at = (await call("get", { runId: four })).value.steps[0].threadId; await call("cancel", { runId: four }); await until("the agent to stop", () => ["interrupted", "cancelled"].includes(w.runs(at).at(-1)?.status), 20000); say("cancelled agent", [w.runs(at).at(-1)?.status, clean(await call("get", { runId: four }))]);
  }
  if (part("hooks")) {
    const { hooks } = await mcp({ action: "hooks" }); say("hooks", hooks?.map((h) => ({ ...h, path: h.path.replace(/[^/]+$/, "TOKEN") }))); const url = `${w.base}${hooks?.[0]?.path}`;
    const post = async (u, o = {}) => { const r = await fetch(u, { method: "POST", ...o }); return [r.status, r.headers.get("x-t3-hook-outcome"), r.headers.get("allow"), r.headers.get("retry-after"), await r.text()]; };
    say("hook wrong token", await post(url.replace(/[^/]+$/, "no"))); say("hook unknown", await post(`${w.base}/api/hooks/wf-a.b/x`)); say("hook head", await post(url, { method: "HEAD" })); say("hook too large", await post(url, { body: "x".repeat(1048577) }));
    say("hook with a payload that does not fit", await post(url, { body: "hi", headers: { "x-github-delivery": k } }));
  }
  if (part("agent")) {
    const id = await start("agent", { project: `${labs}/${process.env.LAB ?? "flows"}/proj` }); await till(id, "completed", "paused"); say("agent", clean(await call("get", { runId: id }))); const t = (await call("get", { runId: id })).value?.steps?.[0]?.threadId; const row = (t && w.threadRow(t)) ?? {}; say("agent's thread", { title: row.title, project: row.projectId === w.project, flow: clean({ ...row.workflowRun, runId: "R", environmentId: "E" }), mode: row.runtimeMode, created: row.createdBy });
  }
  if (part("off")) {
    await w.call("server.updateSettings", { patch: { workflowsEnabled: false } }); await sleep(500);
    for (const [t, p] of [["getDefinition", {}], ["saveDefinition", { name: "a.ts", source: "" }], ["deleteDefinition", { name: "a.ts" }], ["get", { runId: "x" }], ["about", { subject: "x" }], ["answer", { runId: "x", name: "y", choice: "z" }], ["cancel", { runId: "x" }], ["resume", { runId: "x" }]]) say(`off ${t}`, await call(t, p));
    const seen = []; w.s.stream("workflows.subscribe", {}, (v) => seen.push(v)); w.s.stream("workflows.counts", {}, (v) => seen.push(v)); await sleep(500); say("off streams", seen.sort((a, b) => ("runs" in a) - ("runs" in b)));
    await w.call("server.updateSettings", { patch: { workflowsEnabled: true } }); await sleep(3000); say("streams after on", seen.length > 2 && seen.at(-1) !== undefined); say("on again", (await call("getDefinition")).value?.files?.map((f) => [f.name, f.workflows]));
  }
  if (part("disk")) {
    const src = (v, body = "") => `T3.workflow("held", { version: ${v}, payload: Schema.Struct({}) }, () => Effect.gen(function* () { ${body} yield* T3.wait("go", { returns: Schema.Number, timeout: "1 hour" }); return ${v}; }));`, f = `${dir}/held.ts`;
    const look = async () => { const v = (await call("getDefinition")).value; return { problem: v.problem, problems: v.problems, held: v.files.find((x) => x.name === "held.ts") }; };
    const loads = (what, test) => until(what, async () => test(JSON.stringify(await look())), 20000).catch((e) => say("LATE", String(e)));
    writeFileSync(f, src(1)); await loads("held@1", (t) => t.includes("held@1")); const id = await start("held", {}); await till(id, "waiting");
    say("save the same version with other code", clean(await call("saveDefinition", { name: "held.ts", source: src(1, "/* x */") }))); say("save without it", clean(await call("saveDefinition", { name: "held.ts", source: "" }))); say("save a higher version", clean(await call("saveDefinition", { name: "held.ts", source: src(2) })));
    say("delete it", clean(await call("deleteDefinition", { name: "held.ts" }))); say("still", await look());
    writeFileSync(f, "T3.workflow("); await sleep(3500); say("broken on disk", await look()); say("broken: the run", await status(id)); say("broken: start", clean(await mcp({ action: "start", workflow: "held", input: {}, idempotencyKey: `${k}-b` })).run?.workflow ?? "refused");
    writeFileSync(f, src(2)); await sleep(3500); say("version 2 on disk", await look()); say("then the run", await status(id));
    rmSync(f); await sleep(3500); say("gone from disk", await look()); say("gone: the run", clean(await call("get", { runId: id })));
    writeFileSync(f, src(1)); await sleep(3500); say("back on disk", await look()); await mcp({ action: "signal", runId: id, wait: "go", value: 5 }); await till(id, "completed"); say("back: the run", clean(await call("get", { runId: id })));
    for (const r of (await mcp({ action: "list" })).runs ?? []) if (!r.endedAt) await call("cancel", { runId: r.runId }); await sleep(1500);
    rmSync(f); await sleep(3500); say("gone with nothing left", await look());
  }
  // Blood only: its worker process dies, once while a run waits and once inside a step.
  if (process.env.KILL) {
    const pid = () => spawnSync("sh", ["-c", `ps -axo pid=,ppid=,command= | awk -v p=$(cat ${labs}/${process.env.LAB ?? "flows"}/blood.pid) '$2==p && /flows|worker/ && !/fake-|claude|codex/ {print $1}'`], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean);
    const a = await start("hello", { name: "k" }); await until("the wait", async () => (await call("get", { runId: a })).value.steps.some((x) => x.name === "go")); const was = pid(); say("workers", was.length); for (const x of was) process.kill(+x, "SIGKILL"); await sleep(3000); const now = pid(); say("a new worker", now.length === 1 && now[0] !== was[0]); say("signal", sent(await mcp({ action: "signal", runId: a, wait: "go", value: { n: 1 } }))); await till(a, "completed"); say("after the worker died", (await call("get", { runId: a })).value.steps.map((x) => [x.name, x.status, x.attempts]));
    const b = await start("hello", { name: "k2" }); await sleep(50); for (const x of pid()) process.kill(+x, "SIGKILL"); await until("the wait", async () => (await call("get", { runId: b })).value.steps.some((x) => x.name === "go"), 40000); await mcp({ action: "signal", runId: b, wait: "go", value: { n: 1 } }); await till(b, "completed"); say("died early", (await call("get", { runId: b })).value.steps.map((x) => [x.name, x.status, x.attempts]));
  }
  if (process.env.RESTART) {
    const nap = await start("hello", { name: "r" }), ask = await start("ask", { q: "r" }), lock = await start("lock", { id: `z-${k}` }), agent = await start("shaped", { project: `${labs}/${process.env.LAB ?? "flows"}/proj`, brief: "long" }); await till(ask, "waiting"); await till(lock, "waiting"); await until("its agent", async () => (await call("get", { runId: agent })).value.steps[0]?.threadId, 20000); await sleep(1500);
    const lab = (...a) => spawnSync(new URL("./lab.sh", import.meta.url).pathname, [process.env.LAB ?? "flows", ...a], { encoding: "utf8", timeout: 60000 }); const up = () => fetch(w.base).then((r) => r.ok, () => false); const old = readFileSync(`${labs}/${process.env.LAB ?? "flows"}/${w.which}.pid`, "utf8").trim(); process.env.CRASH ? process.kill(+old, "SIGKILL") : 0; lab("stop", w.which); await until("the server gone", async () => spawnSync("kill", ["-0", old]).status !== 0, 30000); const x = lab(w.which, new URL(w.base).port).status; await until("the server back", up, 40000); say("restarted", x);
    const n = await world(process.env.LAB ?? "flows", w.which), get = async (runId) => (await n.call("workflows.get", { runId }, 60000)); const then = (runId, ...s) => until(`${runId} ${s}`, async () => s.includes((await get(runId)).value?.run?.status), 40000).catch((e) => say("LATE", String(e)));
    await until("the nap's wait", async () => (await get(nap)).value.steps.some((x) => x.name === "go"), 40000); say("napped through", clean(await get(nap))); say("asks still", clean(await get(ask))); say("answer after", await n.call("workflows.answer", { runId: ask, name: "ship", choice: "yes" })); await then(ask, "completed");
    say("agent after", clean(await get(agent)).value?.steps?.[0]?.status); await then(agent, "paused"); say("agent later", clean(await get(agent)));
    for (const r of [nap, lock, agent]) say("cancel after", await n.call("workflows.cancel", { runId: r })); await then(lock, "cancelled"); await then(agent, "cancelled"); n.s.close();
  }
});
