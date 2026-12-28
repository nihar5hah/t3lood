// Gives the long made-up threads (store-long.mjs) texts, plans and answered questions to find, and writes the searches.
//   SEED=n node harness/store-find.mjs OUT.jsonl DB [MARKDOWN-FILE...]
import { DatabaseSync } from "node:sqlite"; import { readFileSync, writeFileSync } from "node:fs";
const [out, file, ...docs] = process.argv.slice(2);
let state = +(process.env.SEED ?? 7); const rnd = (n) => { state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) | 0; let t = state ^ (state + Math.imul(state ^ (state >>> 7), state | 61)); return ((t ^ (t >>> 14)) >>> 0) % n; };
const pick = (v) => v[rnd(v.length)], T = "orchestration_v2_projection_turn_items";
const W = ["search", "Search", "thread", "résumé", "resume", "re\u0301sume\u0301", "café", "cafe", "Cafe\u0301", "naïve", "Straße", "日本", "日本語", "データ", "テ\u3099ータ", "한국어", "하\u11abn", "ОШИБКА", "ошибка", "Σίσυφος", "ΣΊΣΥΦΟΣ", "किताबें", "🚀", "👩‍👩‍👧", "👍🏽", "fix", "Fix", "the", "in", "a", "login", "don't", "don’t", "“so”", "\"so\"", "İstanbul", "istanbul", "ﬁne", "#12", "...", ",", "--", "**bold**", "`code`", "_it_", "[link](https://x.invalid/a)", "`src/a.ts:4`", "$review", "\u0301", "ä", "a\u0308", "K", "Å"];
const S = [" ", " ", " ", " ", " ", "\n", "\n\n", "  ", " \n  ", "-", "", ", ", "\u3000", "\r\n", "\u00a0", "\n# ", "\n- "];
const words = (n) => { let s = ""; for (let i = 0; i < n; i++) s += (i ? pick(S) : "") + pick(W); return s; };
const paras = docs.flatMap((f) => readFileSync(f, "utf8").split(/\n(?=#+ )/)).map((t) => t.slice(0, 4000));
const body = () => (paras.length && rnd(3) === 0 ? pick(paras) : words(1 + rnd(rnd(4) ? 12 : 80)));
const db = new DatabaseSync(file); db.exec("pragma busy_timeout = 5000; begin immediate");
const put = db.prepare(`update ${T} set type = ?, payload_json = ? where turn_item_id = ?`), items = new Map();
const base = (p, type) => ({ ...Object.fromEntries(["id", "threadId", "runId", "nodeId", "providerThreadId", "providerTurnId", "nativeItemRef", "parentItemId", "ordinal", "status", "title", "startedAt", "completedAt", "updatedAt"].map((k) => [k, p[k]])), type });
const resume = () => `This session is ${pick(["3h 5m", "5m", "3h"])} old and uses ${pick(["120,000", "12", "1200", "1,200,000"])} tokens. Compact it before continuing?`;
const answer = (p) => { const names = {}, answers = {}, files = {}, questions = [];
  for (let i = 0, n = 1 + rnd(4); i < n; i++) { const id = `q${i}`, options = ["one", "two"].map((v) => ({ label: `${pick(W)} ${v}`, description: "d", ...(rnd(2) ? { value: v } : {}) }));
    questions.push({ id, header: "H", question: pick(W), options, ...(rnd(2) ? { multiSelect: true } : {}), ...(rnd(3) ? {} : { required: true }) });
    if (rnd(4)) names[id] = rnd(9) ? words(3).trim() || "x" : resume();
    let v = pick(["one", "two", options[0].label, words(3), "", [], ["one", "two"], ["one", words(2)], { answers: ["one"] }, 7, null, "Compact and continue", ["Compact and continue"]]);
    if (!rnd(3)) { const list = Array.from({ length: 1 + rnd(2) }, (_, k) => ({ type: pick(["image", "file"]), id: `att-${i}-${k}`, name: `a ${k}.png`, mimeType: "image/png", sizeBytes: 3 })); files[id] = list; const lines = list.map((f) => `Attached ${f.type} ${JSON.stringify(f.name)}: "/tmp/x/${f.id}.png"`).join("\n");
      v = Array.isArray(v) ? [...v, lines] : typeof v === "string" ? (v ? `${v}\n\n${lines}` : lines) : v; }
    if (rnd(12)) answers[id] = v; }
  return { ...base(p, "user_input_request"), requestId: `request:${p.id}`, questions, ...(rnd(8) ? { questionAnswer: { requestId: `request:${p.id}`, ...(Object.keys(names).length ? { questionTextById: names } : {}), answers, attachmentsByQuestionId: files } } : {}) }; };
const asked = new Map();
for (const r of db.prepare(`select turn_item_id id, type, payload_json p from ${T} where thread_id like 'thread-long-%' order by thread_id, ordinal`).all()) {
  let p = JSON.parse(r.p); const list = items.get(p.threadId) ?? items.set(p.threadId, []).get(p.threadId);
  if (r.type === "user_message" || r.type === "assistant_message") {
    if (p.text) p.text = rnd(30) ? body() : pick(["Ultrathink: ", ""]) + "[User attached one or more files without additional text. Respond using the conversation context and the attached files.]";
    const q = asked.get(p.runId); if (r.type === "user_message" && p.inputIntent === "steer" && q && rnd(2)) p.messageId = `async-answer:${q}`;
  } else if (r.type === "reasoning" || (r.type === "file_change" && rnd(2))) { p = rnd(2) ? { ...base(p, "proposed_plan"), planId: `plan:${p.id}`, markdown: pick(["# ", "", "## ", "\n\n# "]) + body(), streaming: false } : answer(p); if (p.questionAnswer) asked.set(p.runId, p.requestId); }
  else if (r.type === "file_search" && !rnd(6)) p = { ...base(p, "compaction"), driver: "claudeAgent" };
  else continue;
  put.run(p.type, JSON.stringify(p), r.id); list.push(p.messageId ?? p.id);
}
db.exec("commit"); db.close();
const threads = [...items.keys()], qs = [["call", "orchestration.searchThread", { threadId: "thread-none", query: "x" }], ["stream", "orchestration.searchThreadStream", { threadId: "thread-none", query: "x" }], ["call", "orchestration.searchThread", { threadId: threads[0], query: " " }]];
for (let i = 0; i < 400; i++) {
  const threadId = pick(threads), list = items.get(threadId), k = rnd(6), query = (k < 3 ? pick(W) : k < 5 ? pick(W) + pick([" ", " ", "  ", "-", "", "\n"]) + pick(W) : pick(["e", "a", "s", ".", "o t", "one", "None", "empty", "id", "t"])).trim(); if (!query) continue;
  const input = { threadId, query, skills: rnd(3) ? [] : [{ name: "review", displayName: "Code Review" }] };
  if (!rnd(4)) input.index = rnd(40); if (!rnd(3)) input.offset = rnd(9) - 4; if (!rnd(8)) input.noneSelectedLabel = "Rien choisi";
  if (!rnd(2)) input.start = { entryId: rnd(9) ? pick(list) : "missing", occurrence: rnd(4), ...(rnd(2) ? { near: { before: words(4), after: words(4) } } : {}) };
  qs.push(rnd(3) ? ["call", "orchestration.searchThread", input] : ["stream", "orchestration.searchThreadStream", input, 250]);
}
writeFileSync(out, qs.map((q) => JSON.stringify(q)).join("\n") + "\n"); console.log(threads.length, "threads", qs.length, "searches");
