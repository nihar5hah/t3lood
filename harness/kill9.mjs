// Kills a lab's server with -9 at random moments while it works, starts it again and looks at what is left.
//   node harness/kill9.mjs LAB orig|blood ROUNDS [SEED]
// Every round sends messages, edits, forks, deletes, uploads and settings at once, kills, restarts, sends again what got no
// answer (as a client does, under the same command id), waits for rest, and then checks: whatever was accepted is there, no
// prompt reached an agent twice, no turn or effect hangs, no thread is stuck for a next turn, and database and settings are whole.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { world } from "./runs.mjs";
import { labs } from "./t3.mjs";
const [lab, which, rounds = "10", seed = String(Date.now() % 100000)] = process.argv.slice(2);
const at = `${labs}/${lab}`, data = `${at}/${which}/userdata`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let state = Number(seed); const rnd = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
const pick = (a) => a[Math.floor(rnd() * a.length)], by = { createdBy: "user", creationSource: "web" };
const w = await world(lab, which), problems = [], counts = {}, over = ["completed", "failed", "interrupted", "cancelled", "rolled_back"];
const threads = []; // { id, gone }
const lost = new Set(), said = []; // every message: { token, thread }
const tag = "tok" + randomUUID().slice(0, 8) + "n";
let settings = [0], n = 0, killed = false, longest = 0;
const one = (sql, ...a) => w.rows(sql, ...a)[0];
const project = await w.repo([]);
const make = async () => { const id = randomUUID(); await w.s.call("orchestration.dispatchCommand", create(id)); threads.push({ id }); return id; };
const create = (id) => ({ ...by, type: "thread.create", commandId: "c-" + id, threadId: id, projectId: project, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null });

/** Sends a command; `after` says whether its result is there. */
const command = (what, body, after) => ({ what, body: { commandId: "c-" + randomUUID(), ...body }, after, send(s) { return s.call("orchestration.dispatchCommand", this.body); } });
const live = () => threads.filter((t) => !t.gone && !t.going);
const kinds = {
  send() { const t = pick(live()), token = tag + ++n + "."; said.push({ token, thread: t.id }); const messageId = randomUUID();
    return command("send", { ...by, type: "message.dispatch", threadId: t.id, messageId, text: `${pick(["hello", "tool please", "edit please", "hello", "fail please", "slow one"])} ${token}`, attachments: [], dispatchMode: { type: pick(["start_immediately", "queue_after_active"]) } },
      () => one("select 1 from orchestration_v2_projection_messages where message_id = ?", messageId) || one("select 1 from orchestration_v2_projection_threads where thread_id = ? and deleted_at is not null", t.id)); },
  start() { const id = randomUUID(); return { ...command("start", create(id), () => one("select 1 from orchestration_v2_projection_threads where thread_id = ?", id)), done() { threads.push({ id }); } }; },
  fork() { const t = pick(live()), id = randomUUID(); return { ...command("fork", { ...by, type: "thread.fork", sourceThreadId: t.id, targetThreadId: id, sourcePoint: { type: "latest_stable" } }, () => one("select 1 from orchestration_v2_projection_threads where thread_id = ?", id)), done() { threads.push({ id }); } }; },
  tree() { const id = randomUUID(); return { what: "tree", send: (s) => s.call("orchestration.launchThread", { ...by, commandId: "c-" + id, threadId: id, projectId: project, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "worktree", baseRef: "main" }, initialMessage: { text: "hello tree", attachments: [] } }), after: () => one("select 1 from orchestration_v2_projection_threads where thread_id = ?", id), done() { threads.push({ id }); } }; },
  scripts() { const name = "S" + ++n; return { what: "scripts", send: (s) => s.call("projects.mutate", { type: "project.update", commandId: "c-" + name + seed, projectId: project, scripts: [{ id: "a", name, command: "true", icon: "play", runOnWorktreeCreate: true }] }), after: () => true }; },
  remove() { if (live().length < 5) return kinds.start(); const t = pick(live()); t.going = true; return { ...command("remove", { type: "thread.delete", threadId: t.id }, () => one("select 1 from orchestration_v2_projection_threads where thread_id = ? and deleted_at is not null", t.id)), done() { t.gone = true; } }; },
  back() { const t = pick(live()), c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? and status = 'ready' and app_run_ordinal >= 1 order by ordinal_within_scope", t.id); if (c.length < 2) return kinds.send(); const x = c[c.length - 2];
    const x2 = command("back", { type: "checkpoint.rollback", threadId: t.id, scopeId: x.s, checkpointId: x.c }, () => one("select 1 from orchestration_command_receipts where command_id = ?", x2.body.commandId)); return x2; },
  stop() { const t = pick(live()), r = w.runs(t.id).findLast((r) => !over.includes(r.status)); if (!r) return kinds.send(); return command("stop", { type: "run.interrupt", threadId: t.id, runId: r.id }, () => true); },
  settings() { const v = ++n; settings.push(v); return { what: "settings", send: (s) => s.call("server.updateSettings", { patch: { addProjectBaseDirectory: `/tmp/v${v}-${"x".repeat(2000)}` } }), after: () => true, done() { settings = settings.filter((x) => x >= v); } }; },
  project() { const title = "P" + ++n; return { what: "project", send: (s) => s.call("projects.mutate", { type: "project.update", commandId: "c-" + title + seed, projectId: project, title }), after: () => true }; },
  upload() { const body = Buffer.alloc(300_000 + Math.floor(rnd() * 3_000_000), 65 + (n++ % 20)); const x = { what: "upload", async send(s) {
      const r = await s.call("attachments.createUploadUrl", { type: "file", name: "a.txt", mimeType: "text/plain", sizeBytes: body.length }); if (r._tag !== "Success") return r; x.id = r.value.attachmentId;
      for (const method of ["PUT", "POST"]) { const p = await fetch(s.base + r.value.relativeUrl, { method, headers: { cookie: s.cookie, "content-type": "text/plain" }, body }); if (p.ok) return { _tag: "Success" }; }
      return { _tag: "Failure", cause: "refused" }; },
    after() { const f = existsSync(`${data}/attachments`) ? readdirSync(`${data}/attachments`).find((f) => f.startsWith(x.id)) : null; return f && statSync(`${data}/attachments/${f}`).size === body.length; } }; return x; },
};
const mix = ["send", "send", "send", "send", "start", "fork", "remove", "back", "back", "stop", "settings", "settings", "project", "upload", "tree", "scripts"];

