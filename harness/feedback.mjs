// Feedback reports on both lab servers: node harness/feedback.mjs diff|orig|blood
import { both, sleep, until } from "./flows.mjs";
await both(process.env.LAB ?? "flows", async (w, say) => {
  const mode = (m) => w.call("server.updateSettings", { patch: { agentFeedback: { mode: m } } });
  const rows = (t) => w.rows("select * from agent_feedback where thread_id = ? order by rowid", t).map((r) => ({ ...r }));
  const base = { kind: "bug", subject: "mcp__t3-code__preview_open", expected: "It opens /Users/lab/secret/file.txt", actual: `mail a@b.dev in ${w.dir}/x from proj`, workaround: "" };
  await mode("on-request");
  const a = await w.agent("long", ["bash in /tmp/some/dir with sk-ant-api03-abcdefghijkl", "bashfail", "read", "edit", "web"]), t = a.thread;
  const pending = () => until("a card", () => w.items(t, "feedback_request").find((i) => i.feedbackStatus === "pending"), 5000);
  const answer = (id, x) => w.call("agentFeedback.answerRequest", { threadId: t, turnItemId: id, ...x });
  say("unprompted while when I ask", await a.tool("t3_feedback", base));
  say("asked", await a.tool("t3_feedback", { ...base, userRequested: true, turns: 6 }));
  const c = await pending(); say("card", c);
  say("bad answer", await answer(c.id, { answer: "maybe" })); say("unknown card", await answer("turn-item:feedback-request:nope", { answer: "send" })); say("unknown thread", await w.call("agentFeedback.answerRequest", { threadId: "nope", turnItemId: c.id, answer: "send" }));
  say("send", await answer(c.id, { answer: "send", includeConversation: true })); say("sent card", w.item(c.id)); say("again", await answer(c.id, { answer: "send" })); say("row", rows(t));
  await a.tool("t3_feedback", { ...base, subject: "gh", userRequested: true, workaround: "none" }); const d = await pending(); say("second card", d); say("decline", await answer(d.id, { answer: "decline" })); say("declined card", w.item(d.id));
  await a.tool("t3_feedback", { ...base, subject: "t3 thread list", userRequested: true, turns: 90 }); const e = await pending(); say("third card", e);
  say("over the cards", await a.tool("t3_feedback", { ...base, userRequested: true }));
  await mode("off"); say("off", await a.tool("t3_feedback", { ...base, userRequested: true })); say("send while off", await answer(e.id, { answer: "send" })); say("off card", w.item(e.id));
  await mode("auto");
  await a.tool("preview_open", { url: "x" });
  say("a failed call", await a.tool("task_status", { taskId: "nope" }));
  for (const s of ["task_status", "general", "t3_feedback"]) say(`auto ${s}`, await a.tool("t3_feedback", { ...base, subject: s }));
  say("over the turn", await a.tool("t3_feedback", base));
  say("too long", await a.tool("t3_feedback", { ...base, actual: "x".repeat(301) })); say("bad kind", await a.tool("t3_feedback", { ...base, kind: "x" }));
  say("rows", rows(t));
  await mode("on-request");
  await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t).at(-1).id }); await sleep(1000); say("no turn", await a.tool("t3_feedback", { ...base, userRequested: true }));
});
