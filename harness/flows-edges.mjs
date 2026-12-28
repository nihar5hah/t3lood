// What the other scripts of this part leave out: narrow sessions, wrong shapes, two clients at once, sizes, races, a
// restart under an open card.   ONLY=access,secrets,feedback,workflows,guests node harness/flows-edges.mjs diff|orig|blood
// Run `workflows` a minute after the last time: a hook starts sixty runs a minute.
import { both, sleep, until, world } from "./flows.mjs"; import { connect, labs } from "./t3.mjs"; import { spawnSync } from "node:child_process"; import { randomUUID } from "node:crypto"; import { readFileSync, statSync } from "node:fs"; import { fileURLToPath } from "node:url"; import http from "node:http";
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
// The words of a payload's decode error are the original's schema library's; that it is one is what counts.
const died = (x) => JSON.parse(JSON.stringify(x ?? null).replace(/"_tag":"Die","defect":"(?:[^"\\]|\\.)*"/g, '"_tag":"Die"'));
const narrow = async (w, scopes) => { const h = { cookie: w.s.cookie, "content-type": "application/json" };
  const p = await (await fetch(w.base + "/api/auth/pairing-token", { method: "POST", headers: h, body: JSON.stringify({ scopes }) })).json();
  const r = await fetch(w.base + "/api/auth/browser-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: p.credential }) });
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const ws = new WebSocket(`${w.base.replace("http", "ws")}/ws?orchestrationProtocol=2&clientSurface=web`, { headers: { cookie } }); await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let n = 0; const wait = new Map(); ws.onmessage = (e) => { for (const m of [JSON.parse(e.data)].flat()) if (m._tag === "Exit") wait.get(m.requestId)?.(m.exit); else if (m._tag === "Chunk") wait.get(m.requestId)?.({ stream: true }); };
  return { call: (tag, payload) => Promise.race([new Promise((ok) => { const id = n++; wait.set(id, ok); ws.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] })); }), sleep(5000).then(() => "TIMEOUT")]), close: () => ws.close() }; };
