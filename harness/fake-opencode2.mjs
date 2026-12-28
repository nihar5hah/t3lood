// A stand-in for OpenCode 2.x: `opencode serve` with `/api` and its event stream, shaped after the original's
// testkit fixtures (opencode2_*). What a prompt says decides what happens; see `scripts`.
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const argv = process.argv.slice(2), env = process.env, version = env.FAKE_OPENCODE_VERSION;
const arg = (n) => argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const store = env.FAKE_STATE ?? join(tmpdir(), "fake-opencode2"); mkdirSync(store, { recursive: true });
let n = 0; const P = process.pid.toString(36), now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const id = (k) => `${k}_fake${P}x${String(++n).padStart(4, "0")}`, at = { directory: process.cwd() };
const auth = env.OPENCODE_PASSWORD ? "Basic " + Buffer.from(`opencode:${env.OPENCODE_PASSWORD}`).toString("base64") : null;
const streams = new Set(), live = new Map(), waiting = new Map(), shells = new Map(), jobs = new Map();
const zero = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, gpt = { id: "gpt-5", providerID: "openai" };
const two = new Set(["session.tool.failed", "session.tool.success"]), passing = /delta|progress|usage/;
const emit = (type, data) => { const e = { id: id("evt"), created: now(), type, ...(type.startsWith("session.execution") ? {} : { location: at }), data, ...(type.startsWith("session.") && !passing.test(type) ? { durable: { aggregateID: data.sessionID, seq: ++n, version: two.has(type) ? 2 : 1 } } : {}) }; for (const s of streams) s.write(`data: ${JSON.stringify(e)}\n\n`); };
const say = (s, type, data = {}) => emit(`session.${type}`, { sessionID: s.info.id, ...data });
const file = (s) => join(store, `${s}.json`), load = (s) => { if (!live.has(s) && existsSync(file(s))) live.set(s, { ...JSON.parse(readFileSync(file(s), "utf8")), busy: false, inbox: [] }); return live.get(s); };
const save = (s) => writeFileSync(file(s.info.id), JSON.stringify({ info: s.info, messages: s.messages, goal: s.goal, kid: s.kid }));
const make = (o, more = {}) => { const t = now(), s = { info: { id: id("ses"), projectID: "global", model: gpt, cost: 0, tokens: zero, time: { created: t, updated: t }, title: "New session", location: at, permissions: [], ...o }, messages: [], inbox: [], busy: false, goal: null, ...more }; live.set(s.info.id, s); save(s); if (!more.quiet) say(s, "created", { slug: "fake", version, projectID: "global", ...(o.parentID ? { parentID: o.parentID } : {}), location: s.info.location, subpath: "", title: s.info.title, agent: s.info.agent ?? "build", permissions: s.info.permissions, model: s.info.model }); return s; };
/** The last rule that names the action decides. */
const rule = (s, action) => (s.info.permissions ?? []).filter((r) => (r.action === "*" || r.action === action) && r.resource === "*").at(-1)?.effect ?? "ask";
const allowed = async (s, m, t, action, resources, save) => { const a = rule(s, action); if (a !== "ask" || (s.info.permissions ?? []).some((r) => r.action === action && save?.includes(r.resource) && r.effect === "allow")) return a !== "deny"; const v = { id: id("per"), sessionID: s.info.id, action, resources, ...(save ? { save } : {}), source: { type: "tool", messageID: m.id, id: t } }; const got = await new Promise((r) => { waiting.set(v.id, { r, v, kind: "permission" }); emit("permission.asked", v); }); return got !== "reject"; };
const assistant = (s) => { const m = { id: id("msg"), time: { created: now() }, type: "assistant", agent: s.info.agent ?? "build", model: s.info.model, content: [] }; s.messages.push(m); s.at = { text: 0, reasoning: 0 }; say(s, "step.started", { agent: m.agent, model: m.model, assistantMessageID: m.id, started: now() }); return m; };
const step = (s, m, k = 1) => { m.time = { ...m.time, streamed: now(), completed: now() }; m.tokens = { input: 100 * k, output: 20 * k, reasoning: 5 * k, cache: { read: 40 * k, write: 10 * k } }; m.finish = "stop"; say(s, "step.ended", { assistantMessageID: m.id, finish: "stop", cost: 0, tokens: m.tokens }); };
const words = async (s, m, text, type = "text") => { const o = { assistantMessageID: m.id, ordinal: s.at[type]++ }, p = { type, text: "" }; m.content.push(p); say(s, `${type}.started`, o); for (const w of text.match(/\S+\s*/g) ?? []) { p.text += w; say(s, `${type}.delta`, { ...o, delta: w }); await sleep(15); } say(s, `${type}.ended`, { ...o, text }); };
const tool = async (s, m, name, input, end, during) => { const t = id("call"), o = { assistantMessageID: m.id, id: t }, p = { type: "tool", id: t, name, executed: false, state: { status: "streaming", input: JSON.stringify(input) }, time: { created: now() } }; m.content.push(p);
  say(s, "tool.input.started", { ...o, name }); await sleep(10); say(s, "tool.input.ended", { ...o, text: JSON.stringify(input) }); say(s, "tool.called", { ...o, input, executed: false }); p.state = { status: "running", input, content: [], metadata: {} }; p.time.ran = now();
  const progress = (metadata) => { p.state = { ...p.state, metadata }; say(s, "tool.progress", { ...o, metadata }); }, over = (await during?.(progress, t)) ?? end; await sleep(20); p.time.completed = now();
  if (over.error) { const error = { type: over.aborted ? "aborted" : "unknown", message: over.error }; p.state = { status: "error", input, error, metadata: over.metadata ?? {} }; say(s, "tool.failed", { ...o, error, ...(over.metadata ? { metadata: over.metadata } : {}), executed: false }); }
  else { const content = [{ type: "text", text: over.output ?? "" }, ...(over.files ?? [])]; p.state = { status: "completed", input, content, metadata: over.metadata ?? {} }; say(s, "tool.success", { ...o, content, metadata: over.metadata ?? {}, executed: false }); } return over; };
