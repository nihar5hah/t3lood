// Replays an original database's events through t3.events.commit into an empty database and compares every
// table the events decide, row by row: node harness/store-replay.mjs SEED.sqlite [OUT.sqlite]
import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [seed, out = "/tmp/t3b-replay-out.sqlite"] = process.argv.slice(2);
for (const s of ["", "-wal", "-shm"]) rmSync(out + s, { force: true });
const run = spawnSync("blood", ["test", "-k", "replay a database"], {
  cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8",
  env: { ...process.env, T3B_REPLAY: seed, T3B_REPLAY_OUT: out },
});
process.stdout.write((run.stdout + run.stderr).slice(-3000));
if (run.status !== 0) process.exit(1);

const a = new DatabaseSync(seed, { readOnly: true });
const b = new DatabaseSync(out, { readOnly: true });
// Columns that hold the time of writing, or what an effect worker did afterwards.
const skip = {
  orchestration_command_receipts: ["accepted_at"],
  orchestration_v2_effect_outbox: ["status", "attempt_count", "available_at", "created_at", "updated_at", "completed_at", "last_error", "lease_owner", "lease_expires_at"],
  orchestration_v2_projection_metadata: ["updated_at"],
};
// The original prunes a deleted thread's history, so what is left of it cannot be replayed.
const pruned = a.prepare("select stream_id as id from orchestration_events where aggregate_kind = 'thread' group by 1 having max(stream_version) + 1 <> count(*)").all().map((r) => r.id);
const sequences = new Map();
{
  const ids = new Map(b.prepare("select event_id, sequence from orchestration_events").all().map((r) => [r.event_id, r.sequence]));
  for (const r of a.prepare("select event_id, sequence from orchestration_events").all()) sequences.set(r.sequence, ids.get(r.event_id));
}
// The full-text tables keep no text: compare which messages they hold.
const search = (t) => `select m.message_id, m.thread_id from ${t} s join orchestration_v2_projection_messages m on m.rowid = s.rowid order by 1`;
const tables = a.prepare(`select name from sqlite_schema where type = 'table' and (name like 'orchestration%' or name = 'projection_projects' or name = 'pending_settle_scripts')
  and name not like '%search_%' order by name`).all().map((r) => r.name);
const canon = (v) => {
  if (typeof v === "string" && /^[{[]/.test(v)) try { return JSON.stringify(sort(JSON.parse(v))); } catch {}
  return v;
};
const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
let bad = 0, rows = 0;
for (const t of tables) {
  const fts = t.endsWith("_search");
  const cols = a.prepare(`select name from pragma_table_info('${t}')`).all().map((r) => r.name).filter((c) => !(skip[t] ?? []).includes(c));
  const pk = a.prepare(`select name from pragma_table_info('${t}') where pk > 0 order by pk`).all().map((r) => r.name);
  // A receipt or an effect whose command stored no event has nothing to replay.
  const own = ["orchestration_command_receipts", "orchestration_v2_effect_outbox"].includes(t) ? " where command_id in (select command_id from orchestration_events)" : "";
  const read = (db) => db.prepare(fts ? search(t) : `select ${cols.join(", ")} from ${t}${own} order by ${pk.join(", ") || "rowid"}`).all()
    .filter((r) => !pruned.includes(r.thread_id ?? r.stream_id ?? r.aggregate_id) && !/^(event-log|legacy)/.test(r.projection_name ?? ""))
    .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, db === a && /^(sequence|result_sequence|last_sequence)$/.test(k) ? sequences.get(v) ?? v : canon(db === a && k === "payload_json" ? v.replace(/(?<="promptSequence":)\d+/, (n) => sequences.get(+n) ?? n) : v)])));
  const x = read(a), y = read(b);
  rows += x.length;
  let diff = 0;
  const key = (r) => t === "orchestration_events" ? r.event_id : fts ? r.message_id : pk.map((c) => r[c]).join("|");
  const yy = new Map(y.map((r) => [key(r), r]));
  for (const r of x) {
    const other = yy.get(key(r));
    const names = other ? Object.keys(r).filter((c) => r[c] !== other[c]) : ["(missing row)"];
    yy.delete(key(r));
    if (names.length === 0) continue;
    diff++;
    if (diff <= 3) for (const c of names) {
      const p = String(r[c]), q = String(other?.[c]);
      let i = 0; while (i < p.length && p[i] === q[i]) i++;
      console.log(`  ${t} ${key(r)} ${c}:\n    orig  ${p.slice(Math.max(0, i - 40), i + 120)}\n    blood ${q.slice(Math.max(0, i - 40), i + 120)}`);
    }
  }
  diff += yy.size;
  if (yy.size) console.log(`  ${t}: ${yy.size} extra rows, first ${[...yy.keys()][0]}`);
  if (diff) bad++;
  console.log(`${diff ? "DIFF" : "same"} ${t} ${x.length} rows${diff ? `, ${diff} differ` : ""}`);
}
if (pruned.length) console.log(`left out, pruned by the original: ${pruned.join(", ")}`);
console.log(bad ? `${bad} tables differ` : `all ${tables.length} tables match, ${rows} rows`);
process.exit(bad ? 1 : 0);
