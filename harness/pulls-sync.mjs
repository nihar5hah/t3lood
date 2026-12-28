// How linked pull requests are kept up to date without anybody asking: both servers at once, their stored links and what they asked GitHub, step by step.
// node harness/pulls-sync.mjs LAB [MINUTES]     (takes about MINUTES, 3 when not given)
import { connect, labs } from "./t3.mjs"; import { randomUUID as id } from "node:crypto"; import { readFileSync, existsSync } from "node:fs"; import http from "node:http"; import { DatabaseSync } from "node:sqlite";
const [lab, minutes = "3"] = process.argv.slice(2), L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gh = (which) => existsSync(`${L}/net.${which}.jsonl`) ? readFileSync(`${L}/net.${which}.jsonl`, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => /github/.test(x.host) && !x.path.startsWith("/lab")) : [];
const change = (which, body) => new Promise((ok, no) => { const q = http.request({ host: "127.0.0.1", port: readFileSync(`${L}/net.${which}.port`, "utf8"), path: "/lab/change", method: "POST", headers: { "x-lab-host": "github.com" } }, (r) => { r.resume(); r.on("end", ok); }); q.on("error", no); q.end(JSON.stringify(body)); });
const named = (x) => { const op = x.body.match(/(?:query|mutation) (\w+)/)?.[1], numbers = [...x.body.matchAll(/"number\d*":(\d+)/g)].map((m) => m[1]); return op ? `${op}(${numbers.sort().join(",")})` : x.path.replace(/^\/repos\/[^/]+\/[^/]+/, ""); };
const by = { createdBy: "user", creationSource: "web" };
async function run(which) {
  const s = await connect(lab, which), P = "00000000-0000-4000-8000-0000000000a1", out = [], names = new Map([[P, "P"]]), start = gh(which).length; let mark = start;
  const rows = (sql, ...a) => { const d = new DatabaseSync(`${L}/${which}/userdata/statev2.sqlite`, { readOnly: true }); try { return d.prepare(sql).all(...a); } finally { d.close(); } };
  const cmd = async (type, o) => { const r = await s.call("orchestration.dispatchCommand", { type, commandId: id(), ...o }); if (r._tag !== "Success") out.push(`refused ${type} ${JSON.stringify(r).slice(0, 300)}`); return r; };
  const plain = (v) => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (x) => names.get(x) ?? (names.set(x, `id${names.size}`), names.get(x))).replace(/("(?:linkedAt|syncedAt|startedAt|pushedAt|remarksThrough)":)"[^"]*"/g, '$1"T"').replace(/toolu_\w+/g, "TOOL").replace(new RegExp(`"${now().slice(0, 10)}T[^"]*"`, "g"), '"NOW"');
  const links = (t) => plain(JSON.parse(rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", t)[0].p).pullRequests ?? []);
  const threads = []; let seen = 0;
  const step = async (name, f, ms = 4000) => {
    await f?.(); await sleep(ms);
    out.push(`## ${name}`, `  asked: ${gh(which).slice(mark).map(named).sort().join(" ")}`); mark = gh(which).length;
    for (const [n, t] of threads) for (const l of links(t).split(/(?<=\}),(?=\{"host)/)) out.push(`  ${n}: ${l}`);
    const events = rows("select command_id c, event_type k, stream_version v, sequence q from orchestration_events where sequence > ? and command_id like 'server:pr-%' order by sequence", seen); seen = rows("select max(sequence) m from orchestration_events")[0].m ?? seen;
    out.push(`  commands: ${events.map((e) => plain(e.c).replace(/^"|"$/g, "").replace(/^(server:pr-(?:sync|stack-link):\w+:)id\d+$/, "$1ID") + " " + e.k).sort().join(" | ")}`);
  };
  const thread = async (n, o = {}) => { const t = id(); names.set(t, n); threads.push([n, t]); await cmd("thread.create", { ...by, threadId: t, projectId: P, title: n, modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, ...o }); return t; };
  const link = (threadId, number, o = {}) => cmd("thread.pull-request.link", { threadId, host: "github.com", repository: "acme/widgets", number, url: `https://github.com/acme/widgets/pull/${number}`, source: "manual", ...o });
  const now = (min = 0) => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+/, ""), M = Math.floor(Date.now() / 60000);
  await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Widgets", workspaceRoot: `${L}/proj` });
  // What an earlier run left would be read too.
  for (const { t } of rows("select thread_id t from orchestration_v2_projection_threads where deleted_at is null")) await cmd("thread.delete", { threadId: t });
  await sleep(1000); seen = rows("select max(sequence) m from orchestration_events")[0].m ?? 0; mark = gh(which).length;
  let A, B, C;
  await step("link an open one", async () => { A = await thread("A"); await link(A, 4); });
  await step("the same in another thread", async () => { B = await thread("B"); await link(B, 4); });
  await step("a merged one, one nobody has, another address", async () => { await link(B, 3); await link(B, 99); await link(B, 9, { url: "https://github.com/Acme/Widgets/pull/9/files" }); });
  await step("a member of a stack", () => link(A, 5));
  await step("the stack grows, asked again", async () => { await change(which, { stack: 50, layers: [5, 6, 7] }); await s.call("pullRequests.invalidate", { reference: { projectId: P, repository: "acme/widgets", number: 5 } }); });
  await step("dismiss a layer, ask again", async () => { await cmd("thread.pull-request.unlink", { threadId: A, host: "github.com", repository: "acme/widgets", number: 7 }); await s.call("pullRequests.invalidate", { reference: { projectId: P, host: "github.com", repository: "acme/widgets", number: 5 } }); });
  await step("a new title, reported state", async () => { await change(which, { number: 4, title: "Renamed", updatedAt: "2026-12-05T00:00:00Z" }); await s.call("pullRequests.reportState", { reference: { projectId: P, host: "github.com", repository: "acme/widgets", number: 4 }, state: "closed" }); });
  await step("no news", async () => { await s.call("pullRequests.reportState", { reference: { projectId: P, host: "github.com", repository: "acme/widgets", number: 4 }, state: "open" }); });
  await step("mergeability unknown for a moment", async () => { await change(which, { number: 4, mergeable: "UNKNOWN" }); await s.call("pullRequests.invalidate", { reference: { projectId: P, repository: "acme/widgets", number: 4 } }); });
  await step("over the rate limit", async () => { await link(B, 901); });
  await step("a server error", async () => { await link(B, 900); });
  await step("both gone again", async () => { for (const number of [901, 900]) await cmd("thread.pull-request.unlink", { threadId: B, host: "github.com", repository: "acme/widgets", number }); });
  await step("an agent opens one", async () => { C = await thread("C"); await cmd("message.dispatch", { ...by, threadId: C, messageId: id(), text: `ran ${JSON.stringify({ command: "git push && gh pr create --fill", output: "https://github.com/acme/widgets/pull/13" })}`, attachments: [], dispatchMode: { type: "start_immediately" } }); }, 9000);
  await step("an agent merges one", async () => { await change(which, { number: 13, state: "MERGED", mergedAt: "2026-12-06T00:00:00Z", closedAt: "2026-12-06T00:00:00Z", updatedAt: "2026-12-06T00:00:00Z" }); await cmd("message.dispatch", { ...by, threadId: C, messageId: id(), text: `ran ${JSON.stringify({ command: "gh pr merge 13", output: "Merged" })}`, attachments: [], dispatchMode: { type: "start_immediately" } }); }, 9000);
  await step("settle", async () => { await change(which, { number: 9, title: "Seen when settling" }); await cmd("thread.settle", { threadId: B }); });
  await step("one that somebody works on", async () => { await change(which, { number: 5, updatedAt: now() }); await s.call("pullRequests.invalidate", { reference: { projectId: P, host: "github.com", repository: "acme/widgets", number: 5 } }); });
  await step("changed while nobody asks", async () => { await change(which, { number: 5, title: "Found by the clock", updatedAt: now() }); await change(which, { number: 9, title: "Not seen" }); }, 60000 * Number(minutes));
  for (const [, t] of threads) await cmd("thread.delete", { threadId: t }); s.close(); return out;
}
const [a, b] = await Promise.all([run("orig"), run("blood")]), group = (l) => { const o = {}; let k = "start"; for (const x of l) x.startsWith("## ") ? o[k = x] = [] : (o[k] ??= []).push(x); return o; }, x = group(a), y = group(b); let bad = 0;
for (const k of Object.keys(x)) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) { bad++; console.log(k); x[k].forEach((l, i) => { if (l !== y[k]?.[i]) console.log(` orig: ${l}\n blood:${y[k]?.[i]}`); }); }
if (process.env.SHOW) console.log(a.join("\n")); console.log(`${Object.keys(x).length - bad} of ${Object.keys(x).length} the same`); process.exit(0);
