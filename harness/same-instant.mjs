// Things that happen in the same instant must still end: what a stop, a deletion or a leaving client used to leave behind.
//   node harness/same-instant.mjs LAB orig|blood [CHECK...]     after `node harness/agents.mjs LAB setup`; exit 1 when a check fails
// `voice` is for Blood only, as the original has no limit there. `late` fails on the original: it shows the question and the run goes on until it is answered.
import net from "node:net";
import { session } from "./t3.mjs";
import { use, world } from "./runs.mjs";
const [lab, which, ...only] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const as = (instanceId, model) => use({ instanceId, model }), w = await world(lab, which), asking = { runtimeMode: "approval-required" };
const requests = (t) => w.rows("select status from orchestration_v2_projection_runtime_requests where thread_id = ?", t).map((x) => x.status);
const stop = (t) => w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }), ask = (what, f) => w.until(what, f, 9000);
const checks = {
  // A stop that finds the run "running" while its prompt is still being put together: the agent must not get it and ask.
  async early() {
    as("acp", "fake-large"); const all = [];
    for (let i = 0; i < 12; i++) { const t = await w.thread(asking); await w.send(t, "approve"); await ask("running", () => w.runs(t)[0]?.status === "running"); await stop(t); all.push(t); }
    await sleep(4000); const open = all.filter((t) => requests(t).includes("pending")).length; return open ? `${open} of 12 stopped runs still ask` : "";
  },
  // What an agent asks after the stop reached it is answered for the user, not shown.
  async late() {
    as("acp", "fake-large"); const t = await w.thread(asking); await w.send(t, "askstopped"); await w.running(t); await stop(t); await sleep(3000);
    return requests(t).length || w.runs(t)[0].status !== "interrupted" ? `run ${w.runs(t)[0].status}, requests ${requests(t)}` : "";
  },
  // Force stop on an agent that other threads use does not wait for it to agree.
  async force() {
    as("codex", "gpt-5.4"); const other = await w.thread(); await w.send(other, "hang"); await w.running(other);
    const t = await w.thread(asking); await w.send(t, "approve"); await ask("a question", () => requests(t).includes("pending"));
    stop(t); const from = Date.now(), e = await w.call("orchestration.forceStopThread", { threadId: t }), ms = Date.now() - from; stop(other);
    return e._tag === "Success" && ms < 3000 ? "" : `${e._tag ?? e} after ${ms} ms`;
  },
  // A follow-up that a force stop lets go gets an agent of its own, not the one that still has the old turn.
  async follow() {
    as("claudeAgent", "claude-sonnet-4-6"); const t = await w.thread(asking); await w.send(t, "approve"); await ask("a question", () => requests(t).includes("pending"));
    w.send(t, "hello", { dispatchMode: { type: "steer_active", targetRunId: w.runs(t)[0].id } }); w.call("orchestration.forceStopThread", { threadId: t }); w.send(t, "hello again", { dispatchMode: { type: "queue_after_active" } });
    const well = () => w.runs(t).length > 1 && w.runs(t).slice(1).every((r) => r.status === "completed");
    return await ask("the end", well) ? "" : `its runs are ${w.runs(t).map((r) => r.status)}`;
  },
  // A thread deleted while a force stop ends its agent: the end is written down before its rows go.
  async deleted() {
    as("claudeAgent", "claude-sonnet-4-6"); const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await sleep(500);
    w.call("orchestration.forceStopThread", { threadId: t }); w.cmd("thread.delete", { threadId: t }); await sleep(8000);
    const s = w.rows("select status from orchestration_v2_projection_provider_sessions where provider_session_id like ?", `%${t}%`).map((x) => x.status).join(); return s === "stopped" ? "" : `its session is ${s}`;
  },
  // The agent's last word, that its question is taken back, may be cut short by the end of its session: the card closes all the same.
  async card() {
    as("acp", "fake-large"); const all = [];
    for (let i = 0; i < 16; i++) { const t = await w.thread(asking); await w.send(t, "approve"); await ask("a question", () => requests(t).includes("pending")); const id = w.runs(t)[0].id; await Promise.all([w.send(t, "hello", { dispatchMode: { type: "restart_active", targetRunId: id } }), stop(t), w.call("orchestration.forceStopThread", { threadId: t })]); all.push(t); }
    await sleep(3000); const open = all.filter((t) => w.rows("select 1 from orchestration_v2_projection_turn_items where thread_id = ? and status = 'waiting'", t).length).length; return open ? `${open} of 16 cards still wait` : "";
  },
  // Clients that leave during the upgrade give back what a voice stream takes.
  async voice() {
    if (which === "orig") return ""; const { base, cookie } = await session(lab, which), u = new URL(base);
    const knock = async (leave) => {
      const s = net.connect(Number(u.port), "127.0.0.1"); s.on("error", () => {}); await new Promise((r) => s.on("connect", r)); const said = new Promise((r) => { s.on("data", (d) => r(d.toString("latin1").split("\r\n")[0])); s.on("close", () => r("closed")); setTimeout(() => r("nothing"), 5000); });
      s.write(`GET /ws/voice HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: MTIzNDU2Nzg5MDEyMzQ1Ng==\r\nSec-WebSocket-Version: 13\r\nCookie: ${cookie}\r\n\r\n`);
      if (leave) await new Promise((r) => setImmediate(r)); const line = leave ? "" : await said; s.resetAndDestroy(); return line;
    };
    for (let i = 0; i < 700; i++) await knock(true); await sleep(3000); const line = await knock(false); return line.includes(" 101 ") ? "" : `after 700 quick leaves: ${line}`;
  },
};
let bad = 0; for (const k of only.length ? only : Object.keys(checks)) { const why = await checks[k](); if (why) bad++; console.log(which, k, why || "ok"); }
process.exit(bad ? 1 : 0);
