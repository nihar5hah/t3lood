// What the streams about pull requests say, on one lab server or both: node harness/pulls-live.mjs LAB orig|blood|diff
// Ids, times and stream names are replaced, so the two outputs compare line by line.
import { connect, labs } from "./t3.mjs"; import { randomUUID as id } from "node:crypto";
const [lab, mode = "diff"] = process.argv.slice(2), P = "00000000-0000-4000-8000-0000000000a1", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), r = (number, o = {}) => ({ projectId: P, repository: "acme/widgets", number, ...o });
const key = { host: "github.com", repository: "acme/widgets" };
async function run(which) {
  const s = await connect(lab, which), out = [], names = new Map(), sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
  const plain = (v) => JSON.stringify(sorted(v)).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (x) => x === P ? "P" : (names.has(x) || names.set(x, `id${names.size}`), names.get(x)));
  let base = new Map(); const rel = (k, v) => { const n = typeof v === "number" ? v : v.revision; if (!base.has(k)) base.set(k, n); return typeof v === "number" ? v - base.get(k) : { ...v, revision: n - base.get(k) }; };
  await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Widgets", workspaceRoot: `${labs}/${lab}/proj` });
  const say = (x) => out.push(x), step = async (name, f, ms = 400) => { say(`## ${name}`); const x = await f?.(); if (x?._tag && x._tag !== "Success") say(plain(x)); await sleep(ms); };
  const cmd = (type, o) => s.call("orchestration.dispatchCommand", { type, commandId: id(), ...o });
  s.stream("pullRequests.subscribeRefreshes", { scoped: true }, (v) => say(`scoped ${plain(rel("s", v))}`)); s.stream("pullRequests.subscribeRefreshes", {}, (v) => say(`bare ${plain(rel("b", v))}`));
  s.stream("pullRequests.subscribeLinkedThreadRefreshes", {}, (v) => say(`linked ${plain(rel("l", v))}`)); await sleep(500);
  await step("invalidate everything", () => s.call("pullRequests.invalidate", {}));
  await step("invalidate one before its projects are known", () => s.call("pullRequests.invalidate", { reference: r(4) }));
  await step("a list", () => s.call("pullRequests.list", { state: "open" }));
  await step("invalidate one", () => s.call("pullRequests.invalidate", { reference: r(4) }));
  await step("invalidate one, other spelling", () => s.call("pullRequests.invalidate", { reference: r(4, { repository: "ACME/Widgets", host: "GitHub.com" }) }));
  await step("invalidate nobody's", () => s.call("pullRequests.invalidate", { reference: r(4, { projectId: "nobody" }) }));
  await step("invalidate viewed", () => s.call("pullRequests.invalidate", { reference: r(4), filesViewedOnly: true }));
  await step("report no change", async () => { await s.call("pullRequests.summary", r(1)); return s.call("pullRequests.reportState", { reference: r(1), state: "open", isDraft: false }); });
  await step("report merged", () => s.call("pullRequests.reportState", { reference: r(1), state: "merged" }));
  await step("report merged again", () => s.call("pullRequests.reportState", { reference: r(1), state: "merged" }));
  s.stream("pullRequests.subscribeRefreshes", { scoped: true }, (v) => say(`late scoped ${plain(rel("s", v))}`)); s.stream("pullRequests.subscribeRefreshes", {}, (v) => say(`late bare ${plain(rel("b", v))}`)); await sleep(300);
  const t = id(); names.set(t, "T");
  await step("a thread", () => cmd("thread.create", { threadId: t, projectId: P, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, createdBy: "user", creationSource: "web" }));
  await step("title without links", () => cmd("thread.metadata.update", { threadId: t, title: "T1" }));
  await step("link", () => cmd("thread.pull-request.link", { threadId: t, ...key, number: 4, url: "https://github.com/acme/widgets/pull/4", source: "manual" }));
  await step("linked threads", async () => { const x = await s.call("pullRequests.linkedThreads", r(4)); say(plain(x)); });
  await step("title", () => cmd("thread.metadata.update", { threadId: t, title: "T2" }));
  await step("same title", () => cmd("thread.metadata.update", { threadId: t, title: "T2" }));
  await step("visit", () => cmd("thread.visit", { threadId: t, visitedAt: new Date().toISOString() }));
  await step("settle", () => cmd("thread.settle", { threadId: t }));
  await step("unlink", () => cmd("thread.pull-request.unlink", { threadId: t, ...key, number: 4 }));
  await step("a turn of an agent", () => cmd("message.dispatch", { threadId: t, messageId: id(), text: "hello", attachments: [], createdBy: "user", creationSource: "web", dispatchMode: { type: "start_immediately" } }), 6000);
  await step("archive", () => cmd("thread.archive", { threadId: t }));
  await step("wait for activity", null, 11000);
  s.close(); return out;
}
if (mode !== "diff") for (const l of await run(mode)) console.log(l);
else { const a = await run("orig"), b = await run("blood"), groups = (l) => { const o = {}; let k = ""; for (const x of l) x.startsWith("## ") ? o[k = x] = [] : o[k ||= "start", k] ? o[k].push(x) : o[k] = [x]; return o; }, x = groups(a), y = groups(b); let bad = 0; for (const k of Object.keys(x)) if (JSON.stringify(x[k].sort()) !== JSON.stringify((y[k] ?? []).sort())) { bad++; console.log(`${k}\n  orig:  ${x[k].join("\n         ")}\n  blood: ${(y[k] ?? []).join("\n         ")}`); } console.log(`${Object.keys(x).length - bad} of ${Object.keys(x).length} the same`); }
process.exit(0);
