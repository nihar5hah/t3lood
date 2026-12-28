// Watches a thread while a message sent to it is worked on: prints what the socket brings.
//   node harness/live.mjs LAB orig|blood INSTANCE MODEL "TEXT"
import { connect } from "./t3.mjs"; import { randomUUID } from "node:crypto";
const [lab, which, instanceId, model, text] = process.argv.slice(2), s = await connect(lab, which);
const kinds = {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let project; s.stream("orchestration.subscribeShell", {}, (v) => { const p = (v.snapshot ?? v).projects?.[0]?.id; if (p) project = p; });
await sleep(800);
const threadId = randomUUID();
const launch = await s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId, title: text, modelSelection: { instanceId, model }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text, attachments: [] } });
console.log("launch", launch._tag, launch.value ? Object.keys(launch.value.projection).join(",") : JSON.stringify(launch.cause));
const t0 = Date.now(); let last = "";
// What the web client asks for (WEB=1).
const web = Object.fromEntries(["requestCompletionMarker", "acceptBoundedSnapshot", "acceptDeferredWork", "acceptDeferredTurns", "acceptCompactTurnItems", "acceptDedupedBodies", "acceptCompactIds", "acceptTextDeltas", "acceptCompactItemBodies", "acceptPrunedOffWindowMessages", "acceptHistoryGap"].map((k) => [k, true]));
const h = s.stream("orchestration.subscribeThread", { threadId, ...(process.env.WEB ? web : {}), ...(process.env.AFTER ? { afterSequence: launch.value.sequence } : {}) }, (v) => { const k = v.kind + ":" + (v.event?.type ?? ""); kinds[k] = (kinds[k] ?? 0) + 1; last = `${Date.now() - t0} ms ${k} ${JSON.stringify(v).slice(0, Number(process.env.CUT ?? 160))}`; if (process.env.ALL) console.log(last); });
h.done.then((x) => console.log("EXIT", JSON.stringify(x).slice(0, 500)));
await sleep(Number(process.env.MS ?? 6000));
console.log(kinds); console.log("last:", last); process.exit(0);
