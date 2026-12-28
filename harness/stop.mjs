// Ends a server in the middle of work (turns only just started, twenty terminals, a hundred requests) and says how
// long it took to go. A server that has to be forced goes after four seconds: something then never heard of the end.
// Last, another program locks the database for 8 seconds in the middle of a turn: the turn still ends well.
//   node harness/stop.mjs LAB PORT [orig|blood] [ROUNDS=12]
import { execFileSync } from "node:child_process";
import { randomUUID as id } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { connect, labs } from "./t3.mjs";

const [lab, port, which = "blood", rounds = "12"] = process.argv.slice(2), dir = `${labs}/${lab}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const there = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const by = { createdBy: "user", creationSource: "web" };
const own = [];
let wrong = 0, s, project;
const start = async () => {
  execFileSync("sh", [new URL("lab.sh", import.meta.url).pathname, lab, which, port]);
  s = undefined;
  for (let i = 0; i < 150 && !s; i++) { await wait(200); s = await connect(lab, which).catch(() => undefined); }
  s.ws.onclose = s.ws.onerror = () => {};
  s.stream("orchestration.subscribeShell", {}, (v) => { project ??= v.snapshot?.projects.find((p) => p.workspaceRoot === `${dir}/proj`)?.id; });
  await wait(1000);
  if (!project) await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: project = id(), title: "proj", workspaceRoot: `${dir}/proj` });
};
const turn = async (text) => {
  const threadId = id();
  await s.call("orchestration.dispatchCommand", { ...by, commandId: id(), type: "thread.create", threadId, projectId: project, title: "Stop", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null });
  s.stream("orchestration.subscribeThread", { threadId }, () => {});
  await s.call("orchestration.dispatchCommand", { ...by, commandId: id(), type: "message.dispatch", threadId, messageId: id(), text, attachments: [], dispatchMode: { type: "start_immediately" } });
  own.push(threadId);
  return threadId;
};
const open = (readOnly) => new DatabaseSync(`${dir}/${which}/userdata/statev2.sqlite`, { readOnly });
const pid = () => Number(readFileSync(`${dir}/${which}.pid`, "utf8"));
for (let round = 0; round < Number(rounds); round++) {
  await start();
  for (const text of ["slow one", "hello", "flood 5000", "tool please", "slow one", "hello", "flood 5000", "tool please"]) await turn(text);
  for (let i = 0; i < 20; i++) s.stream("terminal.attach", { threadId: id(), terminalId: "term-1", cwd: "/tmp", cols: 80, rows: 24 }, () => {});
  for (let i = 0; i < 40; i++) for (const [m, v] of [["server.updateSettings", { patch: { addProjectBaseDirectory: `/tmp/${i}` } }], ["server.getConfig", {}], ["projects.searchEntries", { cwd: `${dir}/proj`, query: "a", limit: 50 }]]) s.call(m, v).catch(() => {});
  await wait([0, 50, 300, 1000, 2500, 5000][round % 6]);
  const from = Date.now(), server = pid();
  process.kill(server, "SIGTERM");
  while (there(server) && Date.now() - from < 40_000) await wait(20);
  const took = Date.now() - from, db = open(true);
  const failed = db.prepare("select thread_id from orchestration_v2_projection_runs where status = 'failed'").all().filter((x) => own.includes(x.thread_id)).length, whole = db.prepare("pragma integrity_check").get().integrity_check;
  db.close();
  const ok = took < 3500 && !failed && whole === "ok";
  if (!ok) wrong++;
  console.log(`${ok ? "ok  " : "BAD "} round ${round + 1}: gone after ${took} ms, ${failed} runs failed, database ${whole}`);
}
await start();
const thread = await turn("hello"), look = open(true), state = () => look.prepare("select status from orchestration_v2_projection_runs where thread_id = ?").get(thread)?.status;
while (state() !== "running") await wait(5);
const other = open(false);
other.exec("pragma busy_timeout = 5000; begin immediate");
await wait(8000);
other.exec("rollback");
for (let i = 0; i < 100 && state() === "running"; i++) await wait(100);
if (state() !== "completed") wrong++;
console.log(`${state() === "completed" ? "ok  " : "BAD "} the turn is ${state()} after another program's lock`);
process.kill(pid(), "SIGTERM");
console.log(wrong ? `${wrong} wrong` : "all right");
process.exit(wrong ? 1 : 0);
