// Runs agent scenarios through a lab server, one new thread each, as the web client would.
//   node harness/drive.mjs LAB orig|blood PROVIDER[:MODEL] SCENARIO[@MODE][+DECISION]...
// MODE is a runtime mode (default approval-required), DECISION an approval decision (default accept).
// AFTER=fork|rollback|detach does that once the turns ended, then sends "hello" (to the fork).
// "hang" is stopped after a second, "steer" gets a steer, "a|b" sends b as a second turn once a ended.
import { connect, labs } from "./t3.mjs";
import { randomUUID } from "node:crypto";
const [lab, which, provider, ...wanted] = process.argv.slice(2), [instanceId, model = "gpt-5.4"] = provider.split(":");
const s = await connect(lab, which), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (tag, p) => { const r = await Promise.race([s.call(tag, p), sleep(20000).then(() => "no answer")]); if (r?._tag !== "Success") throw new Error(`${tag}: ${JSON.stringify(r)?.slice(0, 600)}`); return r.value; };
const command = (c) => call("orchestration.dispatchCommand", { commandId: randomUUID(), ...c });
const { projectId } = await (async () => {
  let shell; const w = s.stream("orchestration.subscribeShell", {}, (v) => { shell ??= v.snapshot; }); while (!shell) await sleep(20); w.stop();
  if (shell.projects[0]) return { projectId: shell.projects[0].id };
  const id = randomUUID(), root = `${labs}/${lab}/proj`;
  await call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: id, title: "Lab", workspaceRoot: root });
  return { projectId: id };
})();
const read = (threadId) => call("orchestration.getThreadProjection", { threadId });
for (const one of wanted) {
  const [, text, mode = "approval-required", decision = "accept"] = one.match(/^([^@+]*)(?:@([\w-]+))?(?:\+(\w+))?$/), turns = text.split("|"), threadId = randomUUID();
  const settings = { modelSelection: { instanceId, model, ...(process.env.OPTIONS ? { options: JSON.parse(process.env.OPTIONS) } : {}) }, runtimeMode: mode, interactionMode: process.env.INTERACTION ?? "default" };
  await call("orchestration.launchThread", { commandId: randomUUID(), threadId, projectId, title: one, generateTitle: false, ...settings, workspaceStrategy: { type: "root" }, initialMessage: { text: turns[0], attachments: [] } });
  const answered = new Set(); let next = 1, acted = false, began = Date.now(), run;
  for (; Date.now() - began < 60000; await sleep(100)) {
    const p = await read(threadId); run = p.runs.at(-1);
    for (const r of p.runtimeRequests ?? []) if (r.status === "pending" && !answered.has(r.id)) {
      answered.add(r.id);
      const input = r.kind === "user_input", questions = p.turnItems?.find((i) => i.requestId === r.id || i.id?.endsWith(r.id))?.questions ?? [];
      await command({ type: "runtime-request.respond", threadId, requestId: r.id, ...(input ? { answers: Object.fromEntries(questions.map((q) => [q.id, q.options?.[0]?.label ?? "typed"])) } : { decision }) });
    }
    if (!acted && run?.status === "running" && Date.now() - began > 1500 && turns[0].endsWith("hang")) { acted = true; await command({ type: "run.interrupt", threadId, runId: run.id }); }
    if (!acted && run?.status === "running" && Date.now() - began > 1500 && turns[0] === "steer") { acted = true; await command({ type: "message.dispatch", createdBy: "user", creationSource: "web", threadId, messageId: randomUUID(), text: "go left", attachments: [], dispatchMode: { type: "steer_active", targetRunId: run.id } }); }
    if (["completed", "failed", "interrupted", "cancelled", "error"].includes(run?.status)) {
      if (next >= turns.length) break;
      await command({ type: "message.dispatch", createdBy: "user", creationSource: "web", threadId, messageId: randomUUID(), text: turns[next++], attachments: [], modelSelection: settings.modelSelection, dispatchMode: { type: "start_immediately" } });
      await sleep(300);
    }
  }
  const after = process.env.AFTER;
  if (after) {
    await sleep(700);
    let to = threadId; const p = await read(threadId), by = { createdBy: "user", creationSource: "web" };
    if (after === "fork") { to = randomUUID(); await command({ type: "thread.fork", ...by, sourceThreadId: threadId, targetThreadId: to, sourcePoint: { type: "run", runId: p.runs[0].id } }); }
    if (after === "rollback") { const c = p.checkpoints.find((c) => c.runId === p.runs[0].id) ?? p.checkpoints[0]; await command({ type: "checkpoint.rollback", threadId, scopeId: c.scopeId, checkpointId: c.id, restoreFiles: false }); }
    if (after === "detach") await command({ type: "provider-session.detach", threadId, providerSessionId: p.providerSessions.at(-1).id });
    await sleep(1500);
    await command({ type: "message.dispatch", ...by, threadId: to, messageId: randomUUID(), text: "hello", attachments: [], modelSelection: settings.modelSelection, dispatchMode: { type: "start_immediately" } });
    await sleep(2500);
    run = (await read(to)).runs.at(-1);
  }
  await sleep(turns[0] === "background" ? 1800 : 700);
  console.log(threadId, one, run?.status, `${Date.now() - began}ms`);
}
process.exit(0);