/** Waits until nothing moves any more. What still does after `ms` hangs. A held queue, or one behind a run that did not complete, waits for the person. */
const rest = async (ms) => {
  const end = Date.now() + ms, began = Date.now();
  for (;;) {
    const busy = w.rows(`select r.thread_id t, r.status s from orchestration_v2_projection_runs r join orchestration_v2_projection_threads h on h.thread_id = r.thread_id where h.deleted_at is null and h.project_id = '${project}' and not (r.status = 'queued' and json_extract(r.payload_json,'$.queueHeld') is 1) and not (r.status = 'queued' and coalesce((select p.status from orchestration_v2_projection_runs p where p.thread_id = r.thread_id and p.status not in ('queued','rolled_back') order by p.ordinal desc limit 1), 'completed') <> 'completed') and r.status not in ('completed','failed','interrupted','cancelled','rolled_back')`);
    const effects = w.rows("select effect_type e, status s, thread_id t, attempt_count a, last_error l from orchestration_v2_effect_outbox where status in ('pending','running')");
    if (!busy.length && !effects.length) { longest = Math.max(longest, Date.now() - began); return []; }
    if (Date.now() > end) return [...busy.map((x) => `run ${x.s} of ${x.t}`), ...effects.map((x) => `effect ${x.e} ${x.s} try ${x.a} of ${x.t}: ${x.l}`)];
    await sleep(100);
  }
};
const say = (round, text) => { problems.push(`round ${round}: ${text}`); console.log(`  round ${round}: ${text}`); };

