// Starts both servers on one old database (from migrate-check.mjs, KEEP=DIR) and compares what clients see of its threads, and then every row.
//   node harness/legacy-check.mjs LAB PORT FILE.sqlite ...     a FILE named state-* is taken as the first generation's state.sqlite
import { DatabaseSync } from "node:sqlite"; import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { connect, labs } from "./t3.mjs"; import { LONG, UNICODE } from "./v1-rows.mjs";
const [lab, port, ...files] = process.argv.slice(2), sh = (...a) => spawnSync(path.join(import.meta.dirname, "lab.sh"), [lab, ...a], { encoding: "utf8" }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// What each server makes up: ids of its own, and the time it started or imported.
const began = "2026-08-21";
const plain = (v) => JSON.stringify(v, (k, x) => ["snapshotSequence", "sequence", "result_sequence"].includes(k) ? 0 : x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : typeof x === "string" && /^\d{4}-\d\d-\d\dT/.test(x) && x > began && x < "2099" ? "now" : typeof x === "string" && x.length < 200 && /^(server|event):|:metadata-repair:/.test(x) ? x.replace(/[\da-f]{8}-[\da-f-]{27}$/, "id") : x);
const open = (s, tag, payload, ms) => new Promise((ok) => { const got = []; const w = s.stream(tag, payload, (v) => got.push(v)); w.done.then((e) => ok([...got, e])); setTimeout(() => ok(got), ms); });
const rows = (file) => {
  const db = new DatabaseSync(file, { readOnly: true }), out = {};
  for (const { name } of db.prepare("select name from sqlite_schema where type = 'table' and sql not like 'CREATE VIRTUAL%' and name not like '%search_%' and name not like 'auth_%' and name not like 'sqlite_%' and name <> 'effect_sql_migrations'").all())
    out[name] = db.prepare(`select * from "${name}"`).all().map((r) => plain(Object.fromEntries(Object.entries(r).map(([k, v]) => { try { return [k, k.endsWith("json") && v ? JSON.parse(v) : v]; } catch { return [k, v]; } })))).sort();
  db.close(); return out;
};
let bad = 0;
// No news of pull requests either, which each server would fetch when it gets to it.
fs.mkdirSync(`${labs}/${lab}/bin`, { recursive: true }); fs.writeFileSync(`${labs}/${lab}/bin/gh`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
const same = (what, a, b) => { if (a === b) return true; bad++; let c = 0; while (a[c] === b[c]) c++; c = Math.max(0, c - 200); console.log(`  ${what} DIFFERS\n    original ${a.slice(c, c + 500)}\n    blood    ${b.slice(c, c + 500)}`); return false; };
for (const file of files) {
  const seen = {};
  for (const w of ["orig", "blood"]) {
    const home = `${labs}/${lab}/${w}`; fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(`${home}.cookie`, { force: true }); fs.mkdirSync(`${home}/userdata`, { recursive: true });
    fs.copyFileSync(file, `${home}/userdata/${path.basename(file).startsWith("state-") ? "state.sqlite" : "statev2.sqlite"}`);
    // Threads this old would be settled as soon as each server gets to it, at different moments; SETTLE=1 waits for that instead.
    if (!process.env.SETTLE) fs.writeFileSync(`${home}/userdata/settings.json`, '{"sidebarAutoSettleAfterDays":null,"sidebarAutoSettleOnMerge":false}');
    sh(w, String(Number(port) + (w === "blood" ? 1 : 0)));
    let s; for (let i = 0; i < 100 && !s; i++) { await sleep(200); if ((await fetch(`http://127.0.0.1:${Number(port) + (w === "blood" ? 1 : 0)}/.well-known/t3/environment`).catch(() => null))?.ok) s = await connect(lab, w).catch(() => null); }
    if (!s) throw new Error(`${w} did not start: ${fs.readFileSync(`${labs}/${lab}/${w}.log`, "utf8").slice(-800)}`);
    const got = (seen[w] = {});
    // Opened at once: whether its messages are there by then is up to the server.
    [got.long, got.unicode, got.shell, got.lifecycle] = await Promise.all([open(s, "orchestration.subscribeThread", { threadId: LONG }, 2500), open(s, "orchestration.subscribeThread", { threadId: UNICODE }, 2500), open(s, "orchestration.subscribeShell", {}, 2500), open(s, "subscribeServerLifecycle", {}, 2500)]);
    got.projection = await s.call("orchestration.getThreadProjection", { threadId: LONG });
    const db = new DatabaseSync(`${home}/userdata/statev2.sqlite`, { readOnly: true }); for (let i = 0; i < 100 && db.prepare("select count(*) n from orchestration_v2_legacy_imports where transcript_imported_at is null").get().n; i++) await sleep(100); db.close();
    got.after = await open(s, "orchestration.subscribeShell", {}, 700);
    if (process.env.SETTLE) await sleep(Number(process.env.SETTLE) * 1000);
    s.close(); sh("stop", w); await sleep(700); got.rows = rows(`${home}/userdata/statev2.sqlite`);
  }
  const { orig: a, blood: b } = seen, first = (got) => got.find((v) => v.kind === "snapshot") ?? got[0]; let ok = true, n = 0;
  // The messages come in while clients look, so the first list can have fewer of them.
  const names = (got) => { const s = first(got)?.snapshot; if (!s) return plain(got); return plain([s.projects, [...s.threads, ...s.archivedThreads].map((t) => ({ ...t, itemCount: 0, visibleItemCount: 0, updatedAt: 0 }))]); }; ok = same("first list", names(a.shell), names(b.shell));
  if (process.env.SHOW) fs.writeFileSync(process.env.SHOW, JSON.stringify(seen, null, 1));
  for (const k of ["after", "long", "unicode"]) ok = same(k, plain(first(a[k])), plain(first(b[k]))) && ok;
  ok = same("projection", plain(a.projection), plain(b.projection)) && ok;
  ok = same("lifecycle", plain(a.lifecycle.filter((v) => v.type === "legacyThreadMigration").at(-1) ?? null), plain(b.lifecycle.filter((v) => v.type === "legacyThreadMigration").at(-1) ?? null)) && ok;
  for (const t of Object.keys(a.rows)) { n += a.rows[t].length; for (let i = 0; i < Math.max(a.rows[t].length, b.rows[t]?.length ?? 0); i++) if (a.rows[t][i] !== b.rows[t]?.[i]) { ok = same(`${t} (${a.rows[t].length} / ${b.rows[t]?.length} rows)`, a.rows[t][i] ?? "", b.rows[t]?.[i] ?? "") && ok; break; } }
  console.log(path.basename(file), ok ? "same" : "DIFFERS", `${n} rows`);
}
sh("down"); process.exit(bad ? 1 : 0);
