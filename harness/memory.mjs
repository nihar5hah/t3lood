// Whether the server's memory levels off: batches of whole turns and of requests, and the memory after each.
//   node harness/memory.mjs LAB [orig|blood] [TURNS=2000] [REQUESTS=20000] [BATCHES=8]      the threads of the first batch stay, later ones are deleted again: what lives stays the same
import { connect, labs } from "./t3.mjs"; import { spawnSync } from "node:child_process"; import { readFileSync } from "node:fs"; import { randomUUID as id } from "node:crypto";
const [lab, which = "blood", turns = "2000", requests = "20000", batches = "8"] = process.argv.slice(2), L = `${labs}/${lab}`, pid = readFileSync(`${L}/${which}.pid`, "utf8").trim(), n = Number(batches);
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), run = (c, ...a) => spawnSync(c, a, { encoding: "utf8" }).stdout;
const mem = () => { const m = run("footprint", "-p", pid).match(/Footprint: ([\d.]+) (KB|MB|GB)/); return Math.round(Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]]); };
const s = await connect(lab, which), by = { createdBy: "user", creationSource: "web" }, sel = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, own = [], bad = [];
let project; s.stream("orchestration.subscribeShell", {}, (v) => { if (v.snapshot) project ??= v.snapshot.projects.find((p) => p.workspaceRoot === `${L}/proj`)?.id; }); await wait(1500);
if (!project) { project = id(); await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: project, title: "proj", workspaceRoot: `${L}/proj` }); }
const say = async (c) => { const e = await s.call("orchestration.dispatchCommand", { commandId: id(), ...by, ...c }); if (e._tag !== "Success") throw new Error(JSON.stringify(e).slice(0, 300)); };
const turn = async (k, first) => {
  const threadId = id(); let over; const end = new Promise((r) => (over = r));
  await say({ type: "thread.create", threadId, projectId: project, title: "Memory", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null });
  const h = s.stream("orchestration.subscribeThread", { threadId }, (v) => { if (v.event?.type?.startsWith("run.") && ["completed", "failed", "cancelled"].includes(v.event.payload?.status)) over(v.event.payload.status); });
  await say({ type: "message.dispatch", threadId, messageId: id(), text: k % 4 ? "hello" : "flood 100", attachments: [], dispatchMode: { type: "start_immediately" } });
  const how = await Promise.race([end, wait(120000).then(() => "TIMEOUT")]); if (how !== "completed") bad.push(how);
  h.stop(); if (first) own.push(threadId); else await say({ type: "thread.delete", threadId });
};
const asks = [["server.getSettings", () => ({})], ["server.getConfig", () => ({})], ["orchestration.getThreadProjection", () => ({ threadId: own[Math.floor(Math.random() * own.length)] })], ["projects.searchEntries", () => ({ cwd: `${L}/proj`, query: "a", limit: 50 })]];
const ask = async (k) => { if (k % 5 === 4) { const r = await fetch(s.base + "/api/auth/session", { headers: { cookie: s.cookie } }); await r.arrayBuffer(); if (!r.ok) bad.push(r.status); return; } const [m, p] = asks[k % 5], e = await s.call(m, p()); if (e._tag !== "Success") bad.push(`${m} ${JSON.stringify(e).slice(0, 200)}`); };
const many = async (count, at, f) => { let i = 0; await Promise.all(Array.from({ length: at }, async () => { while (i < count) await f(i++); })); };
const seen = [mem()]; console.log(`at first ${seen[0]} MB`);
for (let b = 1; b <= n; b++) { const t = Date.now(); await many(Number(turns) / n, 6, (k) => turn(k, b === 1)); const mid = mem(); await many(Number(requests) / n, 16, ask); await wait(3000); seen.push(mem()); console.log(`${b * turns / n} turns ${mid} MB, ${b * requests / n} requests ${seen.at(-1)} MB, ${Math.round((Date.now() - t) / 1000)} s`); }
await wait(20000); const last = mem(), half = Math.ceil(n / 2), more = seen.at(-1) - seen[half];
console.log(`at rest ${last} MB; second half grew by ${more} MB; ${bad.length} failed ${[...new Set(bad)].slice(0, 5)}`);
process.exit(bad.length || more > seen[half] * 0.15 + 5 ? 1 : 0);