for (let i = 0; i < 3; i++) await make();
for (let round = 1; round <= Number(rounds); round++) {
  killed = false; const all = [], waiting = [];
  const run = (x) => { counts[x.what] = (counts[x.what] ?? 0) + 1; all.push(x); waiting.push(x.send(w.s).then((e) => { x.answer = e?.exit ?? e; }, () => {})); };
  const moment = 30 + rnd() * rnd() * 3500, begun = Date.now();
  const kill = (async () => { await sleep(moment); process.kill(Number(readFileSync(`${at}/${which}.pid`, "utf8")), "SIGKILL"); killed = true; })();
  while (!killed) { try { run(kinds[pick(mix)]()); } catch (e) { if (!killed) throw e; } await sleep(rnd() * 180); }
  await kill; await Promise.race([Promise.all(waiting), sleep(300)]);
  await w.restart("KILL");
  const took = Date.now() - begun; let ok = 0, again = 0;
  for (const x of all) {
    if (x.answer?._tag === "Success") { ok++; x.done?.(); if (!x.after()) say(round, `accepted but gone: ${x.what} ${JSON.stringify(x.body ?? x.id ?? "").slice(0, 300)}`); }
    else if (x.answer === undefined && x.what !== "upload") { again++; const e = await Promise.race([x.send(w.s), sleep(20000).then(() => "NO ANSWER")]); if (e === "NO ANSWER") say(round, `no answer to ${x.what}`); if ((e.exit ?? e)._tag === "Success") { x.done?.(); if (!x.after()) say(round, `accepted again but gone: ${x.what} ${JSON.stringify(x.body ?? "").slice(0, 300)}`); } }
  }
  for (const t of threads) if (t.going) { t.going = false; t.gone = !!one("select 1 from orchestration_v2_projection_threads where thread_id = ? and deleted_at is not null", t.id); }
  for (const x of await rest(120000)) say(round, "hangs: " + x);
  // Each prompt at most once; a message written twice would show here too.
  const heard = readFileSync(`${at}/claude.log`, "utf8").split("\n").filter((l) => / IN \{"type":"user"/.test(l)).map((l) => l.split("User message:\\n").at(-1)).join("\n"); // what stands before that is told as history
  for (const s of said) { const k = heard.split(new RegExp(`${s.token}(?=["\\\\])`)).length - 1; if (k > 1) { say(round, `reached an agent ${k} times: ${s.token}`); s.token += "-told"; } }
  const twice = w.rows(`select json_extract(payload_json,'$.text') x, count(*) n from orchestration_v2_projection_messages where role = 'user' and json_extract(payload_json,'$.text') like '% ${tag}%' group by thread_id, x having n > 1`); for (const x of twice) say(round, `stored twice: ${x.x}`);
  if (one("pragma integrity_check").integrity_check !== "ok") say(round, "the database is damaged");
  try { const v = Number(/^\/tmp\/v(\d+)-/.exec(JSON.parse(readFileSync(`${data}/settings.json`, "utf8")).addProjectBaseDirectory ?? "/tmp/v0-")[1]); if (!settings.includes(v)) say(round, `settings hold ${v}, not one of ${settings}`); settings = [v]; } catch (e) { say(round, "settings.json: " + e.message); }
  const open = w.rows("select count(*) n from orchestration_v2_projection_turn_items i join orchestration_v2_projection_runs r on r.run_id = i.run_id join orchestration_v2_projection_threads h on h.thread_id = i.thread_id where h.deleted_at is null and i.status in ('running','pending') and r.status in ('completed','failed','interrupted','cancelled')")[0].n; if (open) say(round, `${open} items of ended runs still run`);
  // A thread's worktree is there as long as the thread says so.
  for (const x of w.rows("select thread_id t, json_extract(payload_json,'$.worktreePath') p from orchestration_v2_projection_threads where project_id = ? and deleted_at is null and p is not null", project)) if (!existsSync(x.p + "/.git")) { if (!lost.has(x.t)) say(round, `the worktree of ${x.t} is gone`); lost.add(x.t); }
  // A thread that rests takes a next turn.
  const free = live().filter((t) => !w.runs(t.id).some((r) => r.status === "queued")), t = free.length ? pick(free) : { id: await make() }; const token = tag + ++n + "."; said.push({ token, thread: t.id }); await w.send(t.id, "hello " + token, { dispatchMode: { type: "queue_after_active" } });
  const left = await rest(30000), last = w.runs(t.id).at(-1); if (left.length || last?.status !== "completed") say(round, `the next turn of ${t.id} is ${last?.status} ${left.join()} ${JSON.stringify(last?.failure ?? "").slice(0, 200)}`);
  console.log(`round ${round}: ${all.length} sent, ${ok} accepted, ${again} sent again, killed after ${Math.round(moment)} ms, ${Math.round(took / 100) / 10} s to be back`);
}
const litter = readdirSync(data).filter((f) => /tmp|\.part|\.new/.test(f)); if (litter.length) console.log("left in userdata:", litter.join(" "));
console.log("runs:", w.rows("select status s, count(*) n from orchestration_v2_projection_runs r join orchestration_v2_projection_threads h using (thread_id) where h.project_id = ? group by s", project).map((x) => `${x.s} ${x.n}`).join(", "));
console.log(JSON.stringify({ which, seed, rounds: Number(rounds), problems: problems.length, counts, longestRest: longest }));
w.s.close(); process.exit(problems.length ? 1 : 0);
