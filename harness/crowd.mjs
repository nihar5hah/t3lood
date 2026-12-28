// More agents at once than Blood lets live (ROOM in src/effects.blood):  node harness/crowd.mjs LAB orig|blood [THREADS] [AGENT] [MODEL] [TEXT] [HANG]
//   1. THREADS threads get a message at the same moment: every turn has to end well.
//   2. THREADS threads get work that never ends: at the limit an agent that lives goes on taking turns, and once the
//      others are stopped, those that waited get theirs. AGENT is an instance of agents.mjs (its setup comes first).
// TEXT is the first message, HANG what never ends with this agent's stand-in ("" for none).
import { use, world } from "./runs.mjs";
const [lab, which, n = "100", agent = "acp", model = "fake-large", text = "hello", hang = "hang"] = process.argv.slice(2), N = Number(n), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), OVER = ["completed", "failed", "interrupted", "cancelled"];
use({ instanceId: agent, model });
const w = await world(lab, which); let bad = 0;
const check = (what, ok, more = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${which}: ${what}${more ? ` (${more})` : ""}`); };
const tally = (ts) => { const all = {}; for (const { s } of w.rows(`select json_extract(payload_json,'$.status') s from orchestration_v2_projection_runs where thread_id in (${ts.map(() => "?").join(",")})`, ...ts)) all[s] = (all[s] ?? 0) + 1; return all; };
const until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) if (f()) return true; return false; };
const start = async (text) => { const ts = []; for (let i = 0; i < N; i++) ts.push(await w.thread()); const t = Date.now(); await Promise.all(ts.map((id) => w.send(id, text))); return [ts, t]; };

{ const [ts, t] = await start(text), done = await until(() => tally(ts).completed === N, 300000); check(`${N} turns at once all end`, done, `${JSON.stringify(tally(ts))} in ${((Date.now() - t) / 1000).toFixed(1)} s`); }

if (!hang) process.exit(bad ? 1 : 0);
const [ts] = await start(hang); let last = -1, same = 0;
await until(() => { const r = tally(ts).running ?? 0; same = r === last ? same + 1 : 0; last = r; return r > 0 && same > 40; }, 180000);
const at = tally(ts); console.log(`     ${which}: at the limit ${JSON.stringify(at)}`);
const alive = ts.find((t) => w.runs(t).at(-1).status === "running"); let turns = 1;
for (let i = 0; i < 3; i++) {
  await w.cmd("run.interrupt", { threadId: alive, runId: w.runs(alive).at(-1).id }); await until(() => OVER.includes(w.runs(alive).at(-1).status), 20000);
  await w.send(alive, "hello again"); turns++; await until(() => { const r = w.runs(alive); return r.length >= turns && OVER.includes(r.at(-1).status); }, 20000);
  if (i < 2) { await w.send(alive, hang); turns++; await until(() => w.runs(alive).at(-1).status === "running", 20000); await sleep(300); }
}
check("an agent that lives goes on taking turns", w.runs(alive).map((r) => r.status).join() === "interrupted,completed,interrupted,completed,interrupted,completed", `${w.runs(alive).map((r) => r.status).join(" ")}, others ${JSON.stringify(tally(ts.filter((t) => t !== alive)))}`);
const first = (x) => w.runs(x)[0].status, others = ts.filter((t) => t !== alive), waited = others.filter((x) => first(x) !== "running"), t = Date.now(), asked = new Set();
const over = await until(() => { for (const x of others) if (!asked.has(x) && first(x) === "running") { asked.add(x); setTimeout(() => w.cmd("run.interrupt", { threadId: x, runId: w.runs(x)[0].id }), waited.includes(x) ? 3000 : 0); } return tally(others).interrupted === N - 1; }, 240000);
check(`once the others are stopped, the ${waited.length} that waited get their turn, and all end`, over && asked.size === N - 1, `${JSON.stringify(tally(others))} after ${((Date.now() - t) / 1000).toFixed(1)} s`);
check("nothing is left to do", await until(() => w.rows("select count(*) n from orchestration_v2_effect_outbox where status in ('pending','running')")[0].n === 0, 60000), JSON.stringify(w.rows("select status, effect_type t, count(*) n from orchestration_v2_effect_outbox where status not in ('succeeded') group by 1, 2")));
process.exit(bad ? 1 : 0);
