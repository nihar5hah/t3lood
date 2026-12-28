// How long each answer is kept: reads the same things again and again on both servers at once and compares when they ask GitHub. node harness/pulls-time.mjs LAB [LAST_SECOND]
import { connect, labs } from "./t3.mjs"; import { randomUUID as id } from "node:crypto"; import { readFileSync, existsSync } from "node:fs";
const [lab, last = "310"] = process.argv.slice(2), L = `${labs}/${lab}`, P = "00000000-0000-4000-8000-0000000000a1", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), r = (number, o = {}) => ({ projectId: P, repository: "acme/widgets", number, ...o });
const reads = [["list", { state: "open" }], ["list", { state: "merged" }], ["summary", r(1)], ["summary", r(3)], ["summary", r(2, { allowStale: false })], ["detail", r(4)], ["detail", r(5, { allowStale: false })], ["stack", r(6)], ["preview", r(7)], ["checks", r(9)], ["checks", r(4, { host: "github.com", expectedAccountId: "1" })], ["activity", r(13)], ["filesViewed", r(14)], ["changeBreakdown", r(15)], ["labelCandidates", r(1)], ["reviewerCandidates", r(1)], ["artifacts", r(4, { page: 1 })], ["threadComments", r(4, { threadId: "T_4_3", cursor: "MTA=" })], ["listStats", { refs: [r(3)] }], ["filterOptions", { kind: "labels" }], ["routing", r(1)], ["routingIdentity", { host: "github.com" }], ["summary", r(99)], ["DIFF", r(13)], ["DIFF", r(4, { commit: "4".padStart(40, "a") })], ["diffFileContents", r(4, { changeType: "change", oldPath: "src/a.ts", newPath: "src/a.ts" })]];
const at = [0, 6, 16, 32, 63, 72, 125, 190, 305, 330].filter((x) => x <= Number(last)), gh = (which) => existsSync(`${L}/net.${which}.jsonl`) ? readFileSync(`${L}/net.${which}.jsonl`, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => /github/.test(x.host)) : [];
async function run(which) {
  const s = await connect(lab, which), out = {}; await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Widgets", workspaceRoot: `${L}/proj` }); const began = Date.now();
  for (const t of at) {
    await sleep(Math.max(0, began + t * 1000 - Date.now()));
    for (const [m, input] of reads) {
      const n = gh(which).length; let ok;
      if (m === "DIFF") ok = String((await fetch(`${s.base}/api/pull-requests/diff`, { method: "POST", headers: { cookie: s.cookie, "content-type": "application/json" }, body: JSON.stringify(input) })).status); else ok = (await s.call(`pullRequests.${m}`, input))._tag;
      await sleep(120); out[`${t}s ${m} ${JSON.stringify(input).replace(/"projectId":"[^"]*","repository":"acme\/widgets",/g, "")}`] = `${ok}: ${gh(which).slice(n).map((x) => (x.body.match(/(?:query|mutation) (\w+)/) ?? [, x.path.replace(/\?.*/, "")])[1] + (x.status === 304 ? "(304)" : "")).sort().join(" ")}`;
    }
  }
  s.close(); return out;
}
const [a, b] = await Promise.all([run("orig"), run("blood")]); let bad = 0;
for (const k of Object.keys(a)) if (a[k] !== b[k]) { bad++; console.log(`## ${k}\n  orig:  ${a[k]}\n  blood: ${b[k]}`); }
console.log(`${Object.keys(a).length - bad} of ${Object.keys(a).length} the same`); process.exit(0);