const SRC = `const v = Schema.String, log = T3.store.entry("edge/log", Schema.Array(Schema.String));
const note = (x) => log.update((was) => [...(Option.isSome(was) ? was.value : []), x]);
T3.workflow("solo", { version: 1, payload: Schema.Struct({ id: v }), concurrency: 1, onEnd: (p, e) => note("end " + p.id + " " + e.outcome) }, (p) => Effect.gen(function* () { yield* T3.step("in", { returns: Schema.Void }, note("in " + p.id)); const r = yield* T3.wait("done", { returns: v }); if (r === "fail") yield* T3.step("boom", { returns: Schema.Void }, Effect.die(new Error("dead"))); return r; }));
T3.workflow("race", { version: 1, payload: Schema.Struct({ id: v }) }, (p) => T3.wait("one", { returns: v, channel: "race-" + p.id }));
T3.workflow("same", { version: 1, payload: Schema.Struct({}), resumeAfter: [] }, () => Effect.gen(function* () { yield* T3.step("a", { returns: v }, Effect.succeed("1")); yield* T3.step("a", { returns: v }, Effect.succeed("2")); }));
T3.workflow("big", { version: 1, payload: Schema.Struct({ n: Schema.Number }), returns: v }, (p) => Effect.gen(function* () { const s = "é🎉x".repeat(p.n); yield* T3.step("make", { returns: v }, Effect.succeed(s)); return s; }));
T3.workflow("asker", { version: 1, payload: Schema.Struct({ t: v }) }, (p) => Effect.gen(function* () { const a = yield* T3.ask("which", { kind: "k", title: p.t, choices: [{ value: "a", description: "first" }, { value: "b", requireReason: true }], data: { deep: [1, null, "é"] } }); return Option.isSome(a) ? { choice: a.value.choice, reason: a.value.reason ?? null, by: typeof a.value.answeredBy } : null; }));
T3.workflow("top", { version: 1, payload: Schema.Struct({}) }, () => T3.invoke("child", { ...kid }, { id: "c" }));
const kid = T3.workflow("kidwait", { version: 1, payload: Schema.Struct({ id: v }), returns: v }, () => T3.wait("never", { returns: v }));
T3.workflow("agents", { version: 1, payload: Schema.Struct({ project: v }) }, (p) => Effect.gen(function* () { const m = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }; return yield* Effect.all([Effect.result(T3.agent("quick", { project: p.project, brief: "say é done", model: m })), Effect.result(T3.agent("slow", { project: p.project, brief: "long", model: m, timeout: "4 seconds" }))], { concurrency: 2 }).pipe(Effect.map((r) => r.map((x) => x._tag))); }));
T3.workflow("hooked", { version: 1, payload: Schema.Any, triggers: [T3.webhook("h")] }, (p) => Effect.succeed(p));
T3.workflow("spin", { version: 1, payload: Schema.Struct({}), resumeAfter: [] }, () => T3.step("late", { returns: v }, Effect.never));
`;
const parts = {
  async access(w, say) {
  // scopes
  for (const scopes of [["orchestration:read"], ["orchestration:operate"], ["access:write"], ["access:read"], ["providers:manage"], ["orchestration:read", "access:write"], ["terminal:operate"]]) {
    const n = await narrow(w, scopes).catch((e) => (say("narrow " + scopes, String(e)), null)); if (!n) continue;
    for (const [tag, p] of [["guestShare.create", { threadId: "nope" }], ["workflows.get", { runId: "nope" }], ["workflows.about", { subject: "nope" }], ["workflows.counts", {}], ["workflows.subscribe", {}], ["workflows.cancel", { runId: "nope" }], ["workflows.resume", { runId: "nope" }], ["workflows.answer", { runId: "nope", name: "x", choice: "y" }], ["workflows.getDefinition", { name: "nope" }], ["workflows.saveDefinition", { name: "zz", source: "" }], ["workflows.deleteDefinition", { name: "nope" }], ["secrets.answerRequest", { threadId: "nope", turnItemId: "n", answer: { type: "decline" } }], ["secrets.answerRequest", { threadId: "nope", turnItemId: "n", answer: { type: "reference", reference: { provider: "vault", reference: "x" } } }], ["secrets.storePasted", { threadId: "nope", value: "x" }], ["secrets.storePasted", { threadId: "nope", reference: { provider: "vault", reference: "x" } }], ["agentFeedback.answerRequest", { threadId: "nope", turnItemId: "x", answer: "decline" }]]) say(`${scopes} ${tag}`, await n.call(tag, p));
    n.close();
  }
  },
  async secrets(w, say) {
  const a = await w.agent("long"), t = a.thread;
  const pending = () => until("a card", () => w.items(t, "secret_request").find((i) => i.secretStatus === "pending"));
  const ans = (id, answer, more = {}) => w.call("secrets.answerRequest", { threadId: t, turnItemId: id, answer, ...more }, 3000);
  // wrong shapes
  const r = a.tool("request_secret", { label: "L", reason: "R", clientRequestId: "shape" }); const c = await pending();
  for (const x of [null, "x", {}, { type: "nope" }, { type: "save" }, { type: "save", secret: 3 }, { type: "save", secret: "  " }, { type: "save", secret: null }, { type: "save", values: { a: "" } }, { type: "save", values: { a: 1 } }, { type: "save", values: [] }, { type: "reference" }, { type: "reference", reference: { provider: "", reference: "x" } }, { type: "reference", reference: { provider: "a b", reference: "x" } }, { type: "reference", reference: { provider: "a", reference: " \n" } }]) say(`shape ${JSON.stringify(x)}`, await ans(c.id, x));
  for (const m of [{ threadId: 3 }, { threadId: "  " }, { turnItemId: "" }, { turnItemId: null }, { turnItemId: undefined }]) say(`shape ${JSON.stringify(m)}`, await ans(c.id, { type: "decline" }, m));
  say("still", w.item(c.id).secretStatus);
  // two clients at once
  const s2 = await connect(process.env.LAB ?? "flows", w.which);
  const two = await Promise.all([ans(c.id, { type: "save", secret: "é 漢字 🎉 " + "x".repeat(20000) }), s2.call("secrets.answerRequest", { threadId: t, turnItemId: c.id, answer: { type: "save", secret: "second" } })]);
  say("two at once", two.map((x) => JSON.stringify(x)).sort()); say("result", await r);
  // ids with outer space
  const r3 = a.tool("request_secret", { label: "L3", reason: "R", delivery: "file" }); const c3 = await pending(); say("spaced ids", await w.call("secrets.answerRequest", { threadId: ` ${t} `, turnItemId: ` ${c3.id} `, answer: { type: "save", secret: "é 漢字 🎉" } }, 3000)); const f3 = await r3; say("file", [f3, f3.file && readFileSync(f3.file, "utf8")]);
  // steer
  const r4 = a.tool("request_secret", { label: "L4", reason: "R" }); const c4 = await pending(); await sleep(200);
  await w.cmd("message.dispatch", { threadId: t, messageId: randomUUID(), text: "steer now", attachments: [], dispatchMode: { type: "steer_active", targetRunId: w.runs(t).at(-1).id }, createdBy: "user", creationSource: "web" }).then((x) => say("steer", x._tag === "Success" ? "ok" : x));
  say("after steer", await Promise.race([r4, sleep(6000).then(() => "still waits")])); say("card", w.item(c4.id).secretStatus);
  await ans(c4.id, { type: "decline" });
  // pasted shapes
  for (const p of [{}, { value: 3 }, { value: null }, { value: "漢".repeat(4096) }, { value: "🎉".repeat(2049) }, { reference: { provider: "a b", reference: "x" } }, { value: "x", reference: { provider: "vault", reference: "x" } }]) { const x = await w.call("secrets.storePasted", { threadId: t, ...p }, 3000); say(`paste ${JSON.stringify(p).slice(0, 50)}`, x?.value ? [Object.keys(x.value), statSync(x.value.file).size] : x); }
  say("paste unknown thread", (await w.call("secrets.storePasted", { threadId: "nope", value: "x" }))._tag);
  for (const p of [{}, { threadId: 3 }, { threadId: "" }, { threadId: "  " }, { threadId: null }, { threadId: "nope" }]) say(`share ${JSON.stringify(p)}`, await w.call("guestShare.create", p, 3000));
  await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t).at(-1).id });
  say("fold", w.items(t).filter((i) => i.type === "secret_request").map((i) => [i.label, i.secretStatus, i.status]));
  },
  async feedback(w, say) {
  const s2 = await connect(process.env.LAB ?? "flows", w.which);
  const a = await w.agent("long"), t = a.thread;
  const f = await a.tool("t3_feedback", { kind: "bug", subject: "tool", expected: "e é 🎉 /Users/me/x.txt", actual: "a ".repeat(100) + "token=abcdef0123456789abcdef", userRequested: true, turns: 1, workaround: "none" }); say("feedback", f);
  for (const c of w.items(t, "feedback_request")) { const two = await Promise.all([w.call("agentFeedback.answerRequest", { threadId: t, turnItemId: c.id, answer: "send", includeConversation: true }), s2.call("agentFeedback.answerRequest", { threadId: t, turnItemId: c.id, answer: "send" })]); say("two answers", two.map((x) => JSON.stringify(x)).sort()); const i = w.item(c.id); say("card", { ...i, preview: { ...i.preview, trace: Object.keys(i.preview?.trace ?? {}) }, conversationTrace: !!i.conversationTrace }); say("again", await w.call("agentFeedback.answerRequest", { threadId: t, turnItemId: c.id, answer: "decline" })); }
  say("rows", w.rows("select * from agent_feedback where thread_id = ?", t).map((r) => ({ ...r, trace: Object.keys(JSON.parse(r.trace ?? "{}")) })));
  await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t).at(-1).id }); s2.close();
  },
  async workflows(w, say) {
  const s2 = await connect(process.env.LAB ?? "flows", w.which), k = randomUUID().slice(0, 8);
  const call = (t, p = {}) => w.call(`workflows.${t}`, p, 60000), get = async (id) => (await call("get", { runId: id })).value;
  const clean = (x) => JSON.parse(JSON.stringify(x ?? null, (n, v) => n === "threadId" && typeof v === "string" ? "T" : v).replaceAll(k, "KEY").replace(/KEY-[0-9a-f]{4}/g, "KEY-N").replace(/"seq":\d+/g, "\"seq\":1"));
  const cli = (...a) => { const r = spawnSync(here("t3cli.sh"), [process.env.LAB ?? "flows", w.which, "workflow", ...a], { encoding: "utf8", timeout: 40000, maxBuffer: 1e8 }); return r.status !== 0 ? { error: r.stderr.trim() || r.stdout.trim() } : (() => { try { return JSON.parse(r.stdout); } catch { return { text: r.stdout.trim() }; } })(); };
  const start = async (wf, input, key = `${k}-${randomUUID().slice(0, 4)}`) => { const r = cli("start", wf, "--json", "--key", key, "--input", JSON.stringify(input)); return r.run?.runId ?? r; };
  const signal = async (o, value) => { const r = cli("signal", ...(o.runId ? ["--run", o.runId, "--wait", o.wait] : ["--workflow", o.workflow, "--channel", o.channel]), ...(o.signalId ? ["--id", o.signalId] : []), JSON.stringify(value)); return r.delivery ?? (r.text ? (/Kept/.test(r.text) ? "buffered" : "delivered") : r); };
  const status = async (id) => (await get(id))?.run?.status, till = (id, ...s) => until(`${id} ${s}`, async () => s.includes(await status(id)), 30000);
  await w.tidy(); await w.call("server.updateSettings", { patch: { workflowsEnabled: true } });
  const store = (key) => { const r = w.rows("select value_json v from workflow_store where key = ?", key)[0]; return r && JSON.parse(r.v); };
  const saved = await call("saveDefinition", { name: "edge.ts", source: SRC.replace("{ ...kid }", "kid").replace(/^(T3.workflow\("top".*)\n(const kid.*)$/m, "$2\n$1") }); say("saved", saved);
  const seen = [[], []]; const st = [w.s.stream("workflows.subscribe", { changes: true }, (v) => seen[0].push(v)), s2.stream("workflows.subscribe", {}, (v) => seen[1].push(v))]; await until("lists", () => seen[0].length && seen[1].length);
  // one at a time, held until the cleanup is done
  const base = (store("edge/log") ?? []).length;
  const r1 = await start("solo", { id: "1" }); await until("in", async () => (await get(r1)).steps.some((x) => x.name === "done")); const r2 = await start("solo", { id: "2" }), r3 = await start("solo", { id: "3" }); await sleep(800);
  for (const r of [r1, r2, r3]) say("solo", clean(await get(r))); say("jump the queue", String((await signal({ runId: r2, wait: "@pool:solo" }, null)).error ?? "went in").replaceAll(r2, "R"));
  await call("cancel", { runId: r2, reason: "not this one" }); await till(r2, "cancelled"); say("signal", await signal({ runId: r1, wait: "done" }, "fail")); await till(r1, "paused"); say("paused gives its place", clean((await get(r1)).run)); await until("3 in", async () => (await get(r3)).steps.some((x) => x.name === "done")); say("resume queues", await call("resume", { runId: r1 })); await sleep(1200); say("resumed", clean(await get(r1))); await call("cancel", { runId: r1 }); say("3 done", await signal({ runId: r3, wait: "done" }, "ok")); await till(r3, "completed", "paused"); await sleep(800); say("log", (store("edge/log") ?? []).slice(base)); say("places", clean(w.rows("select * from workflow_pool_places")));
  // races on one channel, and one signal sent twice
  const rs = [await start("race", { id: k }), await start("race", { id: k }), await start("race", { id: k })]; for (const r of rs) await until("waits", async () => (await get(r)).steps.length); const sig = await Promise.all(["x", "y"].map((v) => signal({ workflow: "race", channel: `race-${k}`, signalId: `${k}-${v}` }, v))); say("signals", sig); await sleep(1000); say("woken", (await Promise.all(rs.map(status))).sort()); say("same again", await signal({ workflow: "race", channel: `race-${k}`, signalId: `${k}-x` }, "x")); say("bad value", String((await signal({ runId: (await Promise.all(rs.map(async (r) => [r, await status(r)]))).find((x) => x[1] === "waiting")[0], wait: "one" }, 3)).error).slice(0, 300)); await sleep(300);
  for (const r of rs) await call("cancel", { runId: r });
  const s = await start("same", {}); await till(s, "paused", "completed"); say("same", clean(await get(s))); say("resume", await call("resume", { runId: s })); await sleep(500); await till(s, "paused"); await call("cancel", { runId: s }); say("cancel twice", await call("cancel", { runId: s })); say("resume ended", JSON.stringify(await call("resume", { runId: s })).replaceAll(s, "R"));
  for (const n of [1, 700, 100000]) { const b = await start("big", { n }); await till(b, "completed"); const g = await get(b); say(`big ${n}`, [g.run.result.length, g.steps[0].result.length, g.steps[0].result.slice(-4)]); await sleep(200); const row = w.rows("select * from workflow_run_result_previews where run_id = ?", b)[0]; say("preview", row?.preview_json); }
  // a question, two clients at once
  const q = await start("asker", { t: "Pick é " + "long ".repeat(200) }); await until("question", async () => (await get(q)).questions.length); say("question", clean(await get(q)));
  for (const p of [{ choice: "zz" }, { choice: "b" }, { choice: "b", reason: "  " }, { choice: "" }, { name: "other", choice: "a" }]) say(`answer ${JSON.stringify(p)}`, JSON.stringify(await call("answer", { runId: q, name: "which", ...p })).replaceAll(q, "R"));
  const two = await Promise.all([call("answer", { runId: q, name: "which", choice: "a" }), s2.call("workflows.answer", { runId: q, name: "which", choice: "b", reason: "because é" })]); say("two answers", two.map((x) => JSON.stringify(x).replaceAll(q, "R")).sort()); await till(q, "completed"); say("asked", Object.keys((await get(q)).run.result)); say("again", JSON.stringify(await call("answer", { runId: q, name: "which", choice: "a" })).replaceAll(q, "R"));
  const top = await start("top", {}); await until("child", async () => (await get(top)).children?.length); say("top", clean(await get(top))); await call("cancel", { runId: top, reason: "é stop" }); await until("child gone", async () => (await get(top)).children[0].status === "cancelled"); say("top cancelled", clean(await get(top)));
  const ag = await start("agents", { project: `${labs}/${process.env.LAB ?? "flows"}/proj` }); await till(ag, "completed", "paused"); await sleep(500); const g = clean(await get(ag)); say("agents", { run: g.run, steps: g.steps.sort((x, y) => x.name < y.name ? -1 : 1) }); 
  const sp = await start("spin", {}); await sleep(500); await call("cancel", { runId: sp }); await till(sp, "cancelled"); say("spin", clean(await get(sp)));
  // the hook
  const tr = w.rows("select * from workflow_hooks"); say("hook rows", tr.map((r) => Object.keys(r))); const hooks = cli("hooks", "--json"); const hook = (hooks.hooks ?? hooks).find((h) => h.workflow === "hooked"); say("hook", Object.keys(hook)); const url = new URL(hook.path ?? hook.url, w.base); const path = `${w.base}${url.pathname}`;
  const hit = async (p, o = {}) => { const r = await fetch(p, { method: "POST", ...o }); return [r.status, r.headers.get("content-type"), (await r.text()).replace(/[0-9a-f-]{36}/g, "R")]; };
  say("bad token", await hit(path.slice(0, -4) + "xxxx")); say("get", await hit(path, { method: "GET" })); say("put", await hit(path, { method: "PUT", body: "x" })); say("binary", await hit(path, { body: Buffer.from([0, 255, 254, 65]) })); say("json", await hit(path + "?a=1&a=2&b=%C3%A9", { body: "{\"é\":1}", headers: { "content-type": "application/json", "x-Custom": "V", authorization: "Bearer secret", cookie: "a=b", "x-hub-signature-256": "s" } })); say("large", await hit(path, { body: "x".repeat(1048577) })); say("largest", (await hit(path, { body: "x".repeat(1048576) })).slice(0, 1)); await sleep(1500);
  const hr = w.rows("select title, status, input_json i from workflow_runs where workflow = 'hooked' order by started_at desc, rowid desc limit 5").reverse(); say("hook runs", clean(hr.map((r) => [r.status, r.i?.slice(0, 700)])).map((r) => JSON.stringify(r).replace(/KEY-\d+/g, "KEY")));
  const d = []; for (let i = 0; i < 70; i++) d.push((await hit(path, { body: "" + i, headers: { "x-github-delivery": `${k}-${i}` } }))[0]); say("flood", d.join().replace(/,(\d+)(?:,\1)+/g, ",$1..")); say("flood repeat", (await hit(path, { body: "0", headers: { "x-github-delivery": `${k}-0` } }))[0]);
  await sleep(1500); say("streams alive", [seen[0].length > 5, seen[1].length > 5]); say("kinds", [...new Set(seen[0].map((v) => v.type ?? v._tag ?? Object.keys(v).sort().join()))].sort()); st.forEach((x) => x.stop());
  say("counts", w.rows("select workflow, status, count(*) n from workflow_runs where idempotency_key like ? group by 1,2 order by 1,2", `${k}%`));
  say("left", w.rows("select count(*) n from workflow_waits where run_id in (select run_id from workflow_runs where ended_at is not null)"));
  say("delete", await call("deleteDefinition", { name: "edge.ts" })); s2.close();
  },
  async guests(w, say) {
  await w.call("server.updateSettings", { patch: { guestSharingEnabled: true } });
  const t = await w.launch("hello"); await w.idle(t, 1);
  const open = async (th = t) => { const r = await w.call("guestShare.create", { threadId: th }); if (r._tag !== "Success") throw new Error(JSON.stringify(r)); const cred = r.value.url.split("#")[1], share = r.value.share.id; const j = await fetch(`${w.base}/api/guest/redeem`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: cred, name: "G" }) }); return { share, cookie: (j.headers.get("set-cookie") ?? "").split(";")[0], cred }; };
  // the link closes while the page connects
  let left = 0;
  for (let i = 0; i < 25; i++) { const g = await open(); const ac = new AbortController(); const got = fetch(`${w.base}/api/guest/stream?share=${g.share}`, { headers: { cookie: g.cookie }, signal: ac.signal }); if (i % 5) await sleep(i % 5); const closed = w.cmd("thread.guest-share.close", { threadId: t }); const r = await got; await closed; if (r.status !== 200) { await r.text(); continue; } const done = await Promise.race([r.text().then(() => true, () => true), sleep(3000).then(() => false)]); if (!done) left++; ac.abort(); }
  say("streams left open after the share closed", left);
  // two join at once with one link
  const c = (await w.call("guestShare.create", { threadId: t })).value.url.split("#")[1]; const both2 = await Promise.all(["A", "B"].map((n) => fetch(`${w.base}/api/guest/redeem`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: c, name: n }) }).then(async (r) => [r.status, await r.text()]))); say("two join", both2.map((x) => JSON.stringify(x)).sort());
  // sizes
  const g = await open(); const post = (path, length, headers = {}, chunk) => new Promise((ok) => { const r = http.request(`${w.base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(length === undefined ? {} : { "content-length": length }), ...headers } }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => ok([res.statusCode, b])); res.on("error", (e) => ok(["cut", e.code])); }); r.on("error", (e) => ok(["error", e.code])); if (chunk) r.write(chunk); else r.flushHeaders(); setTimeout(() => ok("no answer"), 3000); });
  say("huge without a session", await post("/api/guest/messages?share=x", 60000000)); say("huge with one", await post(`/api/guest/messages?share=${g.share}`, 60000000, { cookie: g.cookie, "content-type": "multipart/form-data; boundary=q" }, "--q\r\n")); say("huge json", await post(`/api/guest/messages?share=${g.share}`, 60000000, { cookie: g.cookie }, "{")); say("huge redeem", await post("/api/guest/redeem", 60000000));
  const send = (o) => fetch(`${w.base}/api/guest/messages?share=${g.share}`, { method: "POST", headers: { cookie: g.cookie, "content-type": "application/json" }, body: JSON.stringify({ shareId: g.share, ...o }) }).then(async (r) => [r.status, await r.text()]);
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => send({ text: `m${i} é` }))); say("twelve at once", many.map((x) => x[0]).sort()); say("kept", w.threadRow(t).guestShare.messages.map((m) => m.status));
  for (const id of ["%", "_", "' or 1=1 --", "../../x", "a".repeat(5000)]) say(`attachment ${id.slice(0, 12)}`, await fetch(`${w.base}/api/guest/attachment?share=${g.share}&id=${encodeURIComponent(id)}`, { headers: { cookie: g.cookie } }).then(async (r) => [r.status, await r.text()]));
  for (const p of ["/etc/passwd", "/etc/../etc/hosts.png", "//x/a.png", `${w.dir}/userdata/secrets/x.png`]) say(`media ${p.slice(0, 20)}`, await fetch(`${w.base}/api/guest/media?share=${g.share}&path=${encodeURIComponent(p)}`, { headers: { cookie: g.cookie } }).then(async (r) => [r.status, await r.text()]));
  // a card waits, the server restarts
  const a = await w.agent("long"); const ask = a.tool("request_secret", { label: "K", reason: "r", clientRequestId: "z" }).catch((e) => "cut"); const card = await until("card", () => w.items(a.thread, "secret_request")[0]);
  const lab = (...x) => spawnSync(here("lab.sh"), [process.env.LAB ?? "flows", ...x], { encoding: "utf8", timeout: 60000 }); const old = readFileSync(`${labs}/${process.env.LAB ?? "flows"}/${w.which}.pid`, "utf8").trim(); const t0 = Date.now(); lab("stop", w.which); await until("gone", () => spawnSync("kill", ["-0", old]).status !== 0, 30000); say("stops soon", Date.now() - t0 < 8000); say("cut", typeof (await ask)); lab(w.which, new URL(w.base).port); await until("back", () => fetch(w.base).then((r) => r.ok, () => false), 60000);
  const n = await world(process.env.LAB ?? "flows", w.which); await sleep(1500); say("card after", w.item(card.id)); say("answer after", await n.call("secrets.answerRequest", { threadId: a.thread, turnItemId: card.id, answer: { type: "save", secret: "late" } })); say("guest after", await fetch(`${w.base}/api/guest/session?share=${g.share}`, { headers: { cookie: g.cookie } }).then((r) => r.status));
  for (const r of w.runs(a.thread).filter((r) => r.status === "running")) await n.cmd("run.interrupt", { threadId: a.thread, runId: r.id }); await n.cmd("thread.guest-share.close", { threadId: t }); n.s.close();
  },
};
await both(process.env.LAB ?? "flows", async (w, say) => { for (const [name, play] of Object.entries(parts)) if (!process.env.ONLY || process.env.ONLY.split(",").includes(name)) await play(w, (label, x) => say(label, died(x))); });
