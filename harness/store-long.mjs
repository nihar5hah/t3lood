// Adds long made-up threads to a seeded database, the same ones every time, and writes the queries that read them.
//   node harness/store-long.mjs SEED-DB COUNT OUT.jsonl DB...
import { DatabaseSync } from "node:sqlite"; import { writeFileSync } from "node:fs";
const [seed, count, out, ...targets] = process.argv.slice(2);
let state = +(process.env.SEED ?? 7); const rnd = (n) => { state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) | 0; let t = state ^ (state + Math.imul(state ^ (state >>> 7), state | 61)); return ((t ^ (t >>> 14)) >>> 0) % n; };
const pick = (v) => v[rnd(v.length)], P = "orchestration_v2_projection_";
const src = new DatabaseSync(seed, { readOnly: true });
const talk = src.prepare(`select thread_id id from ${P}threads where title = 'Talk'`).get().id;
const row = (table, where, ...args) => src.prepare(`select * from ${P}${table} where ${where} limit 1`).get(...args);
const base = { thread: row("threads", "thread_id = ?", talk), run: row("runs", "thread_id = ? and ordinal = 1", talk) };
const of = (table, key) => row(table, "thread_id = ? and " + key, talk);
base.attempt = of("run_attempts", "attempt_ordinal = 1"); base.node = row("nodes", "node_id = ?", base.attempt.root_node_id); base.message = of("messages", "role = 'user'"); base.item = of("turn_items", "type = 'assistant_message'");
base.checkpoint = of("checkpoints", "app_run_ordinal = 1"); base.scope = of("checkpoint_scopes", "kind = 'root_run'"); base.session = row("provider_sessions", "thread_id = ?", talk); base.provider = of("provider_threads", "1"); base.turn = of("provider_turns", "1");
const rows = [];
const add = (table, model, cols, change) => { const r = { ...model, ...cols }; r.payload_json = JSON.stringify({ ...JSON.parse(model.payload_json), ...change }); rows.push([table, r]); };
let clock = Date.parse(base.thread.updated_at); const at = () => new Date((clock += 1000)).toISOString();
const long = "The quick brown fox jumps over the lazy dog. ".repeat(12), queries = [], threads = [];
const make = (name, spec) => {
  const id = `thread-long-${name}`, runs = [], started = at(), prov = `provider-thread:${id}`, items = [], messages = [];
  let forkedFrom = null; if (spec.from) forkedFrom = { type: "run", threadId: spec.from.id, runId: pick(spec.from.runs) };
  add("provider_threads", base.provider, { provider_thread_id: prov, thread_id: id }, { id: prov, appThreadId: id });
  add("checkpoint_scopes", base.scope, { scope_id: `scope:${id}`, thread_id: id, run_id: null }, { id: `scope:${id}`, threadId: id, runId: null, providerThreadId: prov });
  spec.runs.forEach((run, n) => {
    const o = n + 1, rid = `run:${id}:${o}`, node = `node:${rid}`, begun = at(), attempts = run.attempts ?? 1, att = (k) => `attempt:${rid}:${k}`, anode = (k) => (k === attempts ? node : `${node}:old${k}`);
    runs.push(rid); let i = 0, attempt = 1; const user = `message:${rid}:0`;
    const item = (type, extra = {}, cols = {}) => {
      const iid = `item:${rid}:${++i}`, when = at(), child = `node:${iid}`, status = extra.status ?? "completed", inode = type === "user_message" || type === "checkpoint" ? anode(attempt) : child;
      if (inode === child) add("nodes", base.node, { node_id: child, thread_id: id, run_id: rid, parent_node_id: anode(attempt), root_node_id: anode(attempt), kind: "tool_call", status, started_at: when, completed_at: when }, { id: child, threadId: id, runId: rid, parentNodeId: anode(attempt), rootNodeId: anode(attempt), kind: "tool_call", status, providerThreadId: prov, checkpointScopeId: null, countsForRun: false, startedAt: when, completedAt: when });
      const known = JSON.parse(base.item.payload_json); for (const k of ["messageId", "text", "streaming"]) delete known[k];
      const payload = { ...known, id: iid, threadId: id, runId: rid, nodeId: inode, providerThreadId: prov, providerTurnId: null, nativeItemRef: null, ordinal: o * 1e6 + i, startedAt: when, completedAt: status === "running" ? null : when, updatedAt: when, type, ...extra, status };
      rows.push(["turn_items", { ...base.item, turn_item_id: iid, thread_id: id, run_id: rid, node_id: inode, provider_thread_id: prov, provider_turn_id: null, ordinal: o * 1e6 + i, type, status, updated_at: when, payload_json: JSON.stringify(payload), inline_work_output: 0, ...cols }]);
      items.push({ id: iid, type, message: extra.messageId }); return iid;
    };
    const message = (role, text, extra = {}, created = {}) => { const mid = role === "user" && i === 0 ? user : `message:${rid}:${i}`, when = at(); add("messages", base.message, { message_id: mid, thread_id: id, run_id: rid, node_id: node, role, streaming: extra.streaming ? 1 : 0, created_at: when, updated_at: when }, { id: mid, threadId: id, runId: rid, nodeId: node, role, text, streaming: false, createdAt: when, updatedAt: when, ...(role === "assistant" ? { createdBy: "agent" } : {}), ...extra, ...created }); messages.push(mid); return mid; };
    const say = (text, extra = {}) => { const m = message("assistant", text, extra.streaming ? { streaming: true } : {}); item("assistant_message", { messageId: m, text, streaming: false, ...extra }); };
    const ask = (text, intent, by = "user") => { const m = message("user", text, {}, { createdBy: by }); item("user_message", { createdBy: by, creationSource: "web", messageId: m, inputIntent: intent, text, attachments: [] }); };
    const agent = (status, extra = {}) => { const sid = `agent:${rid}:${i + 1}`, when = at(), rec = { threadId: id, runId: rid, parentNodeId: node, origin: "provider_native", createdBy: "agent", driver: "claudeAgent", providerInstanceId: "claudeAgent", providerThreadId: null, childThreadId: null, nativeTaskRef: null, prompt: "Look into " + long, title: pick(["Research", null]), model: null, status, result: status === "completed" ? "Found [it](src/a.ts) " + long : null, startedAt: when, completedAt: status === "completed" ? when : null, updatedAt: when, ...extra };
      rows.push(["subagents", { subagent_id: sid, thread_id: id, run_id: rid, parent_node_id: node, provider: "claudeAgent", provider_thread_id: null, child_thread_id: null, origin: "provider_native", status, started_at: when, completed_at: rec.completedAt, updated_at: when, payload_json: JSON.stringify({ id: sid, ...rec }), driver: "claudeAgent", provider_instance_id: "claudeAgent", completion_delivery_state: null }]);
      item("subagent", { subagentId: sid, origin: rec.origin, driver: rec.driver, providerInstanceId: rec.providerInstanceId, childThreadId: null, prompt: rec.prompt, result: rec.result, status }); };
    const work = (n) => { for (let k = 0; k < n; k++) switch (rnd(9)) {
      case 0: case 1: case 2: item("command_execution", { input: "ls " + k, output: rnd(2) ? "out" : "" }); break;
      case 3: item("reasoning", { text: rnd(3) ? "Thinking " + k : "**Plan**\n" + long, streaming: false }); break;
      case 4: item("file_change", { fileName: "a.ts", diffStr: "+a" }); break;
      case 5: item("file_search", { pattern: "x", results: [] }); break;
      case 6: item("dynamic_tool", { toolName: pick(["Read", "TodoWrite", "mcp__t3-code__t3_thread_send", "ToolSearch"]), input: { file_path: "/a" }, output: "ok" }); break;
      case 7: item("command_execution", { input: "false", output: "exit 1", exitCode: 1, status: "failed" }); break;
      default: if (rnd(12) === 0) item("dynamic_tool", { toolName: "mcp__t3-code__html_render", input: { html: "<p>" }, output: "ok" }, { inline_work_output: 1 }); else item("command_execution", { input: "Preparing workspace", output: "" }); } };
    ask(pick(["please do it", "again", "and now?"]) + " " + o, "turn_start", run.wake ? "agent" : "user");
   
    for (let a = 1; a <= attempts; a++) { attempt = a; for (const step of run.steps) switch (step[0]) {
      case "w": work(+step.slice(1)); break;
      case "a": say(pick(["Working on it.", "Now the next part:", "Looks good. " + long])); break;
      case "f": say("All done, " + long, { phase: "final_answer" }); break;
      case "c": say("Checking.", { phase: "commentary" }); break;
      case "l": say("By the way", { delivery: "async" }); break;
      case "e": say(""); break;
      case "s": ask("wait, " + o, "steer"); break;
      case "g": agent("completed"); break;
      case "G": agent("running"); break;
      case "n": item("system_notice", { message: "note" }); break;
      case "k": { if (a < attempts) break; const c = `checkpoint:${rid}`, files = Array.from({ length: rnd(4) }, (_, k) => ({ path: `f${k}.ts`, kind: "modified", additions: k, deletions: 1 }));
        add("checkpoints", base.checkpoint, { checkpoint_id: c, thread_id: id, scope_id: `scope:${id}`, run_id: rid, node_id: node, parent_checkpoint_id: null, ordinal_within_scope: o, app_run_ordinal: o }, { id: c, threadId: id, scopeId: `scope:${id}`, runId: rid, nodeId: node, parentCheckpointId: null, ordinalWithinScope: o, appRunOrdinal: o, files });
        item("checkpoint", { checkpointId: c, scopeId: `scope:${id}`, files }); break; } } }
    const status = run.status ?? "completed", ended = status === "running" ? null : at();
    for (let a = 1; a <= attempts; a++) { const s = a < attempts ? "superseded" : status === "rolled_back" ? "completed" : status;
      add("nodes", base.node, { node_id: anode(a), thread_id: id, run_id: rid, root_node_id: anode(a), status: s === "superseded" ? "cancelled" : s, started_at: begun, completed_at: ended }, { id: anode(a), threadId: id, runId: rid, rootNodeId: anode(a), providerThreadId: prov, checkpointScopeId: `scope:${id}`, status: s === "superseded" ? "cancelled" : s, startedAt: begun, completedAt: ended });
      add("run_attempts", base.attempt, { attempt_id: att(a), thread_id: id, run_id: rid, attempt_ordinal: a, root_node_id: anode(a), provider_thread_id: prov, status: s }, { id: att(a), runId: rid, attemptOrdinal: a, rootNodeId: anode(a), providerThreadId: prov, status: s, reason: a > 1 ? "steering_restart" : "initial", startedAt: begun, completedAt: ended }); }
    add("runs", base.run, { run_id: rid, thread_id: id, ordinal: o, provider_thread_id: prov, status, requested_at: begun, completed_at: ended }, { id: rid, threadId: id, ordinal: o, providerThreadId: prov, userMessageId: user, rootNodeId: node, activeAttemptId: att(attempts), status, requestedAt: begun, startedAt: begun, completedAt: ended, checkpointId: null });
  });
  const lineage = forkedFrom ? { parentThreadId: spec.from.id, relationshipToParent: "fork", rootThreadId: spec.from.id } : { parentThreadId: null, relationshipToParent: null, rootThreadId: id }, now = at();
  add("threads", base.thread, { thread_id: id, title: "Long " + name, active_provider_thread_id: prov, created_at: started, updated_at: now, fork_run_ids_json: "[]" }, { id, title: "Long " + name, activeProviderThreadId: prov, forkedFrom, lineage, createdAt: started, updatedAt: now, lastVisitedAt: null });
  rows.unshift(rows.pop());
  const t = { id, runs, items, messages }; threads.push(t); return t;
};
const steps = () => { const v = []; for (let k = rnd(6) + 1; k > 0; k--) { v.push(pick(["w3", "w12", "w40", "w170", "w8", "w60"])); if (rnd(3)) v.push(pick(["a", "a", "c", "s", "g", "l", "e", "n"])); } v.push(pick(["a", "a", "f", "e"])); if (rnd(4)) v.push("k"); if (rnd(6) === 0) v.push("w5"); return v; };
for (let n = 0; n < +count; n++) {
  const many = pick([1, 3, 12, 16, 22, 40]), runs = [];
  for (let k = 0; k < many; k++) { const small = rnd(3) > 0 || many > 9; runs.push({ steps: small ? ["w" + rnd(14), pick(["a", "f"]), "k"] : steps(), status: rnd(9) === 0 ? pick(["failed", "interrupted", "rolled_back", "cancelled"]) : "completed", attempts: rnd(12) === 0 ? 2 : 1, wake: k > 0 && rnd(9) === 0 }); }
  runs[runs.length - 1].steps = rnd(3) ? steps() : runs[runs.length - 1].steps; if (rnd(4) === 0) { runs[runs.length - 1].status = "running"; runs[runs.length - 1].steps.push(pick(["G", "w3"])); }
  make(n, { runs, from: n > 2 && rnd(3) === 0 ? pick(threads) : undefined });
}
// Streamed updates in the event log only: a client that resumes before them gets them grouped, as added text.
const logs = threads.slice(0, 12).map((t) => {
  const run = t.runs.at(-1), log = [], open = [], put = (type, payload) => log.push({ type, at: at(), payload });
  const item = (id, type, extra) => ({ ...known, id, threadId: t.id, runId: run, nodeId: null, providerThreadId: null, providerTurnId: null, nativeItemRef: null, ordinal: 9e7 + log.length, startedAt: started, completedAt: null, updatedAt: at(), type, status: "running", ...extra });
  const known = JSON.parse(base.item.payload_json), started = at(); for (const k of ["messageId", "text", "streaming"]) delete known[k];
  for (let n = 0; log.length < 40 + rnd(60); n++) {
    const x = open.length && rnd(5) ? pick(open) : null, more = () => pick(["one ", "two ✓ ", "drei 🚀 ", "\"quoted\"\n", long]);
    if (!x) { const kind = pick(["message", "message", "message", "reasoning", "plan", "command", "agent", "checkpoint"]), id = `live:${t.id}:${n}`, y = { kind, id, text: rnd(2) ? more() : "" };
      if (kind === "checkpoint") { const c = { ...JSON.parse(base.checkpoint.payload_json), id, threadId: t.id, runId: run, files: [{ path: "a.ts", kind: "modified", additions: 1, deletions: 0 }] }; put("checkpoint.captured", c); put("turn-item.updated", item("item:" + id, "checkpoint", { status: "completed", checkpointId: id, scopeId: c.scopeId, files: c.files })); continue; }
      open.push(y); }
    const y = x ?? open.at(-1), when = at(), end = x && rnd(9) === 0; if (rnd(9)) y.text += x ? more() : ""; if (rnd(40) === 0) y.text = "rewritten ";
    if (end) open.splice(open.indexOf(y), 1);
    y.first ??= when; const s = { updatedAt: when, startedAt: y.first, status: end ? "completed" : "running", completedAt: end ? (rnd(6) ? when : at()) : null };
    const both = rnd(8) > 0;
    if (y.kind === "message") { put("message.updated", { ...JSON.parse(base.message.payload_json), id: y.id, threadId: t.id, runId: run, nodeId: null, role: "assistant", createdBy: "agent", text: y.text, streaming: !end, createdAt: y.first, updatedAt: rnd(5) ? when : at() }); if (both) put("turn-item.updated", { ...item("item:" + y.id, "assistant_message", { messageId: y.id, text: y.text, streaming: !end }), ordinal: 9e7, ...s }); }
    if (y.kind === "reasoning") put("turn-item.updated", { ...item("item:" + y.id, "reasoning", { text: y.text, streaming: !end }), ordinal: 9e7, ...s });
    if (y.kind === "command") put("turn-item.updated", { ...item("item:" + y.id, "command_execution", { input: "ls", output: y.text }), ordinal: 9e7, ...s });
    if (y.kind === "plan") { put("plan.updated", { id: y.id, threadId: t.id, runId: run, nodeId: "node:x", kind: "proposed_plan", status: end ? "completed" : "active", markdown: y.text }); if (both) put("turn-item.updated", { ...item("item:" + y.id, "proposed_plan", { planId: y.id, markdown: y.text, streaming: !end }), ordinal: 9e7, ...s }); }
    if (y.kind === "agent") { const a = { threadId: t.id, runId: run, parentNodeId: "node:x", origin: "provider_native", createdBy: "agent", driver: "claudeAgent", providerInstanceId: "claudeAgent", providerThreadId: null, childThreadId: null, nativeTaskRef: null, prompt: long, title: "T", model: null, status: s.status, result: end ? long + long : null, startedAt: y.first, completedAt: s.completedAt, updatedAt: when }; put("subagent.updated", { id: y.id, ...a }); put("turn-item.updated", { ...item("item:" + y.id, "subagent", { subagentId: y.id, origin: a.origin, driver: a.driver, providerInstanceId: a.providerInstanceId, childThreadId: null, prompt: a.prompt, result: a.result }), ordinal: 9e7, ...s }); }
  }
  return { id: t.id, log };
});
const q = (...x) => queries.push(x), all = "deferWork=1&deferTurns=1&compactTurnItems=1&dedupeBodies=1&compactIds=1&compactItemBodies=1&pruneOffWindowMessages=1&historyGap=1";
for (const t of threads) {
  for (const o of ["", "deferWork=1", "deferWork=1&deferTurns=1", "deferTurns=1&historyGap=1", all, "deferWork=1&historyGap=1", "pruneOffWindowMessages=1"]) q("get", `/api/orchestration/threads/${t.id}/bounded?${o}`);
  q("get", `/api/orchestration/threads/${t.id}`); q("call", "orchestration.getThreadProjection", { threadId: t.id });
  const far = [pick(t.items), pick(t.items), t.items[0]].map((x) => x.message ?? x.id);
  for (const o of ["", "deferWork=1", "deferWork=1&deferTurns=1", all, "view=conversation", "view=conversation&deferWork=1", "detach=1", "detach=1&" + all]) { q("pages", t.id, o); for (const x of far) q("reach", t.id, `${o}&throughEntryId=${encodeURIComponent(x)}`); q("reach", t.id, o + "&throughStart=1"); }
  for (const o of ["deferWork=1", all]) q("work", t.id, o);
}
let next = src.prepare("select max(sequence) n from orchestration_events").get().n + 100000;
for (const l of logs) {
  const from = next; l.log.forEach((e) => (e.sequence = next++));
  for (const after of [from - 1, from + 7, from + 20]) for (const o of [{}, { acceptTextDeltas: true }, { acceptDedupedBodies: true }, { acceptTextDeltas: true, acceptDedupedBodies: true, acceptCompactItemBodies: true }]) q("stream", "orchestration.subscribeThread", { threadId: l.id, afterSequence: after, requestCompletionMarker: true, ...o }, 150);
}
writeFileSync(out, queries.map((x) => JSON.stringify(x)).join("\n") + "\n");
for (const file of targets) {
  const db = new DatabaseSync(file); db.exec("pragma busy_timeout = 5000; begin immediate");
  for (const table of ["turn_items", "checkpoints", "checkpoint_scopes", "subagents", "messages", "provider_threads", "run_attempts", "nodes", "runs", "threads"]) db.exec(`delete from ${P}${table} where thread_id like 'thread-long-%'`);
  for (const [table, r] of rows) { const k = Object.keys(r); db.prepare(`insert into ${P}${table} (${k.join(", ")}) values (${k.map(() => "?").join(", ")})`).run(...Object.values(r)); }
  db.exec("delete from orchestration_events where stream_id like 'thread-long-%'");
  for (const l of logs) l.log.forEach((e, n) => db.prepare("insert into orchestration_events (sequence, event_id, aggregate_kind, stream_id, stream_version, event_type, occurred_at, actor_kind, payload_json, metadata_json, application_event_version) values (?, ?, 'thread', ?, ?, ?, ?, 'provider', ?, ?, 2)").run(e.sequence, `event:${l.id}:${n}`, l.id, n + 1, e.type, e.at, JSON.stringify(e.payload), JSON.stringify({ driver: "claudeAgent", rawEventId: "raw:" + n })));
  db.exec("commit"); db.close();
}
console.log(`${threads.length} threads, ${rows.length} rows, ${threads.map((t) => t.items.length).join(" ")} items`);
