// Asks both lab servers the same questions and prints where the answers differ, ignoring key order.
//   node harness/store-reads.mjs LAB FILE.jsonl    each line: ["call"|"stream"|"get", tag or path, payload, ms] or ["pages"|"reach"|"work", thread, query]
import { readFileSync } from "node:fs";
import { connect } from "./t3.mjs";
const [lab, file] = process.argv.slice(2);
// Over HTTP the original writes a subagent's missing `progress` as null, which its client reads as missing.
const live = /^(traceId|updatedAt@)$/;
const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined && !(k === "progress" && v[k] === null)).sort().map((k) => [k, live.test(k) ? "*" : canon(v[k])])) : v;
const diff = (a, b, at = "", out = []) => {
  if (out.length > 12) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (Array.isArray(a) && Array.isArray(b)) { if (a.length !== b.length) out.push(`${at}: length ${a.length} / ${b.length}`); for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${at}[${i}]`, out); }
  else if (a && b && typeof a === "object" && typeof b === "object") for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`, out);
  else out.push(`${at}: ${String(JSON.stringify(a)).slice(0, 220)} / ${String(JSON.stringify(b)).slice(0, 220)}`);
  return out;
};
const get = async (s, path) => { const r = await fetch(s.base + path, { headers: { cookie: s.cookie, "x-t3-orchestration-protocol": "2" } }), body = await r.text(); try { return [r.status, JSON.parse(body)]; } catch { return [r.status, body]; } };
// Follows a thread's history: every page, the page that reaches an entry, or the work behind each folded group.
const walk = async (s, verb, id, options) => {
  const at = `/api/orchestration/threads/${id}`, first = await get(s, `${at}/bounded?${options.split("&").filter((o) => !/^(view|detach|through)/.test(o)).join("&")}`), out = [];
  let cursor = first[1].historyCursor;
  if (verb === "work") { const seen = JSON.stringify(first[1]).matchAll(/"deferredWork":(\{.*?\})/g); for (const [, w] of seen) for (let c = JSON.parse(w).cursor, n = 0; c && n < 12; n++) { const p = await get(s, `${at}/history?cursor=${encodeURIComponent(c)}&view=work&${options}`); out.push(p); c = p[1].nextCursor; } return out; }
  for (let n = 0; cursor && n < (verb === "reach" ? 1 : 40); n++) { const p = await get(s, `${at}/history?cursor=${encodeURIComponent(cursor)}&${options}`); out.push(p); cursor = p[1].nextCursor; }
  return out;
};
const ask = async (s, [verb, tag, payload, ms]) => {
  const t = performance.now();
  if (verb === "pages" || verb === "reach" || verb === "work") { const v = await walk(s, verb, tag, payload); return { v, n: JSON.stringify(v).length, t: performance.now() - t }; }
  if (verb === "get") { const v = await get(s, tag); return { v, n: JSON.stringify(v[1]).length, t: performance.now() - t }; }
  if (verb === "call") { const v = await Promise.race([s.call(tag, payload), new Promise((r) => setTimeout(r, 4000, "no answer"))]); return { v, n: JSON.stringify(v).length, t: performance.now() - t }; }
  const got = []; let last = 0; const h = s.stream(tag, payload, (v) => { got.push(v); last = performance.now() - t; }); h.done.then((x) => got.push({ EXIT: x }));
  await new Promise((r) => setTimeout(r, ms ?? 700)); h.stop(); return { v: got, n: JSON.stringify(got).length, t: last };
};
const [o, b] = [await connect(lab, "orig"), await connect(lab, "blood")];
let bad = 0;
for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
  const q = JSON.parse(line), [x, y] = await Promise.all([ask(o, q), ask(b, q)]), d = diff(canon(x.v), canon(y.v));
  if (d.length) bad++;
  console.log(`${d.length ? "DIFF" : "same"} ${line.slice(0, 200)}  ${x.n}/${y.n} bytes, ${x.t.toFixed(0)}/${y.t.toFixed(0)} ms`); for (const l of d) console.log("   " + l);
}
console.log(bad ? `${bad} differ` : "all the same"); process.exit(0);
