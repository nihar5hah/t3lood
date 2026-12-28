// node --import: writes every changing SQL statement of the original server to $T3_SQL_TAP, one JSON line each;
// with T3_SQL_STOP=N the process ends once migration N is in the database.
import { DatabaseSync, StatementSync } from "node:sqlite"; import fs from "node:fs"; import threads from "node:worker_threads"; import { syncBuiltinESMExports } from "node:module";
const out = process.env.T3_SQL_TAP, stop = Number(process.env.T3_SQL_STOP ?? 0), text = new WeakMap();
let last = false;
const note = (sql, args) => {
  const s = sql.trim();
  if (stop && last && /^COMMIT/i.test(s)) return true;
  if (!/^(SELECT|WITH(?![^]*\b(UPDATE|INSERT|DELETE)\b)|PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ATTACH|DETACH)/i.test(s) && out) fs.appendFileSync(out, JSON.stringify({ sql, args: args.length ? args : undefined }) + "\n");
  if (/^INSERT INTO "?effect_sql_migrations/i.test(s) && args.flat().includes(stop)) last = true;
  return false;
};
const { prepare, exec } = DatabaseSync.prototype;
DatabaseSync.prototype.prepare = function (sql, ...r) { const st = prepare.call(this, sql, ...r); text.set(st, sql); return st; };
DatabaseSync.prototype.exec = function (sql) { const end = note(sql, []); const r = exec.call(this, sql); if (end) process.kill(process.pid, "SIGKILL"); return r; };
for (const k of ["run", "all", "get", "iterate"]) { const f = StatementSync.prototype[k]; StatementSync.prototype[k] = function (...a) { const end = note(text.get(this) ?? "", a); const r = f.apply(this, a); if (end) process.kill(process.pid, "SIGKILL"); return r; }; }
// The writer lives in a worker made from a piece of source, which loads this file as well.
const { Worker } = threads;
threads.Worker = class extends Worker { constructor(code, o) { super(o?.eval ? `require(${JSON.stringify(import.meta.filename)});${code}` : code, o); } };
syncBuiltinESMExports();