const deliver = (s) => { for (const x of s.inbox.splice(0)) { s.messages.push(x.type === "user" ? { id: x.id, time: { created: now() }, text: x.payload.text, type: "user" } : { id: x.id, time: { created: now() }, type: "synthetic", ...x.payload }); say(s, "inbox.delivered", { inboxID: x.id }); if (x.type === "user") s.said = x.payload.text; s.slow = false; } };
const enqueue = (s, type, payload, o = {}) => { const x = { id: o.id ?? id("msg"), type, payload }; s.inbox.push(x); say(s, "inbox.enqueued", { inboxID: x.id, item: { type, payload, delivery: o.delivery ?? "steer" } }); const v = { id: x.id, sessionID: s.info.id, time: { created: now() }, type, payload, delivery: o.delivery ?? "steer" }; if (!s.busy && o.resume !== false) run(s); return v; };
const report = (s, text, metadata, description) => enqueue(s, "synthetic", { text, ...(description ? { description } : {}), metadata });
const child = (s, title) => { const c = make({ parentID: s.info.id, title, agent: "general", permissions: s.info.permissions, model: { id: "gpt-5-mini", providerID: "openai" } }); s.kid = c.info.id; return c; };
const delegate = async (s, m, o = {}) => {
  const input = { agent: "general", description: "Look around", prompt: o.words ?? "Say CHILD_OK", ...(o.background ? { background: true } : {}), ...(o.session ? { sessionID: o.session } : {}) }; let c;
  await tool(s, m, "subagent", input, null, async (progress) => {
    if (o.broken) return { error: "No such agent: general" };
    c = o.session ? load(o.session) : child(s, "Look around"); const metadata = { sessionID: c.info.id, status: "running" }; progress(metadata); await sleep(60); enqueue(c, "user", { text: input.prompt });
    const over = async () => { while (!c.ended) await sleep(20); const e = c.ended; c.ended = null; return { state: e, text: `<subagent id="${c.info.id}" state="${e}">\n${c.last ?? ""}\n</subagent>` }; };
    if (o.background) { over().then((r) => report(s, r.text, { source: "subagent", childID: c.info.id, state: r.state, description: "Look around" }, "Look around")); return { output: `The subagent is working in the background (sessionID: ${c.info.id}).`, metadata }; }
    const r = await over(); if (r.state === "cancelled") return { error: "Subagent cancelled", aborted: true, metadata }; if (r.state === "error") return { error: "Subagent failed", metadata }; return { output: r.text, metadata: { sessionID: c.info.id, status: "completed" } }; });
};
const shell = async (s, m, command, ms, exit = 0, quiet = false) => tool(s, m, "shell", { command, background: true, description: "Waits" }, null, async () => {
  const h = { id: id("sh"), status: "running", command, cwd: at.directory, shell: "/bin/bash", file: join(store, "out"), metadata: { sessionID: s.info.id }, time: { started: now() } }; shells.set(h.id, { h, out: "started\n" }); emit("shell.created", { info: h });
  (async () => { await sleep(ms); const x = shells.get(h.id); if (!x) return; x.out += "finished\n"; Object.assign(h, { status: "exited", exit, time: { ...h.time, completed: now() } }); emit("shell.exited", { id: h.id, exit, status: "exited" }); if (!quiet) report(s, `Shell ${h.id} finished.`, { source: "shell", shellID: h.id, state: exit ? "error" : "completed" }, command); })();
  return { output: `The command is running in the background (shellID: ${h.id}).`, metadata: { shellID: h.id } }; });
