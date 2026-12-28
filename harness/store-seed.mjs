// Fills the original lab server with realistic state through its own commands: node harness/store-seed.mjs LAB [more]
// Needs a fake `claude` in the lab's bin/. The database it leaves is the input of store-replay.mjs.
import { randomUUID as id } from "node:crypto"; import { mkdirSync } from "node:fs"; import { dirname } from "node:path";
import { connect } from "./t3.mjs";
const lab = process.argv[2], s = await connect(lab, "orig"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const labs = (await import("node:fs")).readFileSync(new URL("./lab.env", import.meta.url), "utf8").match(/^W=(.*)$/m)[1] + "/run/labs/" + lab;
const call = async (tag, p) => { const r = await Promise.race([s.call(tag, p), sleep(20000).then(() => "timeout")]); if (r?._tag !== "Success") console.log("!!", tag, p.type, JSON.stringify(r).slice(0, 600)); return r?.value; };
const by = { createdBy: "user", creationSource: "web" };
const cmd = (type, threadId, rest = {}) => call("orchestration.dispatchCommand", { type, commandId: "cmd-" + id(), threadId, ...rest });
const model = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
const project = async (title, workspaceRoot, rest = {}) => { const projectId = "project-" + id(); await call("projects.mutate", { type: "project.create", commandId: "cmd-" + id(), projectId, title, workspaceRoot, ...rest }); return projectId; };
const thread = async (projectId, title, rest = {}) => { const t = "thread-" + id(); await cmd("thread.create", t, { ...by, projectId, title, modelSelection: model, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, ...rest }); return t; };
const say = (t, text, mode = { type: "start_immediately" }, rest = {}) => cmd("message.dispatch", t, { ...by, messageId: "message-" + id(), text, attachments: [], dispatchMode: mode, ...rest });
const shell = () => new Promise((ok) => { const st = s.stream("orchestration.subscribeShell", {}, (v) => { if (v.kind === "snapshot") { st.stop(); ok(v.snapshot); } }); });
const settle = async (t, want = ["idle", "completed", "error", "failed", "interrupted", "cancelled"]) => { for (let i = 0; i < 150; i++) { const x = (await shell()).threads.find((y) => y.id === t); if (x && want.includes(x.status) && !x.activeRunId) return x; await sleep(200); } console.log("!! still busy", t); };
if (process.argv[3] === "more") { // On top of a seeded server: the kinds of events the first round leaves out.
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString(), pr = { host: "git.invalid", repository: "acme/lab", number: 9 }, issue = { tracker: "github", host: "git.invalid", scope: "acme/lab", key: "4" };
  const root = labs + "/proj3"; mkdirSync(root, { recursive: true }); const { execFileSync: run } = await import("node:child_process"), { writeFileSync } = await import("node:fs");
  const git = (...a) => run("git", ["-C", root, "-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a], { stdio: "ignore" }); git("init", "-q", "-b", "main"); writeFileSync(root + "/a.txt", "a\n"); git("add", "."); git("commit", "-qm", "one");
  const p = await project("Third", root), t = await thread(p, "More"), proj = async (id) => call("orchestration.getThreadProjection", { threadId: id });
  for (const text of ["hello", "edit a file", "subwork please", "edit a file again"]) { await say(t, text); await sleep(400); await settle(t); }
  await cmd("thread.snooze", t, { snoozedUntil: day(1) }); await cmd("thread.unsnooze", t, { reason: "user" }); await cmd("thread.pin", t); await cmd("thread.unpin", t);
  await cmd("thread.pull-request.link", t, { ...pr, url: "https://git.invalid/acme/lab/pull/9", source: "manual" }); await cmd("thread.pull-request.link", t, { ...pr, number: 10, url: "https://git.invalid/acme/lab/pull/10", source: "agent" });
  await cmd("thread.pull-request.watch", t, { ...pr, watching: true }); await cmd("thread.pull-request.unlink", t, { ...pr, number: 10 }); await cmd("thread.pull-request.watch", t, { ...pr, watching: false });
  await cmd("thread.issue.link", t, { ...issue, projectId: p, url: "https://git.invalid/acme/lab/issues/4", displayKey: "#4", title: "It breaks", source: "manual" }); await cmd("thread.issue.link", t, { ...issue, key: "5", projectId: p, url: "https://git.invalid/acme/lab/issues/5", displayKey: "#5", title: "Other", source: "agent" }); await cmd("thread.issue.unlink", t, issue);
  await say(t, "slow work"); await sleep(1500); const runs = async () => (await proj(t)).runs.filter((r) => r.status === "queued").map((r) => r.id);
  for (const text of ["queued one", "queued two", "queued three"]) await say(t, text, { type: "queue_after_active" });
  let q = await runs(); if (q.length > 2) { await cmd("queued-run.edit", t, { runId: q[0], text: "edited" }); await cmd("queued-run.reorder", t, { runId: q[2], beforeRunId: q[0] }); await cmd("queued-run.cancel", t, { runId: q[1] }); const on = (await proj(t)).runs.find((r) => r.status === "running"); if (on) await cmd("queued-message.promote-to-steer", t, { queuedRunId: q[2], targetRunId: on.id }); }
  await sleep(1500); await cmd("thread.stop", t); await sleep(1500); await cmd("queue.resume", t); await sleep(3000); await settle(t);
  await say(t, "give data", undefined, { outputSchema: { type: "object", properties: { a: { type: "number" } } } }); await sleep(1500); await settle(t);
  const c = (await proj(t)).checkpoints; if (c.length > 1) await cmd("checkpoint.rollback", t, { scopeId: c[1].scopeId, checkpointId: c[1].id, restoreFiles: false }); await sleep(3000); await settle(t); await say(t, "hello after"); await sleep(400); await settle(t);
  await cmd("thread.metadata.update", t, { title: "More, renamed" });
  await cmd("provider.switch", t, { modelSelection: { instanceId: "claudeAgent", model: "claude-opus-4-6" } });
  const gone = await project("Gone", labs + "/home"); if (gone) await call("projects.mutate", { type: "project.delete", commandId: "cmd-" + id(), projectId: gone, force: true });
  await sleep(1500); s.close(); process.exit(0);
}
const two = labs + "/proj2"; mkdirSync(two, { recursive: true });
const p1 = await project("Lab", labs + "/proj", { scripts: [{ id: "dev", name: "Dev", command: "npm run dev", icon: "play", runOnWorktreeCreate: false }] });
const p2 = await project("Second", two);
for (const [k, v] of Object.entries({ title: "Second renamed", pinned: true, autoPull: true, defaultThreadEnvMode: "worktree" })) await call("projects.mutate", { type: "project.update", commandId: "cmd-" + id(), projectId: p2, [k]: v });
const a = await thread(p1, "Talk"), done = [];
for (const text of ["hello there", "please use a tool", "edit a file", "rich text please", "todo list", "agent please", "fail now", "many steps"]) { await say(a, text); await sleep(300); await settle(a); }
const b = await thread(p1, "Questions", { runtimeMode: "approval-required" });
await say(b, "ask me"); await sleep(2500);
const open = async (t) => { const r = await call("orchestration.getThreadProjection", { threadId: t }); return (r?.runtimeRequests ?? []).filter((q) => q.status === "pending"); };
for (const q of await open(b)) await cmd("runtime-request.respond", b, { requestId: q.id, answers: { "Which one?": "A" } });
await sleep(1500); await settle(b);
await say(b, "tool with approval"); await sleep(2500);
for (const q of await open(b)) await cmd("runtime-request.respond", b, { requestId: q.id, decision: "accept" });
await sleep(1500); await settle(b);
const c = await thread(p2, "Slow one"); await say(c, "slow work"); await sleep(1500);
await say(c, "queued message", { type: "queue_after_active" });
const cs = (await shell()).threads.find((x) => x.id === c);
if (cs?.activeRunId ?? cs?.latestRunId) await cmd("run.interrupt", c, { runId: cs.activeRunId ?? cs.latestRunId });
await sleep(1500); await settle(c);
const proj = await call("orchestration.getThreadProjection", { threadId: a });
const f = "thread-" + id(); await call("orchestration.dispatchCommand", { type: "thread.fork", commandId: "cmd-" + id(), ...by, sourceThreadId: a, targetThreadId: f, sourcePoint: { type: "run", runId: proj.runs[2].id } });
await say(f, "hello from the fork"); await sleep(500); await settle(f);
const names = ["snoozed", "pinned", "tagged", "archived", "deleted", "settled", "visited", "moved"], t = {};
for (const n of names) { t[n] = await thread(n.length % 2 ? p1 : p2, n[0].toUpperCase() + n.slice(1)); await say(t[n], "hello " + n); await sleep(200); await settle(t[n]); }
await cmd("thread.snooze", t.snoozed, { snoozedUntil: new Date(Date.now() + 864e5).toISOString() });
await cmd("thread.pin", t.pinned); await cmd("thread.pin.reorder", t.pinned, { orderKey: "a1" });
await cmd("thread.tag.set", t.tagged, { tag: "bug", tagged: true }); await cmd("thread.active.reorder", t.tagged, { orderKey: "b2" });
await cmd("thread.archive", t.archived); await cmd("thread.archive", t.moved); await cmd("thread.unarchive", t.moved);
await cmd("thread.delete", t.deleted);
await cmd("thread.settle", t.settled); await cmd("thread.settle", t.moved); await cmd("thread.unsettle", t.moved, { reason: "user" });
await cmd("thread.visit", t.visited, { visitedAt: new Date().toISOString(), opened: true }); await cmd("thread.mark-unread", t.visited);
await cmd("thread.visit", a, { visitedAt: new Date().toISOString(), opened: true });
await cmd("thread.metadata.update", t.moved, { title: "Moved and renamed", branch: "feature/x" });
await cmd("thread.pull-request.link", a, { host: "github.com", repository: "acme/lab", number: 7, url: "https://github.com/acme/lab/pull/7", source: "manual" });
await cmd("thread.auto-settle.set", t.visited, { enabled: false });
await cmd("thread.runtime-mode.set", t.visited, { runtimeMode: "approval-required" });
await cmd("thread.interaction-mode.set", t.visited, { interactionMode: "plan" });
await cmd("thread.model-selection.set", t.visited, { modelSelection: { instanceId: "claudeAgent", model: "claude-opus-4-6" } });
await sleep(1500);
const end = await shell();
console.log(end.threads.map((x) => `${x.id} ${x.status} ${x.title}`).join("\n"), "\nsequence", end.snapshotSequence);
s.close(); process.exit(0);
