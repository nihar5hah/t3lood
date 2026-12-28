// Gives both lab servers the same database with old history in it, lets each forget what it no longer needs, and compares every table:
//   node harness/storage.mjs LAB
import { DatabaseSync } from "node:sqlite"; import { execFileSync } from "node:child_process"; import { copyFileSync, readFileSync, rmSync, existsSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
import { connect, labs } from "./t3.mjs";
const lab = process.argv[2], here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sides = ["orig", "blood"];
const run = (...a) => execFileSync(join(here, "lab.sh"), [lab, ...a], { stdio: "inherit" }), dir = (s) => `${labs}/${lab}/${s}/userdata`, ports = {};
process.stdout.on("error", () => {}); // `| head` must not keep the databases from being put back
for (const s of sides) { ports[s] = readFileSync(`${labs}/${lab}/${s}.port`, "utf8").trim(); try { run("stop", s); } catch {} }
await sleep(3000); const files = ["", "-wal", "-shm"], keep = (from, to) => { for (const s of sides) for (const x of files) { rmSync(`${dir(s)}/statev2.sqlite${to}${x}`, { force: true }); if (existsSync(`${dir(s)}/statev2.sqlite${from}${x}`)) copyFileSync(`${dir(s)}/statev2.sqlite${from}${x}`, `${dir(s)}/statev2.sqlite${to}${x}`); } };
keep("", ".kept");
const old = new Date(Date.now() - 3 * 86400000).toISOString(), db = new DatabaseSync(`${dir("orig")}/statev2.sqlite`), all = (q, ...a) => db.prepare(q).all(...a), go = (q, ...a) => db.prepare(q).run(...a);
const live = all("select thread_id t from orchestration_v2_projection_threads where deleted_at is null and thread_id in (select thread_id from orchestration_v2_projection_messages) order by rowid desc limit 12").map((r) => r.t);
if (live.length < 12) throw new Error("run some scenarios of harness/tasks.mjs first: this needs a dozen threads with messages");
const head = all("select max(sequence) n from orchestration_events")[0].n, payload = (t, f) => { const p = JSON.parse(all("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", t)[0].p); f(p); go("update orchestration_v2_projection_threads set payload_json = ?, deleted_at = ? where thread_id = ?", JSON.stringify(p), p.deletedAt ?? null, t); };
const gone = (t) => payload(t, (p) => { p.deletedAt = old; }), fork = (t, from) => payload(t, (p) => { p.forkedFrom = { type: "run", threadId: from, runId: "r" }; });
const [plain, source, viewer, chain, last, waits, shared, imported, child, parent, merged, target] = live;
gone(plain); gone(source); fork(viewer, source); gone(last); fork(chain, last); gone(chain); gone(waits); gone(shared); payload(shared, (p) => { p.guestShare = { token: "secret" }; }); gone(imported); gone(child); gone(merged);
go("insert into orchestration_v2_effect_outbox select * from (select * from orchestration_v2_effect_outbox limit 1) where 0");
// Deleted while its agent was at work: the next start leaves such a thread alone.
go("update orchestration_v2_projection_provider_threads set status = 'active', payload_json = json_set(payload_json, '$.status', 'active') where thread_id in (?, ?)", source, shared);
const cols = (t) => all(`select name from pragma_table_info('${t}')`).map((c) => c.name), copy = (t, where, change) => { const row = all(`select * from ${t} where ${where} limit 1`)[0]; if (!row) return; Object.assign(row, change); const c = cols(t); go(`insert into ${t} (${c}) values (${c.map(() => "?")})`, ...c.map((k) => row[k])); };
for (const [i, s] of ["pending", "failed", "cancelled"].entries()) copy("orchestration_v2_effect_outbox", "effect_type = 'terminal.cleanup' or 1", { effect_id: `made-${old}-${i}`, thread_id: i ? plain : waits, status: s, last_error: i === 1 ? "said a secret" : null, payload_json: JSON.stringify(i === 1 ? { title: "secret", feedback: "secret" } : { title: "secret" }), effect_type: i ? "thread-title.x" : "terminal.cleanup", available_at: "2999-01-01T00:00:00.000Z" });
copy("orchestration_v2_projection_subagents", "1", { subagent_id: `made-${old}`, thread_id: parent, child_thread_id: child, status: "running" });
if (!all("select 1 from orchestration_v2_projection_subagents").length) go(`insert into orchestration_v2_projection_subagents (${cols("orchestration_v2_projection_subagents")}) values (${cols("orchestration_v2_projection_subagents").map((c) => ({ subagent_id: "'made'", thread_id: `'${parent}'`, child_thread_id: `'${child}'`, status: "'running'", payload_json: "'{}'" })[c] ?? "''")})`);
{ const t = "orchestration_v2_projection_context_transfers", c = all(`select name, type, "notnull" n from pragma_table_info('${t}')`); go(`insert into ${t} (${c.map((x) => x.name)}) values (${c.map((x) => ({ source_thread_id: `'${merged}'`, target_thread_id: `'${target}'`, type: "'merge_back'", status: "'pending'", payload_json: "'{}'" })[x.name] ?? (x.n ? (x.type === "INTEGER" ? "1" : "'made'") : "null"))})`); }
// Events that borrow their prompt from older ones: one kept as its stream's newest, one after the boundary, one that goes.
const items = all("select sequence n, stream_id s from orchestration_events where event_type = 'turn-item.updated' and sequence < ? order by sequence limit 60", head - 600), through = head - 500;
for (const [at, from] of [[all("select max(sequence) n from orchestration_events where event_type = 'turn-item.updated'")[0].n, items[3].n], [items[50].n, items[5].n]]) go("update orchestration_events set payload_json = json_set(payload_json, '$.promptSequence', ?) where sequence = ?", from, at);
const quiet = all("select stream_id s, max(sequence) n from orchestration_events where aggregate_kind = 'thread' group by 1 having n < ? order by n desc limit 1", through)[0]; go("update orchestration_events set event_type = 'turn-item.updated', payload_json = json_set(payload_json, '$.promptSequence', ?) where sequence = ?", items[7].n, quiet.n);
go("update orchestration_v2_projection_metadata set last_sequence = ?, updated_at = ? where projection_name = 'event-log-prune-mark'", through, old); go("delete from orchestration_v2_projection_metadata where projection_name in ('event-log-pruned-through', 'legacy-receipts-through')");
for (const [t, at] of [[imported, null], [viewer, old], ["elsewhere", null]]) { if (t !== "elsewhere") go("insert or replace into orchestration_v2_legacy_imports values (?, ?, ?, ?, 1, null)", t, old, old, at); for (let i = 0; i < 70; i++) { copy("orchestration_events", "1", { sequence: null, event_id: `old-${t}-${i}`, stream_id: t, stream_version: 1e6 + i, aggregate_kind: "thread", event_type: "thread.message-sent", application_event_version: 1 }); go("insert into orchestration_command_receipts values (?, 'thread', ?, ?, 1, 'accepted', null, 'legacy')", `rc-${t}-${i}`, t, old); } }
const top = all("select max(sequence) n from orchestration_events")[0].n; db.exec("pragma wal_checkpoint(truncate)"); db.close();
for (const x of ["", "-wal", "-shm"]) rmSync(`${dir("blood")}/statev2.sqlite${x}`, { force: true });
copyFileSync(`${dir("orig")}/statev2.sqlite`, `${dir("blood")}/statev2.sqlite`);
const before = new DatabaseSync(`${dir("orig")}/statev2.sqlite`, { readOnly: true }).prepare("select count(*) n from orchestration_events where sequence <= ?").get(top).n;
for (const s of sides) { rmSync(`${dir(s)}/compacted-at-v2`, { force: true }); run(s, ports[s]); }
for (const s of sides) for (let i = 0; i < 60; i++) { if ((await fetch(`http://127.0.0.1:${ports[s]}/api/auth/session`).catch(() => ({}))).ok) break; await sleep(500); }
const streams = {}, seen = {};
for (const s of sides) { const c = await connect(lab, s); seen[s] = []; c.stream("server.getDatabaseStorage", {}, (v) => seen[s].push(v)); streams[s] = c; }
for (const end = Date.now() + 240000; Date.now() < end && !sides.every((s) => existsSync(`${dir(s)}/compacted-at-v2`)); ) await sleep(1000);
await sleep(2000); let bad = 0; const same = (what, a, b) => { const ok = a === b; bad += !ok; let k = 0; while (a[k] === b[k] && k < a.length) k++; k = Math.max(0, k - 200); console.log(`${ok ? "same" : "DIFFERS"} ${what}${ok ? "" : `\n   orig  ${a.slice(k, k + 500)}\n   blood ${b.slice(k, k + 500)}`}`); };
const d = Object.fromEntries(sides.map((s) => [s, new DatabaseSync(`${dir(s)}/statev2.sqlite`, { readOnly: true })])), get = (s, q, ...a) => d[s].prepare(q).all(...a);
// Some hashes are larger than a JavaScript number.
BigInt.prototype.toJSON = function () { return String(this); }; const whole = (s, q) => { const p = d[s].prepare(q); p.setReadBigInts(true); return p.all(); };
for (const { name } of get("orig", "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '%search%' and name not like 'auth_%' order by 1")) {
  const q = name === "orchestration_events" ? `select * from ${name} where sequence <= ${top}` : `select * from ${name}`, rows = (s) => whole(s, q).map((r) => JSON.stringify(r).replaceAll(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, (t) => (t === old ? "<old>" : t > new Date(Date.now() - 600000).toISOString() ? "<now>" : t)).replaceAll(/labs\/(\w+)\/(orig|blood)\b/g, "labs/$1/<side>").replaceAll(/"imported_message_count":"?\d"?/g, "")).sort();
  const a = rows("orig"), b = rows("blood"), onlyA = a.filter((x) => !b.includes(x)), onlyB = b.filter((x) => !a.includes(x)); if (a.length + b.length) same(`${name} (${a.length} rows)`, onlyA.join("\n"), onlyB.join("\n"));
}
for (const s of sides) console.log(s, "events", before, "to", get(s, "select count(*) n from orchestration_events where sequence <= ?", top)[0].n);
for (const s of sides) { console.log(s, "status", seen[s].length, JSON.stringify(seen[s][0]), JSON.stringify(seen[s].at(-1))); console.log(s, "reclaim", JSON.stringify(await streams[s].call("server.reclaimDatabaseSpace"))); streams[s].close(); }
for (const s of sides) { d[s].close(); run("stop", s); }
await sleep(3000); keep(".kept", ""); for (const s of sides) { for (const x of files) rmSync(`${dir(s)}/statev2.sqlite.kept${x}`, { force: true }); run(s, ports[s]); }
process.exit(bad ? 1 : 0);
