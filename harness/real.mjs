// Two small turns with each of this Mac's real agents on the server from real.sh:  node harness/real.mjs [claude] [codex]
import { existsSync, readFileSync, rmSync } from "node:fs";
import { world, use } from "./runs.mjs";
import { labs } from "./t3.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const w = await world("real", "blood"), proj = `${labs}/real/proj`;
let config; for (let i = 0; i < 60; i++) { config = (await w.s.call("server.getConfig", {})).value; if (config?.providers?.every((p) => p.status !== "checking")) break; await sleep(500); }
const seen = config.providers.map((p) => `${p.instanceId} ${p.status} ${p.version ?? ""} auth:${p.auth?.status} ${p.models?.length} models`); console.log(seen.join("\n"));
const want = process.argv.slice(2).length ? process.argv.slice(2) : ["claude", "codex"];
let bad = 0;
for (const [name, instanceId, re] of [["claude", "claudeAgent", /haiku/i], ["codex", "codex", /luna|mini/i]].filter(([n]) => want.includes(n))) {
  const p = config.providers.find((x) => x.instanceId === instanceId), model = (p?.models ?? []).find((m) => re.test(m.slug))?.slug ?? p?.models?.[0]?.slug;
  console.log(`\n== ${name} with ${model}`); if (!model) { bad++; continue; }
  use({ instanceId, model }); const file = `${proj}/hello-${name}.txt`; rmSync(file, { force: true });
  const t = await w.thread({ title: `${name} pass` });
  for (const [i, text] of ["Reply with exactly the word pong and nothing else.", `Create a file named hello-${name}.txt in the current folder that contains exactly the word hi, then reply with exactly: done`].entries()) {
    const at = Date.now(); await w.send(t, text); await w.until("the turn", () => { const r = w.runs(t); return r.length > i && ["completed", "failed", "interrupted", "cancelled"].includes(r[i].status); }, 180000);
    const run = w.runs(t)[i], said = w.rows("select payload_json p from orchestration_v2_projection_messages where thread_id = ?", t).map((r) => JSON.parse(r.p)).filter((m) => m.role === "assistant" && m.runId === run?.id).map((m) => m.text.trim());
    console.log(`turn ${i + 1}: ${run?.status} in ${Date.now() - at} ms, said ${JSON.stringify(said)}`, run?.status === "completed" ? "" : JSON.stringify(run).slice(0, 600));
    if (run?.status !== "completed" || !said.join(" ").toLowerCase().includes(i ? "done" : "pong")) bad++;
  }
  const ok = existsSync(file) && readFileSync(file, "utf8").trim() === "hi"; console.log("file on disk:", ok); if (!ok) bad++;
  console.log("items:", w.rows("select distinct json_extract(payload_json,'$.type') k from orchestration_v2_projection_turn_items where thread_id = ?", t).map((r) => r.k).join(", "));
}
console.log(w.log.filter((l) => !/-> ok$/.test(l)).join("\n")); process.exit(bad ? 1 : 0);
