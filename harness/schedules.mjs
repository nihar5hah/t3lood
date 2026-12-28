// Compares next-run times with the original's own Schedule.ts, zone by zone:  node harness/schedules.mjs [CASES] [ZONE..]
// For each zone it writes made-up schedules and the original's answers to a folder of its own, then runs the test that reads them.
import { WORK } from "./where.mjs";
import { registerHooks } from "node:module"; import { mkdtempSync, writeFileSync, rmSync } from "node:fs"; import { spawnSync } from "node:child_process"; import { fileURLToPath, pathToFileURL } from "node:url";
const W = WORK + "/ref/t3code", self = fileURLToPath(import.meta.url), dir = process.env.T3B_CASES ??= mkdtempSync("/tmp/t3b-schedules-"), file = `${dir}/schedules.txt`;
const [n = "2000", ...given] = process.argv.slice(2);
if (process.env.SCHEDULE_CASES) {
  registerHooks({ resolve: (s, c, next) => s === "@t3tools/contracts" ? { url: "data:text/javascript,export const MIN_SCHEDULED_TASK_INTERVAL_MS=60000", shortCircuit: true } : s.startsWith("effect/") ? { url: pathToFileURL(`${W}/.repos/effect/packages/effect/src/${s.slice(7)}.ts`).href, shortCircuit: true } : next(s, c) });
  const { nextScheduledRunAt, currentFixedTimeSlot } = await import(`${W}/apps/server/src/scheduledTasks/Schedule.ts`), D = await import(`${W}/.repos/effect/packages/effect/src/DateTime.ts`);
  let seed = 7; const r = (k) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % k; }, pad = (x) => String(x).padStart(2, "0");
  // Where this zone's clock changes in 2020..2037, so half the cases fall near a change.
  const jumps = []; for (let t = Date.UTC(2020, 0), o = new Date(t).getTimezoneOffset(); t < Date.UTC(2037, 0); t += 3600000) { const p = new Date(t).getTimezoneOffset(); if (p !== o) { jumps.push(t); o = p; } }
  const out = []; const zone = D.zoneMakeLocal();
  for (let i = 0; i < Number(process.env.SCHEDULE_CASES); i++) {
    const near = jumps.length && r(2), at = near ? jumps[r(jumps.length)] + (r(5760) - 2880) * 60000 + r(60000) : Date.UTC(2020 + r(17), r(12), 1 + r(28), r(24), r(60), r(60), r(1000));
    const kind = r(6), schedule = kind === 0 ? { type: "interval", everyMs: 1 + r(9e5) * (1 + r(500)) } : kind === 1 ? { type: "once", runAt: new Date(at + (r(2000) - 1000) * 1000).toISOString() }
      : { type: "fixed_time", timeOfDay: r(3) ? `${near && r(2) ? r(4) : r(24)}:${pad(r(60))}` : (() => { const d = new Date(at - r(12) * 60000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; })(), ...(r(2) ? { weekdays: Array.from({ length: r(4) }, () => r(7)) } : {}) };
    const due = kind === 0 && r(2) ? at + r(1e6) * (r(4) ? -1000 : 1000) : undefined, from = D.setZone(D.makeUnsafe(at), zone);
    const next = nextScheduledRunAt(schedule, from, due === undefined ? undefined : D.makeUnsafe(due)), slot = currentFixedTimeSlot(schedule, from);
    out.push(JSON.stringify({ schedule, from: at, due, next: next ? D.toEpochMillis(next) : 0, slot: slot ? D.toEpochMillis(slot) : 0 }));
  }
  writeFileSync(file, out.join("\n")); process.exit(0);
}
let bad = 0;
for (const TZ of given.length ? given : ["America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Dublin", "Asia/Kolkata", "Asia/Kathmandu", "Australia/Lord_Howe", "Australia/Sydney", "America/Nuuk", "America/St_Johns", "Africa/Casablanca", "Pacific/Apia", "Pacific/Chatham", "America/Sao_Paulo", "Asia/Tehran", "America/Havana", "Asia/Gaza", "Antarctica/Troll", "UTC"]) {
  const a = spawnSync(process.execPath, [self], { env: { ...process.env, TZ, SCHEDULE_CASES: n }, encoding: "utf8", timeout: 120000 }); if (a.status) { console.log(TZ, a.stderr); process.exit(1); }
  const b = spawnSync("blood", ["test", "-k", "schedules answer as", "--show-output"], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, TZ, BLOOD_NO_VERDICT_CACHE: "1" }, encoding: "utf8", timeout: 300000 });
  console.log(TZ, b.status === 0 ? "same" : "DIFFERS", (b.stdout + b.stderr).trim().split("\n").slice(b.status === 0 ? -1 : -8).join("\n")); bad += b.status !== 0;
}
rmSync(dir, { recursive: true, force: true }); process.exit(bad);
