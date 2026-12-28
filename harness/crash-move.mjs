// Kills one of two linked servers with -9 while a thread moves between them, and looks where the thread is afterwards.
//   node harness/crash-move.mjs LAB:FROM LAB:TO which(from|to) ROUNDS      (FROM and TO: orig or blood; `harness/lab.sh LAB remote` first)
// It must be in exactly one place, whole, and no move may hang.
import { execFileSync } from "node:child_process"; import { existsSync, readFileSync, writeFileSync } from "node:fs"; import { fileURLToPath } from "node:url";
import { end, sleep } from "./peers.mjs"; import { labs } from "./t3.mjs";
const [from, to, victim = "from", rounds = "10"] = process.argv.slice(2);
let a = await end(from), b = await end(to), bad = 0; const lab = (e, ...x) => execFileSync(fileURLToPath(new URL("./lab.sh", import.meta.url)), [e.lab, ...x], { stdio: "ignore" });
await a.rpc("peerLinks.unlink", { environmentId: b.id }); await b.rpc("peerLinks.unlink", { environmentId: a.id }); await b.project(); await a.linkTo(b, "full-access");
const json = (e, sql, ...x) => { const r = e.sql(sql, ...x)[0]; return r && JSON.parse(r.p); }, thread = (e, id) => json(e, "select payload_json p from orchestration_v2_projection_threads where thread_id = ? and deleted_at is null", id);
for (let i = 1; i <= Number(rounds); i++) {
  const id = await a.launch("hello", { title: `Move ${i}`, workspaceStrategy: { type: "worktree", baseRef: "main" } }), tree = thread(a, id).worktreePath, words = `only here ${id}\n`; writeFileSync(`${tree}/mine.txt`, words);
  const e = victim === "from" ? a : b, moment = Math.random() * Math.random() * 4000, port = new URL(e.base).port; a.rpc("threadHandoff.start", { threadId: id, environmentId: b.id }).catch(() => {}); await sleep(moment);
  process.kill(Number(readFileSync(`${labs}/${e.lab}/${e.side}.pid`, "utf8")), "SIGKILL"); await sleep(300); try { e.s.close(); } catch {} lab(e, e.side, port);
  let back; for (let k = 0; k < 60 && !back; k++) { await sleep(500); back = await end(e.name).catch(() => undefined); } if (victim === "from") a = back; else b = back;
  let h; for (let k = 0; k < 900; k++) { h = thread(a, id)?.handoff; if (!h || h.state === "departed") break; await sleep(100); }
  await sleep(1000); const there = b.sql("select thread_id t, payload_json p from orchestration_v2_projection_threads where title = ? and deleted_at is null and payload_json like '%hreadHandoff%' or thread_id = ?", `Move ${i}`, h?.threadId ?? "").map((x) => JSON.parse(x.p)).filter((t) => t.title === `Move ${i}` && t.handoff?.state !== "departed");
  const has = (t) => t?.worktreePath && existsSync(`${t.worktreePath}/mine.txt`) && readFileSync(`${t.worktreePath}/mine.txt`, "utf8") === words, far = h?.threadId ? thread(b, h.threadId) : there[0];
  const fine = h?.state === "departed" ? has(far) : !h && has(thread(a, id)) && !far; if (!fine) bad++;
  console.log(`${i}: killed ${e.side} after ${Math.round(moment)} ms: ${h ? h.state : "stayed"}, there: ${far ? "yes" : "no"}, file here ${!!has(thread(a, id))} there ${!!has(far)}${fine ? "" : "   WRONG " + JSON.stringify({ h, id })}`);
  if (h?.state !== "departed") { await a.send(id, "hello again"); await a.settled(id); const r = a.sql("select status s from orchestration_v2_projection_runs where thread_id = ? order by ordinal desc limit 1", id)[0]; if (r.s !== "completed") { bad++; console.log("   its next turn:", r.s); } }
}
await a.rpc("peerLinks.unlink", { environmentId: b.id }); console.log(bad ? `${bad} wrong` : "all right"); process.exit(bad ? 1 : 0);
