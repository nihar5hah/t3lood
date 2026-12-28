// Watches the thread list while turns run, with the web client's options: node harness/shell-live.mjs LAB orig|blood [TURNS]
import { connect } from "./t3.mjs"; import { randomUUID } from "node:crypto";
const [lab, which, n = "3"] = process.argv.slice(2), s = await connect(lab, which), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const web = { httpSnapshotFallback: true, requestCompletionMarker: true, omitIdleSubagents: true, omitOlderSettled: true, compactShell: true, compactIds: true, acceptShellDeltas: true };
const http = await (await fetch(`${s.base}/api/orchestration/shell?omitIdleSubagents=1&omitOlderSettled=1&compactShell=1&compactIds=1`, { headers: { cookie: s.cookie, "x-t3-orchestration-protocol": "2" } })).json();
console.log("snapshot", http.snapshotSequence); const got = []; let project;
s.stream("orchestration.subscribeShell", {}, (v) => { project ??= v.snapshot?.projects?.[0]?.id; }); await sleep(500);
s.stream("orchestration.subscribeShell", { ...web, afterSequence: http.snapshotSequence }, (v) => got.push(v)).done.then((x) => console.log("EXIT", JSON.stringify(x)));
for (let i = 0; i < Number(n); i++) {
  const threadId = randomUUID(), before = got.length;
  const l = await s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId, title: `turn ${i}`, modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text: "hello", attachments: [] } });
  await sleep(2500); console.log(i, l._tag, l.value?.sequence, got.slice(before).map((v) => `${v.kind}@${v.sequence ?? v.throughSequence}`).join(" "));
}
process.exit(0);
