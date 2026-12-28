// When each event of a turn happened, by the server's own clock, from the launch request on: node harness/timeline.mjs LAB orig|blood INSTANCE MODEL "TEXT"
import { connect } from "./t3.mjs"; import { randomUUID } from "node:crypto";
const [lab, which, instanceId, model, text] = process.argv.slice(2), s = await connect(lab, which);
let project; s.stream("orchestration.subscribeShell", {}, (v) => { project ??= (v.snapshot ?? v).projects?.[0]?.id; }); await new Promise((r) => setTimeout(r, 800));
const threadId = randomUUID(), t0 = Date.now(), rows = [];
const l = await s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId, title: text, modelSelection: { instanceId, model }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text, attachments: [] } });
const t1 = Date.now();
s.stream("orchestration.subscribeThread", { threadId, afterSequence: l.value.sequence }, (v) => { if (v.event) rows.push([Date.now() - t0, Date.parse(v.event.occurredAt ?? v.event.createdAt) - t0, v.event.type, v.event.payload?.status ?? "", v.event.payload?.type ?? v.event.payload?.startupPhase ?? ""]); });
await new Promise((r) => setTimeout(r, Number(process.env.MS ?? 3000)));
console.log(`${which}: launch answered at ${t1 - t0} ms`); for (const r of rows) console.log(r.join("\t")); process.exit(0);
