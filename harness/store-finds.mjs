// Adds made-up threads and messages in many scripts to a seeded database, and writes searches for them.
//   SEED=n node harness/store-finds.mjs SEED-DB COUNT OUT.jsonl DB...
import { DatabaseSync } from "node:sqlite"; import { writeFileSync } from "node:fs";
const [seed, count, out, ...targets] = process.argv.slice(2);
let state = +(process.env.SEED ?? 7); const rnd = (n) => { state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) | 0; let t = state ^ (state + Math.imul(state ^ (state >>> 7), state | 61)); return ((t ^ (t >>> 14)) >>> 0) % n; };
const pick = (v) => v[rnd(v.length)], P = "orchestration_v2_projection_", src = new DatabaseSync(seed, { readOnly: true });
const thread = src.prepare(`select * from ${P}threads where title = 'Talk'`).get(), msg = src.prepare(`select * from ${P}messages where thread_id = ? and role = 'user' limit 1`).get(thread.thread_id), project = src.prepare("select * from projection_projects limit 1").get();
const W = ["search", "Search", "thread", "threads", "drafts", "fts", "JSONSchema", "JSON", "vscode", "VS Code", "VSCode", "résumé", "resume", "re\u0301sume\u0301", "café", "cafe", "Cafeteria", "Cafe\u0301Tools", "naïve", "Łódź", "lodz", "Straße", "日本", "日本語", "検索", "全文検索", "データ", "テ\u3099ータ", "한국어", "검색", "ОШИБКА", "ошибка", "сервер", "й", "й2", "Σίσυφος", "ΣΊΣΥΦΟΣ", "किताब", "किताबें", "ภาษาไทย", "🚀", "👩‍👩‍👧", "🇮🇳🇺🇸", "👍🏽", "PR", "fix", "Fix", "bug", "the", "in", "of", "for", "a", "login", "logn", "Login", "auth", "authentication", "OAuth2", "oauth", "v2", "2fa", "utf8", "UTF-8", "node.js", ".ts", "index.ts", "foo_bar", "fooBar", "FooBarBaz", "don't", "don’t", "Julius’s", "7cafe52bb8", "a1b2c3d4e5f6", "0000", "nvme", "s", "x", "İstanbul", "istanbul", "ｆｕｌｌ", "full", "ﬁne", "#12", "ENG-12", "t3/fix-login", "C++", "c#", "**bold**", "`code`", "```ts", "```", "* item", "# Heading", "[link](https://x.y/z)", "![img](a.png)", "[a \\_b\\_](<c d>)", "\u200d", "\ufeff", "_it_", "100%", "%", "*", "?", "[", "\"q\"", "--", "NOT", "NEAR(", "https://h.example/api/hooks/wh1/s3cr3t", "https://h.example/v1/hooks/0123456789abcdef/n/tok-en%2F_1 "];
const S = [" ", " ", " ", " ", " ", " ", " ", "\n", "\n\n", "  ", " \n  ", "-", "", ", ", "\u3000", "\r\n", "\n# "];
const name = (n) => words(n).trim() || "x";
const words = (n) => { let s = ""; for (let i = 0; i < n; i++) s += (i ? pick(S) : "") + pick(W); return s; };
const now = Date.now(), DAY = 864e5, iso = (t) => new Date(t).toISOString(), ago = (d) => iso(now - Math.floor(rnd(1e6) / 1e6 * d * DAY));
const rows = [], threads = [], projects = ["Search service", "café-tools", "日本 project", "T3 login"].map((title, i) => { const id = `project-find-${i}`; rows.push(["projection_projects", { ...project, project_id: id, title, workspace_root: `/tmp/find-${i}`, deleted_at: null }]); return id; });
rows.push(["projection_projects", { ...project, project_id: "project-find-gone", title: "gone", workspace_root: "/tmp/find-gone", deleted_at: iso(now) }]);
const CJK = "\\u3041-\\u3096\\u309d-\\u309f\\u30a1-\\u30fa\\u30fc-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff";
const pairs = (text) => { const s = new Set(); for (const [r] of text.normalize("NFC").matchAll(new RegExp(`[${CJK}]{2,}`, "g"))) for (let i = 1; i < r.length; i++) s.add(r.slice(i - 1, i + 1)); return s.size ? [...s].join(" ") : null; };
const link = (n) => { const repository = pick(["acme/app", "Acme/App", "issues/tool"]); return { projectId: projects[0], repository, number: n, url: `https://${pick(["git.invalid", "lab.invalid:8443"])}/${repository}/pull/${n}${pick(["", "", "/files?w=1"])}` }; };
const queries = [];
for (let i = 0; i < +count; i++) {
  const id = `thread-find-${i.toString(16).padStart(4, "0")}-abcd`, base = JSON.parse(thread.payload_json), at = ago(60), settled = rnd(4) > 0, p = rnd(40) ? pick(projects) : "project-find-gone", wrote = pick(["user", "user", "agent", "system"]);
  const pulls = Array.from({ length: rnd(3) ? 0 : 1 + rnd(5) }, () => ({ ...link(1 + rnd(30)), projectId: undefined, host: "git.invalid", source: pick(["agent", "manual", "stack-dismissed"]), linkedAt: ago(30), stack: null, snapshot: rnd(2) ? { state: "open", title: name(3), headBranch: "a", baseBranch: "main", isDraft: false, updatedAt: rnd(4) ? ago(20) : null, syncedAt: ago(1) } : null }));
  const branchPr = rnd(4) ? null : pulls.length && rnd(2) ? (({ number, repository, url }) => ({ projectId: projects[0], number, repository, url: url.replace("/files?w=1", "") }))(pulls[0]) : link(1 + rnd(30));
  const picks = Array.from({ length: rnd(4) }, () => ({ query: pick(W).normalize("NFC").toLowerCase().slice(0, 30), at: now - rnd(40) * DAY }));
  const payload = { ...base, id, projectId: p, title: name(1 + rnd(6)), branch: pick([null, "t3/fix-login", "t3code/search-index", "t3-0a1b2c3d", "main", "feature/OAuth2"]), createdAt: at, createdBy: wrote, updatedAt: at, settledOverride: settled ? "settled" : null, settledAt: settled ? ago(40) : null, pinnedAt: rnd(8) ? null : ago(5), archivedAt: null, deletedAt: null,
    linkedPullRequest: pulls.length || rnd(6) ? null : link(1 + rnd(30)), branchPullRequest: branchPr, opens: rnd(2) ? null : rnd(12) ? { openedAt: now - rnd(30) * DAY, score: rnd(100) / 10, picks, ...(rnd(2) ? { scoredAt: now - rnd(30) * DAY } : {}) } : { openedAt: "x" } };
  if (pulls.length) payload.pullRequests = pulls; else delete payload.pullRequests;
  if (!rnd(5)) payload.issues = [{ tracker: "github", host: "git.invalid", scope: "acme/app", key: "12", projectId: p, url: `https://git.invalid/acme/app/issues/${1 + rnd(20)}`, source: "manual", linkedAt: at, displayKey: pick(["#12", "ENG-12", "ENG-7"]), title: name(2) }];
  payload.lineage = { ...base.lineage, rootThreadId: id, ...(rnd(25) ? {} : { sideChat: true }) };
  rows.push([P + "threads", { ...thread, thread_id: id, project_id: p, title: payload.title, created_at: at, updated_at: at, payload_json: JSON.stringify(payload), archived_at: rnd(30) ? null : at }]);
  threads.push(id);
  for (let m = 0, n = rnd(7); m < n; m++) {
    const mid = `${rnd(40) ? "message" : "async-answer:"}-find-${i}-${m}`, role = pick(["user", "assistant"]), when = ago(60), by = role === "user" ? pick(["user", "user", "user", "agent"]) : "agent", text = words(rnd(3) ? 1 + rnd(12) : 40 + rnd(200)) || "x";
    rows.push([P + "messages", { ...msg, message_id: mid, thread_id: id, run_id: null, node_id: null, role, streaming: rnd(30) ? 0 : 1, created_at: when, updated_at: when, search_text: null, cjk_bigrams: pairs(text), payload_json: JSON.stringify({ ...JSON.parse(msg.payload_json), id: mid, threadId: id, runId: null, nodeId: null, role, text, streaming: false, createdBy: by, createdAt: when, updatedAt: when }) }]);
  }
}
const typo = (w) => { const v = [...w], i = rnd(v.length), k = rnd(4); if (k === 0) v.splice(i, 1); else if (k === 1) v.splice(i, 0, "e"); else if (k === 2) v[i] = "k"; else if (i + 1 < v.length) [v[i], v[i + 1]] = [v[i + 1], v[i]]; return v.join(""); };
const ask = () => { const k = rnd(12); if (k < 3) return pick(W); if (k < 6) return pick(W) + " " + pick(W); if (k === 6) return `"${pick(W)} ${pick(W)}"`; if (k === 7) return typo(pick(W)); if (k === 8) return pick(W).slice(0, 1 + rnd(5)); if (k === 9) return pick(["#12", "pr 7", "PR #7", "issue 12", "ENG-12", "eng-7", "acme/app#12", "https://git.invalid/acme/app/pull/7", "git.invalid/Acme/App/pull/7/files", "https://git.invalid/acme/app/issues/12#c", "thread-find-0001-abcd", "thread-find-00", "t3-0a1b2c3d", "t3-0a1b", "pull 12"]); if (k === 10) return `"${pick(W)}"`; return pick(W) + " " + pick(W) + " " + pick(W); };
for (let i = 0; i < 260; i++) {
  const query = ask().trim().slice(0, 200); if (query.length < 2) continue;
  const input = { query }; if (rnd(4) === 0) input.projectIds = [pick(projects), pick(projects)]; if (rnd(5) === 0) input.limit = 1 + rnd(50); if (rnd(6) === 0) input.environmentLabel = pick(["Work Mac", "Search box"]);
  if (rnd(5)) input.olderSettledBefore = iso(now - rnd(20) * DAY); if (rnd(4) === 0) input.titlesOnly = true;
  queries.push(["call", "orchestration.searchThreads", input]);
}
for (const file of targets) { const db = new DatabaseSync(file); db.exec("begin"); for (const [table, r] of rows) { const k = Object.keys(r); db.prepare(`insert or replace into ${table} (${k.join(",")}) values (${k.map(() => "?").join(",")})`).run(...k.map((x) => r[x])); } db.exec("commit"); db.close(); }
writeFileSync(out, queries.map((q) => JSON.stringify(q)).join("\n") + "\n"); console.log(rows.length, "rows", queries.length, "queries");
