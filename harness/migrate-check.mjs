// Has the original make databases as they were after migration N, fills them, and compares what both servers make of them.
//   node harness/migrate-check.mjs [RICH.sqlite] [N ...]     rows come from RICH, any database of the newest version, and from below; - for none
// N is a version, `state:N` a first generation's state.sqlite, `preview:53` and the like a history of 0.1's previews, `project:N`,
// `scripts:N`, `event:N` and `link:N` a row no JSON can be read from: both must then refuse, at the same version. KEEP=DIR keeps the
// databases for harness/legacy-check.mjs.
import { DatabaseSync } from "node:sqlite"; import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { first } from "./v1-rows.mjs";
const here = path.resolve(import.meta.dirname, ".."), W = fs.readFileSync(`${here}/harness/lab.env`, "utf8").match(/^W=(.*)$/m)[1];
const lab = process.env.LAB ?? "migrate-check", home = `${W}/run/labs/${lab}/orig`, dir = "/tmp/t3b-migrate-check"; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
const rich = process.argv[2] && process.argv[2] !== "-" ? process.argv[2] : null, all = process.argv.slice(3);
const labsh = (what, env = {}) => spawnSync(`${here}/harness/lab.sh`, [lab, what], { env: { ...process.env, ...env }, encoding: "utf8", timeout: 120000 });
const clear = () => fs.rmSync(home, { recursive: true, force: true });
const picture = "A".repeat(4000), at = "2026-10-01T10:00:00.000Z";
const text = ["plain words", "see [\\_\\_init\\_\\_.py](file:///a/__init__.py) now", "a [b \\$c](x) and `[no](z)`", "日本語のテキスト and 漢字 한국어", "citation [q](t3-citation://eyJ0ZXh0IjoiaGkifQ)", "[x](t3-citation://v1/%7B%22text%22%3A%22quoted%20words%22%7D)", "it’s", "", "[日本](https://example.invalid) 日本"];
const extra = (db) => {
  const put = (t, row) => { const have = new Set(db.prepare(`select name from pragma_table_info('${t}')`).all().map((c) => c.name)), k = Object.keys(row).filter((x) => have.has(x)); if (k.length) db.prepare(`insert or ignore into ${t} (${k}) values (${k.map(() => "?")})`).run(...k.map((x) => row[x])); };
  const J = JSON.stringify;
  put("projection_projects", { project_id: "p1", title: "Named", workspace_root: "/x/dir", scripts_json: "[]", created_at: at, updated_at: at });
  for (const [i, o] of [["t1", {}], ["t2", { settledOverride: true }], ["t3", { settledOverride: false, titleRegeneration: { requestedAt: at, status: "running" } }], ["t4", { lineage: { relationshipToParent: "subagent" } }]])
    put("orchestration_v2_projection_threads", { thread_id: i, project_id: "p1", title: i, default_provider: "codex", runtime_mode: "full-access", interaction_mode: "default", created_at: at, updated_at: at, payload_json: J({ id: i, createdAt: at, updatedAt: at, ...o }), provider_instance_id: "codex" });
  text.forEach((x, n) => { for (const [k, role, streaming, thread] of [["u", "user", 0, "t1"], ["a", "assistant", 0, "t1"], ["s", "assistant", 1, "t1"], ["x", "assistant", 0, "t4"]]) put("orchestration_v2_projection_messages", { message_id: `m${k}${n}`, thread_id: thread, run_id: "r1", role, streaming, created_at: at, updated_at: at, payload_json: J({ id: `m${k}${n}`, text: x, role }) }); });
  put("orchestration_v2_projection_messages", { message_id: "bad", thread_id: "t1", role: "user", streaming: 0, created_at: at, updated_at: at, payload_json: "{not json](" });
  const outputs = [{ content: [{ type: "image", mimeType: "image/png", data: picture }, { type: "text", text: "image" }] }, { type: "image", source: { type: "base64", media_type: "image/svg+xml", data: picture } }, [{ type: "image", mimeType: "image/bmp", data: picture }], { deep: { mimeType: "image/png", data: picture }, n: 1.5, e: "é image" }, "image as text"];
  outputs.forEach((output, n) => { const item = { id: `i${n}`, type: "dynamic_tool", status: "completed", output, input: {} };
    put("orchestration_v2_projection_turn_items", { turn_item_id: `i${n}`, thread_id: "t1", run_id: "r1", ordinal: n + 1, type: "dynamic_tool", status: "completed", updated_at: at, payload_json: J(item) });
    put("orchestration_events", { event_id: `e${n}`, aggregate_kind: "thread", stream_id: "t1", stream_version: n + 1, event_type: "turn-item.updated", occurred_at: at, actor_kind: "system", payload_json: J(item), metadata_json: "{}", application_event_version: 2 }); });
  put("orchestration_v2_projection_turn_items", { turn_item_id: "um", thread_id: "t1", run_id: "r1", ordinal: 0, type: "user_message", status: "completed", updated_at: at, payload_json: J({ id: "um", type: "user_message", messageId: "mu0", text: text[0], status: "completed" }) });
  put("orchestration_v2_projection_runs", { run_id: "r1", thread_id: "t1", ordinal: 1, provider: "codex", status: "completed", requested_at: at, completed_at: at, payload_json: J({ id: "r1", userMessageId: "mu0", startedAt: at }) });
  put("orchestration_v2_projection_subagents", { subagent_id: "s1", thread_id: "t1", parent_node_id: "n", provider: "codex", origin: "t3", status: "completed", updated_at: at, payload_json: J({ completionDelivery: { state: "pending" } }) });
  for (const [i, thread_id] of [["k1", "t1"], ["k2", null]]) put("scheduled_tasks", { task_id: i, title: i, prompt: "p", enabled: 1, schedule_json: J({ kind: "interval", everyMs: 60000 }), project_id: "p1", thread_id, workspace_strategy_json: "{}", model_selection_json: "{}", runtime_mode: "full-access", interaction_mode: "default", created_by: "user", creation_source: "client", created_at: at, updated_at: at, last_run_status: "never", run_count: 0 });
  put("peer_environment_links", { environment_id: "e1", secret_name: "s", label: "l", urls_json: "[]", access: "full", linked_at: at, expires_at: at, last_error: "Desk did not answer in time." });
};
const fill = (file, n, bad) => {
  const db = new DatabaseSync(file); db.exec("pragma foreign_keys = off");
  if (rich) {
    db.prepare("attach ? as rich").run(rich);
    for (const { name } of db.prepare("select name from main.sqlite_schema where type = 'table' and name not like 'sqlite_%' and name not like '%_search%' and name not in ('effect_sql_migrations') and name in (select name from rich.sqlite_schema)").all()) {
      const cols = (s) => db.prepare(`select name from ${s}.pragma_table_info('${name}')`.replace(`${s}.pragma_table_info('${name}')`, `pragma_table_info('${name}', '${s}')`)).all().map((c) => c.name), theirs = new Set(cols("rich")), k = cols("main").filter((c) => theirs.has(c)).map((c) => `"${c}"`).join(",");
      db.exec(`insert or ignore into main."${name}" (${k}) select ${k} from rich."${name}"`);
    }
    db.exec("detach rich");
  }
  if (n < 66) first(db, bad);
  if (n > 54 && !bad && !process.env.KEEP) extra(db); // One of these rows no server can show.
  db.exec("pragma wal_checkpoint(truncate); pragma journal_mode = delete"); db.close();
};
const dump = (file) => {
  const db = new DatabaseSync(file), out = new Map();
  const objects = db.prepare("select type, name, sql from sqlite_schema where sql is not null order by type, name").all();
  out.set("schema", objects.map((o) => `${o.type} ${o.name} ${o.sql}`));
  for (const { name, sql } of objects.filter((o) => o.type === "table")) {
    if (/_search_(data|idx|content|docsize|config)$|^auth_|^effect_sql_migrations$/.test(name)) continue;
    if (/^CREATE VIRTUAL/i.test(sql)) { db.exec(`create virtual table temp.v_${name} using fts5vocab('main', '${name}', 'instance')`); out.set(name, db.prepare(`select term, doc, col, offset from temp.v_${name} order by 1,2,3,4`).all().map((r) => JSON.stringify(r))); continue; }
    out.set(name, db.prepare(`select * from "${name}"`).all().map((r) => JSON.stringify(name === "orchestration_v2_projection_metadata" ? { ...r, updated_at: "the upgrade's" } : r)).sort());
  }
  out.set("migrations", db.prepare("select migration_id, name from effect_sql_migrations order by 1").all().map((r) => JSON.stringify(r))); out.set("check", db.prepare("pragma integrity_check").all().map((r) => JSON.stringify(r)));
  db.close(); return out;
};
// Previews had OrchestrationV2 at 53, or at 54 behind main's own 53, and one of them went on to what is 56 now.
const preview = (file, kind) => {
  const db = new DatabaseSync(file); db.exec("drop table if exists pull_request_files_viewed; alter table projection_threads drop column auto_settle_disabled_at; delete from effect_sql_migrations where migration_id in (53, 54)");
  db.exec(`update effect_sql_migrations set migration_id = ${kind === 53 ? 53 : 54} where migration_id = 55`);
  if (kind > 53) db.exec(`insert into effect_sql_migrations (migration_id, name) values (53, 'PullRequestFilesViewed'); create table pull_request_files_viewed (${"provider host repository number viewer path revision viewed_at".split(" ").map((c) => `${c} ${c === "number" ? "INTEGER" : "TEXT"}${c === "revision" ? "" : " NOT NULL"}`).join(", ")}, PRIMARY KEY (provider, host, repository, number, viewer, path)) WITHOUT ROWID`);
  if (kind === 55) db.exec("update effect_sql_migrations set migration_id = 55 where migration_id = 56"); if (kind === 57) db.exec("insert into effect_sql_migrations (migration_id, name) values (57, 'Unexpected')");
  db.close();
};
const level = (file) => { const d = new DatabaseSync(file); try { return d.prepare("select max(migration_id) m, count(*) n from effect_sql_migrations").get(); } finally { d.close(); } };
let bad = 0;
for (const what of all.length ? all : [1, 2, 4, 5, 6, 10, 11, 12, 14, 15, 16, 22, 23, 24, 25, 26, 30, 31, 41, 43, 44, 45, 46, 48, 49, 50, 53, 54, 55, 56, 59, 62, 63, 64, 65, "state:5", "state:30", "state:54", "preview:53", "preview:54", "preview:55", "preview:57", "project:54", "scripts:40", "event:15", "event:20", "link:63", 66, 68, 69, 73, 74, 80, 81, 90, 100, 120, 132, 133, 134, 150, 162, 163, 167, 170, 172]) {
  const [num, kind] = String(what).split(":").reverse(), n = kind === "preview" ? (num === "55" ? 56 : 55) : Number(num), refuses = what === "preview:57" || !["state", "preview", undefined].includes(kind), name = String(what).replace(":", "-");
  clear(); labsh("pair-orig", { T3_LAB_ENV: `NODE_OPTIONS=--import=${here}/harness/sql-tap.mjs T3_SQL_STOP=${n}` });
  const db = `${home}/userdata/statev2.sqlite`, old = `${dir}/${name}.sqlite`, file = kind === "state" ? "state.sqlite" : "statev2.sqlite";
  { const d = new DatabaseSync(db); d.exec("pragma wal_checkpoint(truncate); pragma journal_mode = delete"); d.close(); if (level(db).m !== n) throw new Error(`wanted ${n}, have ${level(db).m}`); }
  fs.copyFileSync(db, old); fill(old, n, refuses && kind !== "preview" ? kind : ""); if (kind === "preview") preview(old, Number(num));
  clear(); fs.mkdirSync(path.dirname(db), { recursive: true }); fs.copyFileSync(old, `${home}/userdata/${file}`);
  const a = labsh("pair-orig"), fine = a.stdout.includes("credential"); if (fine === refuses) throw new Error(`${what}: ` + a.stdout + a.stderr);
  const mine = `${dir}/blood-${name}`, ours = `${mine}/userdata/statev2.sqlite`; fs.mkdirSync(`${mine}/userdata`, { recursive: true }); fs.copyFileSync(old, `${mine}/userdata/${file}`);
  const began = Date.now(), b = spawnSync(`${here}/build/t3b`, ["auth", "pairing", "create", "--base-dir", mine, "--json"], { env: { HOME: `${W}/run/labs/${lab}/home`, PATH: "/usr/bin:/bin" }, encoding: "utf8", timeout: 120000 });
  if (refuses) { const p = level(db), q = level(ours), ok = b.status !== 0 && p.m === q.m && p.n === q.n; if (!ok) bad++; console.log(what, ok ? "both refuse" : "DIFFERS", `at ${p.m} / ${q.m}: ${(b.stderr || b.stdout).trim().split("\n")[0]}`); continue; }
  if (b.status !== 0) { console.log(what, "BLOOD FAILED", b.stdout, b.stderr); bad++; continue; }
  const x = dump(db), y = dump(ours); let rows = 0; const off = [];
  for (const k of new Set([...x.keys(), ...y.keys()])) { const p = x.get(k) ?? [], q = y.get(k) ?? []; rows += p.length; if (JSON.stringify(p) === JSON.stringify(q)) continue; const i = [...p, ...q].findIndex((_, j) => p[j] !== q[j]), u = p[i] ?? "", v = q[i] ?? ""; let c = 0; while (u[c] && u[c] === v[c]) c++; c = Math.max(0, c - 150); off.push(`${k}: ${p.length} / ${q.length}\n    ${u.slice(0, 80)}\n    original ${u.slice(c, c + 300)}\n    blood    ${v.slice(c, c + 300)}`); }
  if (off.length) bad++;
  if (process.env.KEEP) fs.copyFileSync(old, `${process.env.KEEP}/${name}.sqlite`);
  console.log(what, off.length ? "DIFFERS" : "same", x.size, "tables", rows, "rows", `${Date.now() - began} ms`); for (const o of off) console.log("  " + o);
}
clear(); process.exit(bad ? 1 : 0);