const form = (s, m, t, fields) => new Promise((r) => { const v = { id: id("frm"), sessionID: s.info.id, title: "Questions", metadata: { kind: "question", tool: { messageID: m.id, id: t } }, fields }; waiting.set(v.id, { r, v, kind: "form" }); emit("form.created", { form: v }); });
const servers = {};
const scripts = [
  // A script that calls T3's own tools: Code Mode names those calls without their answers. `recall back` also returns the message.
  [/^recall/, async (s, m) => { const { t3tool } = await import("./t3-tool.mjs"), name = Object.keys(servers).filter((k) => k.startsWith("t3-code")).at(-1), calls = [["send_to_user", { message: "**Shown** early" }], ["html_render", { html: "<!doctype html><html><head><title>P</title></head><body><p>page</p></body></html>", title: "Page", height: 200 }], ["send_to_user", { message: "Second" }]], toolCalls = [], said = [];
    for (const [tool, input] of calls) { said.push(await t3tool(servers[name], tool, input)); toolCalls.push({ tool: `${name}.${tool}`, status: "completed", input }); }
    await tool(s, m, "execute", { code: "await x()" }, { output: s.said.includes("back") ? JSON.stringify(said[0]) : "Done.", metadata: { toolCalls } }); await words(s, m, "Recalled."); }],
  [/^slow/, async (s, m) => { await words(s, m, "Working on it."); s.slow = true; while (s.slow && !s.aborted) { await sleep(30); if (s.inbox.length) deliver(s); } if (!s.aborted) await words(s, m, " Steered."); }],
  [/^late/, async (s, m) => { await sleep(700); await words(s, m, "Late."); }],
  [/think/, async (s, m) => { await words(s, m, "Let me think about it.", "reasoning"); await words(s, m, "Thought."); }],
  [/^tool|run it/, async (s, m) => { await words(s, m, "Running it."); await tool(s, m, "shell", { command: "echo hi", description: "Says hi" }, { output: "hi\n", metadata: { exit: 0, shellID: id("sh") } }, async (_, t) => { if (!(await allowed(s, m, t, "shell", ["echo hi"], ["echo *"]))) return { error: "The user rejected permission to use this specific tool call." }; }); await words(s, m, "Done."); }],
  [/^twice/, async (s, m) => { for (const x of ["one", "two"]) await tool(s, m, "shell", { command: `echo ${x}` }, { output: x, metadata: { exit: 0 } }, async (_, t) => { if (!(await allowed(s, m, t, "shell", [`echo ${x}`], ["echo *"]))) return { error: "rejected" }; }); await words(s, m, "Twice."); }],
  [/badcmd/, async (s, m) => { await tool(s, m, "shell", { command: "false" }, { output: "no\n", metadata: { exit: 1 } }); await tool(s, m, "shell", { command: "nope" }, { error: "Tool execution interrupted", aborted: true }); await tool(s, m, "read", { path: "/none" }, { error: "File not found: /none" }); await words(s, m, "Failed."); }],
  [/^edit/, async (s, m) => { const f = join(at.directory, "opencode.txt"), text = s.said; await tool(s, m, "edit", { path: f, oldString: "", newString: text }, { output: "Edit applied successfully.", metadata: { files: [{ file: f, patch: `--- ${f}\n+++ ${f}\n@@ -1 +1 @@\n-old\n+${text}\n`, additions: 1, deletions: 1, status: "modified" }] } }, async (_, t) => { if (!(await allowed(s, m, t, "edit", ["opencode.txt"], ["*"]))) return { error: "The user rejected permission to use this specific tool call." }; writeFileSync(f, text + "\n"); }); await tool(s, m, "write", { path: f + "2", content: "a\nb\n" }, { output: "Wrote file successfully.", metadata: { path: f + "2", existed: false } }); await tool(s, m, "patch", { patchText: "*** Begin Patch\n*** Add File: c.txt\n+c\n*** End Patch" }, { output: "Success. Updated the following files:\nA c.txt", metadata: { files: [{ file: "c.txt", patch: "--- c.txt\n+++ c.txt\n@@ -0,0 +1 @@\n+c\n", additions: 1, deletions: 0, status: "added" }] } }); await words(s, m, "Edited."); }],
  [/^look/, async (s, m) => { const d = at.directory;
    await tool(s, m, "read", { path: join(d, "a.txt"), offset: 1, limit: 20 }, { output: "1: one\n2: two", metadata: { truncated: false } });
    await tool(s, m, "glob", { pattern: "**/*.txt", path: d }, { output: `${join(d, "a.txt")}\n${join(d, "b.txt")}`, metadata: { count: 2, truncated: false } });
    await tool(s, m, "grep", { pattern: "one", path: d, include: "*.txt" }, { output: `Found 2 matches\n${join(d, "a.txt")}:\n  Line 1: one\n  Line 4: one more\n`, metadata: { matches: 2, truncated: false } });
    await tool(s, m, "webfetch", { url: "https://example.invalid/x", format: "markdown" }, { output: "# Page" }); await tool(s, m, "websearch", { query: "blood lang" }, { output: "Results: none" });
    await tool(s, m, "skill", { id: "tidy" }, { output: "Be tidy.", metadata: { name: "tidy", dir: d } });
    await tool(s, m, "docs_look_up", { q: 1 }, { output: "found", files: [{ type: "file", uri: "data:image/png;base64,iVBORw0KGgo=", mime: "image/png" }] });
    await tool(s, m, "custom", { x: [1, 2] }, { output: "ok" }); await words(s, m, "Looked."); }],
  [/^todo/, async (s, m) => { const t = (a, b) => [{ content: "First", status: a }, { content: " ", status: b }, { content: "Gone", status: "cancelled" }]; for (const x of [t("in_progress", "pending"), t("completed", "in_progress"), t("completed", "completed")]) { await tool(s, m, "todowrite", { todos: x }, { output: JSON.stringify(x), metadata: { todos: x } }); await sleep(20); } await words(s, m, "Planned."); }],
  [/^ask odd/, async (s, m) => { await tool(s, m, "question", { questions: [] }, { output: "ok" }, async (_, t) => { const got = await form(s, m, t, [{ key: "n", type: "number", title: "How many?" }]); if (got === null) return { error: "The user dismissed this question" }; }); await words(s, m, "Asked."); }],
  [/^ask/, async (s, m) => { let got; const fields = [{ key: "q0", title: "Which one?", description: "Which one do you want?", type: "string", options: [{ value: "A", label: "A", description: "the first" }, { value: "B", label: "B" }], custom: true }, { key: "q1", title: "More Things", type: "multiselect", options: [{ value: "C", label: "C", description: "c" }], minItems: 1 }]; await tool(s, m, "question", { questions: [] }, { output: "ok" }, async (_, t) => { got = await form(s, m, t, fields); if (got === null) return { error: "The user dismissed this question" }; }); await words(s, m, `You picked ${JSON.stringify(got)}.`); }],
  [/^delegate again/, async (s, m) => { await delegate(s, m, { session: s.kid }); await words(s, m, "PARENT_OK"); }],
  [/^delegate ask/, async (s, m) => { await delegate(s, m, { words: "tool please" }); await words(s, m, "PARENT_OK"); }],
  [/^delegate fail/, async (s, m) => { await delegate(s, m, { words: "fail please" }); await words(s, m, "PARENT_OK"); }],
  [/^delegate slow/, async (s, m) => { await delegate(s, m, { words: "slow one" }); await words(s, m, "PARENT_OK"); }],
  [/^delegate broken/, async (s, m) => { await delegate(s, m, { broken: true }); await words(s, m, "PARENT_OK"); }],
  [/^delegate/, async (s, m) => { await delegate(s, m); await words(s, m, "PARENT_OK"); }],
  [/^nested/, async (s, m) => { await delegate(s, m, { words: "delegate it" }); await words(s, m, "ROOT_OK"); }],
  [/^background ask/, async (s, m) => { await delegate(s, m, { background: true, words: "nap then tool" }); await words(s, m, "Left it running."); }],
  [/^background/, async (s, m) => { await delegate(s, m, { background: true, words: "nap" }); await words(s, m, "Left it running."); }],
  [/^hang/, async (s, m) => { await delegate(s, m, { background: true, words: "slow one" }); await words(s, m, "Left it running."); }],
  [/^nap then/, async (s, m) => { await sleep(900); await tool(s, m, "shell", { command: "echo kid" }, { output: "kid", metadata: { exit: 0 } }, async (_, t) => { if (!(await allowed(s, m, t, "shell", ["echo kid"]))) return { error: "rejected" }; }); await words(s, m, "CHILD_OK"); }],
  [/^nap/, async (s, m) => { await sleep(900); await words(s, m, "CHILD_OK"); }],
  [/^shell fail/, async (s, m) => { await shell(s, m, "sleep 1; false", 900, 1); await words(s, m, "Left a shell."); }],
  [/^shell quiet/, async (s, m) => { await shell(s, m, "sleep 1", 900, 0, true); await words(s, m, "Left a shell."); }],
  [/^shell long/, async (s, m) => { await shell(s, m, "sleep 600", 600_000); await words(s, m, "Left a shell."); }],
  [/^shell/, async (s, m) => { await shell(s, m, "sleep 1", 900); await words(s, m, "Left a shell."); }],
  [/^script/, async (s, m) => { const j = id("job"); jobs.set(j, { id: j, sessionID: s.info.id, status: "running", kind: "codemode" }); await tool(s, m, "execute", { code: "await x()" }, { output: "Running in the background.", metadata: { jobID: j, background: true } }); await words(s, m, "Left a script."); (async () => { await sleep(900); if (!jobs.delete(j)) return; report(s, "The script finished.", { source: "codemode", jobID: j, state: "completed" }); })(); }],
  [/^image/, async (s, m) => { const j = id("job"), p = join(store, "pic"); writeFileSync(`${p}.png`, Buffer.from("iVBORw0KGgo=", "base64")); jobs.set(j, { id: j, sessionID: s.info.id, status: "running", kind: "image", path: p, model: "image-1" }); await tool(s, m, "experimental_image_generate", { prompt: "a cat" }, { output: "Generating.", metadata: { jobID: j, path: p, model: "image-1" } }); await words(s, m, "Left an image."); (async () => { await sleep(900); jobs.get(j).status = "completed"; report(s, `Saved image: ${p}.png (image-1).`, { source: "experimental_image_generate", jobID: j, state: "completed" }); })(); }],
  [/^retry/, async (s, m) => { say(s, "retry.scheduled", { assistantMessageID: m.id, attempt: 2, at: now() + 400, error: { type: "provider.server", message: "Overloaded", status: 529 } }); await sleep(300); await words(s, m, "Got through."); }],
  [/^gave up/, async (s, m) => { say(s, "retry.scheduled", { assistantMessageID: m.id, attempt: 3, at: now() + 400, error: { type: "provider.server", message: "Overloaded", status: 529 } }); await sleep(100); throw { type: "provider.server", message: "Overloaded", status: 529 }; }],
  [/^fail/, async () => { throw { type: "provider.server", message: "Upstream is down (key sk-abcdefghijklmnop1234)", status: 500 }; }],
  [/^limit/, async () => { throw { type: "provider.rate-limit", message: "<none>", status: 429, response: { body: "<title>Too  Many</title>" } }; }],
  [/^quota/, async () => { throw { type: "provider.unknown", message: "You've hit your session limit · Resets at 2027-01-01T10:00:00.000Z." }; }],
  [/^squeeze/, async (s, m) => { await words(s, m, "Squeezing."); await compaction(s, "auto"); await words(s, m, "Squeezed."); }],
  [/^switch/, async (s, m) => { s.info.model = { id: "gpt-5-mini", providerID: "openai", variant: "high" }; say(s, "model.selected", { model: s.info.model }); await words(s, m, "Switched."); }],
  [/^steps/, async (s, m) => { await words(s, m, "One."); step(s, m); m = assistant(s); await words(s, m, "Two."); s.m = m; }],
  [/^crash/, async (s, m) => { await words(s, m, "Oh no"); process.exit(7); }],
  [/^drop/, async (s, m) => { await words(s, m, "Bye"); for (const x of streams) x.destroy(); await sleep(400); await words(s, m, "Still here."); }],
  [/^cut long/, async (s, m) => { await words(s, m, "Cut"); for (const x of streams) x.destroy(); await sleep(4500); await words(s, m, "Back."); }],
  [/^goal/, async (s, m) => { goal(s, { objective: "Tests pass", status: "active", rounds: 0 }); await words(s, m, "Round one."); step(s, m); s.more = async () => { await sleep(400); const k = assistant(s); await words(s, k, "Round two."); step(s, k); goal(s, { objective: "Tests pass", status: "complete", rounds: 1, reason: "All green" }); }; }],
  [/^outside/, async (s, m) => { await words(s, m, "Fine."); setTimeout(() => enqueue(s, "user", { text: "hello from the terminal" }), 700); }],
  [/./, async (s, m) => words(s, m, `You said: ${s.said}`)],
];
const goal = (s, g) => { s.goal = g; emit("rpc.opencode.goal.changed", { sessionID: s.info.id, goal: g }); };
const compaction = async (s, reason) => { say(s, "compaction.started", { reason, recent: "" }); await sleep(100); say(s, "compaction.delta", { text: "Short." }); say(s, "compaction.ended", { reason, model: s.info.model, text: "Short.", recent: "" }); };
const idle = (s, outcome) => { s.messages.push({ id: id("msg"), time: { created: now() }, type: "idle", outcome }); s.busy = false; save(s); };
const run = async (s, first) => {
  s.busy = true; s.aborted = false; s.ended = null; say(s, "execution.started");
  try {
    if (first) await first(); else {
      await sleep(Number(env.FAKE_OPENCODE_LAG ?? 10)); deliver(s); const last = s.messages.at(-1), m = assistant(s); s.m = m; const text = last.type === "user" ? s.said : "";
      if (last.type === "synthetic") await words(s, m, `Noted: ${last.text.replace(/<[^>]*>|\(?sh_\w+\)?/g, "").trim()}`); else await scripts.find(([r]) => r.test(text.trim()))[1](s, m);
      while (s.inbox.length && !s.aborted) { deliver(s); await words(s, s.m, " Got it."); }
      if (s.aborted) throw { type: "aborted" }; if (!s.more) step(s, s.m);
    }
    if (s.aborted) throw { type: "aborted" };
    s.last = s.messages.filter((m) => m.type === "assistant").at(-1)?.content.filter((c) => c.type === "text").at(-1)?.text; idle(s, "succeeded"); say(s, "execution.succeeded"); s.ended = "completed";
    if (s.more) { const more = s.more; s.more = null; setTimeout(() => run(s, more), 300); }
  } catch (e) {
    if (e instanceof Error) console.error(e); s.last = "";
    if (e.type === "aborted") { idle(s, "interrupted"); say(s, "execution.interrupted", { reason: "user" }); s.ended = "cancelled"; } else { idle(s, "failed"); say(s, "execution.failed", { error: e instanceof Error ? { type: "unknown", message: String(e) } : e }); s.ended = "error"; }
  }
  if (s.inbox.length) run(s);
};
const interrupt = (s) => { if (!s.busy) return false; s.aborted = true; for (const [k, w] of waiting) if (w.v.sessionID === s.info.id) { waiting.delete(k); w.r(w.kind === "form" ? null : "reject"); if (w.kind === "form") emit("form.cancelled", { id: k, sessionID: s.info.id }); else emit("permission.replied", { sessionID: s.info.id, requestID: k, reply: "reject" }); } for (const c of live.values()) if (c.info.parentID === s.info.id && c.busy && s.m?.content.some((p) => p.name === "subagent" && p.state.status === "running")) interrupt(c); return true; };
const model = (mid, name, limit, variants) => ({ id: mid, modelID: mid, providerID: "openai", name, package: "@opencode/ai/providers/openai", settings: {}, capabilities: { tools: true, input: ["text", "image"], output: ["text"] }, variants: variants.map((v) => ({ id: v, settings: {} })), time: { released: 1790121600000 }, cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], status: "active", enabled: true, limit });
const allow = (action, resource, effect) => ({ action, resource, effect }), agent = (k, mode, permissions) => ({ id: k, name: k, request: { settings: {}, headers: {}, body: {} }, description: k, mode, hidden: false, permissions });
const lists = {
  model: () => [model("gpt-5", "GPT-5", { context: 200000, output: 32000 }, ["low", "high"]), model("gpt-5-mini", "GPT-5 mini", { context: 100000, input: 90000, output: 8000 }, [])],
  agent: () => [agent("build", "primary", [allow("*", "*", "allow"), allow("external_directory", "/tmp/opencode/*", "allow"), allow("edit", "*.md", "allow")]), agent("plan", "primary", [allow("edit", "plans/*", "allow")]), agent("general", "subagent", [])],
  command: () => [{ name: "review", description: "Reviews" }, { name: "quick", description: "Runs nothing" }, { name: "goal", description: "Sets a goal" }, { name: "broken", description: "Fails" }], skill: () => [{ id: "tidy", name: "tidy", description: "Tidies", path: "/tidy.md", content: "Be tidy." }],
  provider: () => [{ id: "openai", name: "OpenAI", activation: "enabled", package: "@opencode/ai/providers/openai", settings: {}, headers: {}, body: {} }], integration: () => [],
};
const commands = {
  review: async (s, text) => { const v = enqueue(s, "user", { text: `Review ${text}` }); while (s.busy) await sleep(20); return v; }, quick: async () => {},
  goal: async (s, text) => { if (text === "pause") return goal(s, { ...s.goal, status: "paused" }); if (text === "clear") { if (!s.goal) throw { _tag: "CommandExecutionError", command: "goal", message: "No goal is set." }; return goal(s, null); } enqueue(s, "user", { text: `goal ${text}` }); while (s.busy) await sleep(20); },
  broken: async () => { throw { _tag: "CommandExecutionError", command: "broken", message: "Template is broken" }; },
};
const gone = (tag, o) => { throw { code: 404, _tag: tag, message: tag, ...o }; };
const found = (s) => load(s) ?? gone("SessionNotFoundError", { sessionID: s, message: `Session not found: ${s}` });
const answer = async (method, parts, body, url, req) => {
  const [a, b, c, d, e] = parts, query = url.searchParams, key = `${method} ${a}`;
  if (key === "GET info") return { version, pid: process.pid, urls: [`http://${req.headers.host}`], paths: { tmp: "/tmp/opencode" }, ...(env.FAKE_OPENCODE_HEALTH ? JSON.parse(env.FAKE_OPENCODE_HEALTH) : {}) };
  if (a === "shell") { if (!b) return { location: at, data: [...shells.values()].map((x) => x.h).filter((h) => h.status === "running") }; const x = shells.get(b) ?? gone("ShellNotFoundError", { id: b }); if (c === "output") { const from = Number(query.get("cursor") ?? 0); return { location: at, data: { output: x.out.slice(from), cursor: x.out.length, size: x.out.length, truncated: false } }; } if (method === "DELETE") { shells.delete(b); emit("shell.deleted", { id: b }); return; } return { location: at, data: x.h }; }
  if (key === "GET model" && b === "default") return { location: at, data: lists.model()[0] };
  if (method === "GET" && lists[a] && !b) return { location: at, data: lists[a]() };
  if (a === "rpc") { const s = found(body.input?.sessionID ?? body.sessionID); return { location: at, output: s.goal }; }
  if (a === "experimental" && b === "mcp") { if (body?.config) { delete servers[c]; servers[c] = body.config; if (c === "t3-code") try { writeFileSync(`${process.env.HOME}/../agent.${new URL(body.config.url).port}.json`, JSON.stringify(body.config)); } catch {} } return; }
  if (a === "experimental" && b === "job") { if (d === "cancel") { jobs.delete(c); return; } const kind = query.get("kind"), s = query.get("sessionID"); return { data: kind === "shell" ? [...shells.values()].filter((x) => x.h.status === "running" && x.h.metadata.sessionID === s).map((x) => ({ id: x.h.id, sessionID: s, kind, status: "running", shellID: x.h.id, command: x.h.command })) : [...jobs.values()].filter((j) => j.kind === kind && j.sessionID === s && (!query.get("status") || j.status === query.get("status"))) }; }
  if (a === "experimental" && b === "session") { found(c).instructions = body.value; return; }
  if (key === "POST session" && !b) { if (/refuse/.test(body.model?.id)) throw { code: 400, _tag: "InvalidRequestError", message: "No such model", kind: "Body" }; return { data: make({ ...body, location: at, model: body.model ?? gpt, title: "New session" }).info }; }
  if (key === "GET session" && b === "active") return { data: Object.fromEntries([...live].filter(([, s]) => s.busy).map(([k]) => [k, { type: "running" }])) };
  const s = found(b);
  switch (`${method} ${[c, d === undefined || /^(msg|per|frm)_/.test(d) ? undefined : d, e].filter(Boolean).join("/")}`) {
    case "GET ": return { data: s.info };
    case "PATCH ": Object.assign(s.info, body); save(s); return;
    case "GET message": { if (d) return { data: s.messages.find((m) => m.id === d) ?? gone("MessageNotFoundError", { sessionID: b, messageID: d }) }; const o = query.get("cursor") ? JSON.parse(Buffer.from(query.get("cursor"), "base64url")) : { order: query.get("order") ?? "asc", from: null }, limit = Number(query.get("limit") ?? 50); let list = s.messages.filter((m) => !query.get("type") || m.type === query.get("type")); if (o.order === "desc") list = list.toReversed(); if (o.from) { const k = list.findIndex((m) => m.id === o.from); list = list.slice(k + 1); } const data = list.slice(0, limit), cur = (order, m) => Buffer.from(JSON.stringify({ order, from: m.id })).toString("base64url"); return { data, cursor: { ...(data.length ? { previous: cur(o.order === "desc" ? "asc" : "desc", data[0]) } : {}), ...(list.length > limit ? { next: cur(o.order, data.at(-1)) } : {}) } }; }
    case "POST prompt": if (/^refuse/.test(body.text)) throw { code: 400, _tag: "InvalidRequestError", message: "No such model", kind: "Body" }; if (/^vanish/.test(body.text)) gone("SessionNotFoundError", { sessionID: b }); return { data: enqueue(s, "user", { text: body.text }, body) };
    case "POST synthetic": return { data: enqueue(s, "synthetic", { text: body.text }, { ...body, resume: false }) };
    case "POST command": { const k = body.command ?? body.name; if (!commands[k]) gone("CommandNotFoundError", { command: k }); await commands[k](s, body.text ?? body.arguments ?? ""); return; }
    case "POST compact": { const v = { id: body.id ?? id("msg"), sessionID: b, time: { created: now() }, type: "compaction", payload: {}, delivery: "steer" }; say(s, "inbox.enqueued", { inboxID: v.id, item: { type: "compaction", payload: {}, delivery: "steer" } }); run(s, async () => { say(s, "inbox.delivered", { inboxID: v.id }); await compaction(s, "manual"); }); return { data: v }; }
    case "POST interrupt": return { interrupted: interrupt(s) };
    case "POST background": s.slow = false; return;
    case "POST model": s.info.model = body.model; save(s); say(s, "model.selected", { model: body.model }); return;
    case "POST agent": s.info.agent = body.agent; save(s); return;
    case "POST move": s.info.location = body.location ?? { directory: body.directory }; save(s); return;
    case "POST fork": { const k = body.before ? s.messages.findIndex((x) => x.id === body.before) : s.messages.length, f = make({ title: `${s.info.title} (fork #1)`, permissions: s.info.permissions, model: s.info.model }, { quiet: true }); f.messages = structuredClone(s.messages.slice(0, k)); save(f); return { data: { ...f.info, fork: { sessionID: b, boundary: { type: "before", messageID: body.before ?? s.messages.at(-1)?.id ?? id("msg") } } } }; }
    case "POST revert/stage": s.revert = body.messageID; return { data: { messageID: body.messageID, files: [] } };
    case "POST revert/commit": s.messages = s.messages.slice(0, s.messages.findIndex((x) => x.id === s.revert)); s.revert = null; save(s); return;
    case "DELETE revert": s.revert = null; run(s, async () => {}); return;
    case "DELETE inbox": { const k = s.inbox.findIndex((x) => x.id === d); if (k >= 0) { s.inbox.splice(k, 1); say(s, "inbox.cancelled", { inboxID: d }); } return; }
    case "GET permission": case "GET form": return { data: [...waiting.values()].filter((w) => w.kind === c && w.v.sessionID === b).map((w) => w.v) };
    case "POST permission/reply": { const w = waiting.get(d) ?? gone("PermissionNotFoundError", { requestID: d }); waiting.delete(d); emit("permission.replied", { sessionID: b, requestID: d, reply: body.decision }); w.r(body.decision); return; }
    case "POST form/reply": { const w = waiting.get(d) ?? gone("FormNotFoundError", { id: d }); waiting.delete(d); emit("form.replied", { id: d, sessionID: b, answer: body.answer }); w.r(body.answer); return; }
    case "DELETE form": { const w = waiting.get(d) ?? gone("FormNotFoundError", { id: d }); waiting.delete(d); emit("form.cancelled", { id: d, sessionID: b }); w.r(null); return; }
    default: throw { code: 404, _tag: "NotFound", message: `No route ${method} ${url.pathname}` };
  }
};
if (env.FAKE_LOG) writeFileSync(env.FAKE_LOG, `START ${env.OPENCODE_CONFIG_CONTENT}\n`, { flag: "a" });
createServer((req, res) => {
  const url = new URL(req.url, "http://x"), chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", async () => {
    const reply = (code, v) => { if (v === undefined) { res.writeHead(204); return res.end(); } res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
    if (auth && req.headers.authorization !== auth) return reply(401, { _tag: "UnauthorizedError", message: "Unauthorized" });
    const body = Object.fromEntries(Object.entries(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}).filter(([, v]) => v !== null)), path = url.pathname;
    if (env.FAKE_LOG) writeFileSync(env.FAKE_LOG, `${req.method} ${req.url} ${JSON.stringify(body)}\n`, { flag: "a" });
    if (path === "/api/event") { res.writeHead(200, { "content-type": "text/event-stream" }); streams.add(res); res.on("close", () => streams.delete(res)); res.write(`data: ${JSON.stringify({ id: id("evt"), type: "server.connected", data: {} })}\n\n`); return; }
    try { reply(200, await answer(req.method, path.split("/").slice(2).map(decodeURIComponent), body, url, req)); }
    catch (e) { if (e instanceof Error) console.error(e); const { code = 500, ...rest } = e instanceof Error ? { message: String(e) } : e; if (env.FAKE_LOG) writeFileSync(env.FAKE_LOG, `  -> ${code} ${JSON.stringify(rest)}\n`, { flag: "a" }); reply(code, rest); }
  });
}).listen(Number(arg("port") ?? 4096), arg("hostname") ?? "127.0.0.1", function () { console.log(`opencode server listening on http://127.0.0.1:${this.address().port}`); });
setInterval(() => { for (const s of streams) s.write(": ping\n\n"); }, 10_000).unref(); process.on("SIGTERM", () => process.exit(0));
