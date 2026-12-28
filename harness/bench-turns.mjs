// Turn times of both servers, run by run in turns, and many threads at once:
//   node harness/bench-turns.mjs LAB [RUNS=20] ["TEXT"]      medians of the launch answer, the finished run and its checkpoint
//   node harness/bench-turns.mjs LAB many [THREADS=20]       all finished, and how long the server's answers took meanwhile
import { connect } from "./t3.mjs"; import { randomUUID } from "node:crypto";
const [lab, how = "20", more] = process.argv.slice(2), many = how === "many", text = many ? "hello" : more ?? "hello";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (list, q) => { const v = [...list].sort((a, b) => a - b); return Math.round(v[Math.min(v.length - 1, Math.floor(v.length * q))] * 10) / 10; };
const open = async (which) => {
  const s = await connect(lab, which); let project;
  s.stream("orchestration.subscribeShell", {}, (v) => { project ??= (v.snapshot ?? v).projects?.find((p) => p.workspaceRoot?.endsWith("/proj"))?.id; });
  await sleep(800); return { s, project, which };
};
const turn = async ({ s, project }) => {
  const threadId = randomUUID(), t0 = performance.now();
  const l = await s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId, title: text, modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text, attachments: [] } });
  if (!l.value) throw new Error(JSON.stringify(l).slice(0, 500));
  const answer = performance.now() - t0;
  return await new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error(`no end of the turn on ${s.base}: ${seen.join(" ")}`)), 20000); let done = 0; const seen = [];
    s.stream("orchestration.subscribeThread", { threadId, afterSequence: l.value.sequence }, (v) => {
      const e = v.event; if (!e) return; seen.push(e.type);
      if (e.type === "run.updated" && e.payload.status === "completed") done ||= performance.now() - t0;
      if (e.type === "checkpoint.captured" && done) { clearTimeout(late); ok({ answer, done, checkpoint: performance.now() - t0 }); }
    });
  });
};
if (many) for (const which of ["orig", "blood"]) {
  const c = await open(which), n = Number(more ?? 20), t0 = performance.now(), pings = []; let over = false;
  const ping = (async () => { while (!over) { const t = performance.now(); await c.s.call("server.getConfig", {}); pings.push(performance.now() - t); await sleep(20); } })();
  const all = await Promise.all(Array.from({ length: n }, () => turn(c))); const took = performance.now() - t0; over = true; await ping;
  console.log(`${which}\t${n} threads in ${Math.round(took)} ms, turn median ${at(all.map((x) => x.done), .5)} max ${at(all.map((x) => x.done), 1)}; server.getConfig meanwhile median ${at(pings, .5)} p95 ${at(pings, .95)} max ${at(pings, 1)}`);
} else {
  const c = [await open("orig"), await open("blood")], got = { orig: [], blood: [] };
  for (const x of c) for (let i = 0; i < 2; i++) await turn(x);
  for (let i = 0; i < Number(how); i++) for (const x of i % 2 ? c : [...c].reverse()) { got[x.which].push(await turn(x)); await sleep(150); }
  for (const w of ["orig", "blood"]) console.log(`${w}\t${["answer", "done", "checkpoint"].map((k) => `${k} ${at(got[w].map((x) => x[k]), .5)} (p90 ${at(got[w].map((x) => x[k]), .9)})`).join("  ")}`);
}
process.exit(0);
