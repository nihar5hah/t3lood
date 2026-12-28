// Which quiet threads settle by themselves when open pull requests should keep them ("Keep threads with pull requests"):
// node harness/pulls-settle.mjs LAB     (3 minutes; needs `lab.sh LAB remote`; stops and starts both servers to make the threads days old)
import { world } from "./runs.mjs"; import { labs } from "./t3.mjs"; import { DatabaseSync } from "node:sqlite"; import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const [lab] = process.argv.slice(2), L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sh = (...a) => execFileSync("sh", [join(dirname(fileURLToPath(import.meta.url)), "lab.sh"), lab, ...a], { stdio: "ignore" });
const ago = (days) => new Date(Date.now() - days * 864e5).toISOString(), OLD = { "merged before it began": 20, "an open one": 10, "not yet": 7.2 }; // everything else is 12 days old
async function make(which) {
  const w = await world(lab, which), t = {};
  await w.s.call("server.updateSettings", { patch: { sidebarAutoSettleKeepPullRequests: true, sidebarAutoSettleAfterDays: 7.5 } });
  // Only four branches without a pull request are looked up in one sweep: the open one comes after five others.
  for (let i = 1; i < 6; i++) t[`no pull request ${i}`] = await w.thread({ branch: `none-${i}` });
  t["an open one"] = await w.thread({ branch: "change-5" }); t["merged before it began"] = await w.thread({ branch: "change-3" }); t["no branch"] = await w.thread(); t["not yet"] = await w.thread();
  t["failed while snoozed"] = await w.thread(); t["snoozed"] = await w.thread();
  await w.send(t["failed while snoozed"], "fail please"); await w.idle(t["failed while snoozed"]);
  for (const n of ["compacted by an old server", "compacted by hand"]) { t[n] = await w.thread(); for (const m of ["hello", "/compact"]) { await w.send(t[n], m); await w.idle(t[n]); } }
  await sleep(3000); w.s.close(); return t;
}
const age = (which, t) => {
  const d = new DatabaseSync(`${L}/${which}/userdata/statev2.sqlite`), P = "orchestration_v2_projection_";
  for (const [name, id] of Object.entries(t)) {
    const at = ago(OLD[name] ?? 12), row = JSON.parse(d.prepare(`select payload_json p from ${P}threads where thread_id = ?`).get(id).p);
    Object.assign(row, { createdAt: at, updatedAt: at, branchPullRequest: null }); if (/snoozed/.test(name)) Object.assign(row, { snoozedAt: ago(13), snoozedUntil: ago(-9) });
    d.prepare(`update ${P}threads set payload_json = ?, updated_at = ? where thread_id = ?`).run(JSON.stringify(row), at, id);
    for (const r of d.prepare(`select run_id i, payload_json p from ${P}runs where thread_id = ?`).all(id)) d.prepare(`update ${P}runs set payload_json = ?, requested_at = ?, completed_at = ? where run_id = ?`).run(JSON.stringify({ ...JSON.parse(r.p), requestedAt: at, startedAt: at, completedAt: at }), at, at, r.i);
    d.prepare(`update ${P}messages set updated_at = ? where thread_id = ?`).run(at, id);
    // A /compact of yesterday keeps a thread only when a person sent it; servers before `idleCompaction` marked theirs as an agent's.
    if (/compacted/.test(name)) for (const m of d.prepare(`select message_id i, payload_json p from ${P}messages where thread_id = ? and json_extract(payload_json, '$.text') = '/compact'`).all(id)) d.prepare(`update ${P}messages set payload_json = ?, updated_at = ? where message_id = ?`).run(JSON.stringify({ ...JSON.parse(m.p), ...(/old server/.test(name) ? { createdBy: "agent", creationSource: "server" } : {}) }), ago(1), m.i);
  }
  d.close();
};
const git = (...a) => execFileSync("git", ["-C", `${L}/proj`, ...a], { env: { HOME: `${L}/home`, PATH: `${L}/bin:/usr/bin:/bin` }, encoding: "utf8" }).trim();
for (const b of ["change-3", "change-5", ...[1, 2, 3, 4, 5].map((i) => `none-${i}`)]) { git("push", "-q", "origin", `${git("commit-tree", "-p", "main", "-m", b, "main^{tree}")}:refs/heads/${b}`); git("branch", "-q", "--track", b, `origin/${b}`); }
const t = Object.fromEntries(await Promise.all(["orig", "blood"].map(async (x) => [x, await make(x)]))), port = (x) => readFileSync(`${L}/${x}.port`, "utf8").trim(), ports = { orig: port("orig"), blood: port("blood") };
for (const x of ["orig", "blood"]) sh("stop", x); await sleep(8000);
for (const x of ["orig", "blood"]) { age(x, t[x]); sh(x, ports[x]); }
await sleep(100000); let bad = 0;
const state = (x) => { const d = new DatabaseSync(`${L}/${x}/userdata/statev2.sqlite`, { readOnly: true }); return Object.fromEntries(Object.entries(t[x]).map(([n, id]) => { const r = JSON.parse(d.prepare("select payload_json p from orchestration_v2_projection_threads where thread_id = ?").get(id).p); return [n, `${r.settledOverride ?? "open"} ${r.settledAt ? Math.round((Date.now() - Date.parse(r.settledAt)) / 864e5) + " days ago" : ""} ${r.branchPullRequest?.number ?? ""}`]; })); };
const [a, b] = [state("orig"), state("blood")]; for (const n in a) { if (a[n] !== b[n]) bad++; console.log(`${a[n] === b[n] ? "same" : "DIFFERENT"} ${n}: ${a[n]}${a[n] === b[n] ? "" : ` | blood: ${b[n]}`}`); }
console.log(`${Object.keys(a).length - bad} of ${Object.keys(a).length} the same`); process.exit(0);
