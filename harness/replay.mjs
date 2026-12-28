// Compares what an adapter reports with what the original's reported for the same requests.
//   node harness/replay.mjs trim TAP OUT       keeps one scenario of a tap of the original's adapter
//   node harness/replay.mjs compare WANT GOT   prints the differences; exits 1 when there are any
// Lines are {op,input,reply|fail}, {event} and {wait}. Streams may be cut into pieces differently, so each
// message, item, node and turn is compared by the states it goes through and how it ends, not piece by piece.
import { readFileSync, writeFileSync } from "node:fs";
// Reports of ours that the original makes by other means than its event stream.
const own = new Set(["provider_session.updated", "stream.failed", "usage_limits.updated", "continuation.requested"]);
const [what, a, b] = process.argv.slice(2), lines = (f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const skip = new Set(["normalizeThreadLoadModelSelection", "canReuseContextUsage", "onTurnItemDelivered", "hasPendingBackgroundWork", "hasPendingBackgroundWorkForThread", "open", "isUsageLoginCurrent"]);
if (what === "trim") {
  const out = [], waiting = {}; let last = 0, ended = 0;
  // An ACP agent serves one thread: its opening is part of the recording, its session ids count its starts.
  const acp = ["acpRegistry", "kiro"].includes(lines(a).find((l) => l.op === "open" && l.reply)?.reply.driver), starts = new Map();
  if (acp) skip.delete("open");
  const all = lines(a).map((l) => acp ? JSON.parse(JSON.stringify(l).replace(/fake-acp-([0-9a-z]+)-(\d)/g, (_, p, n) => `fake-acp-${starts.get(p) ?? (starts.set(p, starts.size + 1), starts.size)}-${n}`).replace(/\/(?!\/)[^"\\ ]*\/labs\/\w+\/proj/g, "@CWD@")) : l), mine = [all.find((l) => ["open", "ensureThread"].includes(l.op) && l.input?.threadId).input.threadId];
  for (const l of all) if (l.op === "forkThread" && l.input && JSON.stringify(l.input).includes(mine[0])) mine.push(l.input.targetThreadId ?? l.input.threadId);
  // Other threads of the shared session show up in the tap too.
  const other = (v) => { const text = JSON.stringify(v), m = text.match(/fake-[0-9a-f]{8}/g) ?? []; return !mine.some((t) => text.includes(t)) && m.some((t) => !mine.some((o) => t === `fake-${o.slice(0, 8)}`)); };
  for (const l of all) {
    if (l.op ? l.input && other(l.input) : other(l.event)) continue;
    if (l.op) {
      if (skip.has(l.op)) continue;
      if (l.input) { delete l.input.promptSuggestions; delete l.input.backgroundCompaction; const o = { op: l.op, ...(l.op === "open" ? { driver: l.input.modelSelection.instanceId === "kiro" ? "kiro" : "acpRegistry" } : {}), after: last && !["open", "ensureThread", "startTurn"].includes(l.op) ? Math.min(3000, l.at - last) : 0, input: l.input }; out.push(o); if ("reply" in l) o.reply = l.reply; else (waiting[l.op] ??= []).push(o); }
      else { const o = waiting[l.op]?.shift(); if (o) { if ("fail" in l) o.fail = l.fail; else o.reply = l.reply ?? null; } }
      last = l.at; continue;
    }
    if (!acp && l.event.type === "provider_session.updated") continue;
    out.push({ event: l.event }); if (l.event.type === "turn.terminal") ended = l.at; last = l.at;
  }
  out.push({ wait: Math.max(300, ended && last - ended + 500) });
  writeFileSync(b, out.map((o) => JSON.stringify(o)).join("\n") + "\n");
} else {
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, known = new Set(readFileSync(a, "utf8").split("\n").filter((l) => l.startsWith('{"op"')).flatMap((l) => JSON.stringify({ ...JSON.parse(l).input, requestId: "" }).match(uuid) ?? []));
  const clean = (ls) => { const ids = new Map(); return JSON.parse(JSON.stringify(ls).replace(uuid, (u) => known.has(u) ? u : ids.get(u) ?? (ids.set(u, `uuid-${ids.size}`), ids.get(u))).replace(/20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, "TIME").replace(/thread:subagent:[0-9a-f]{16}/g, (u) => own.has("provider_session.updated") ? u : ids.get(u) ?? (ids.set(u, `child-${ids.size}`), ids.get(u))).replace(/"pid":\d+/g, '"pid":0').replaceAll(process.cwd(), "HERE").replace(/\/(?!\/)[^"\\ ]*\/(labs\/\w+|t3b-acp[^\/"]*)\/proj|@CWD@/g, "HERE")); };
  const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
  const key = (e) => { const v = e.node ?? e.message ?? e.turnItem ?? e.providerTurn ?? e.providerThread ?? e.runtimeRequest ?? e.subagent ?? e.plan ?? e.appThread ?? e.providerSession; return `${e.type} ${v?.id ?? e.itemId ?? e.messageId ?? ""}`; };
  const status = (e) => (e.node ?? e.message ?? e.turnItem ?? e.providerTurn ?? e.providerThread ?? e.runtimeRequest ?? e.subagent ?? e.plan)?.status ?? e.status ?? "";
  const digest = (ls) => {
    const order = [], by = {};
    for (const { event: e } of ls) { if (!e || own.has(e.type)) continue; const k = key(e); if (!by[k]) { by[k] = { states: [], last: null, text: "" }; order.push(k); } const s = status(e); if (by[k].states.at(-1) !== s) by[k].states.push(s); if (e.type === "command_output.delta") by[k].text += e.chunk; by[k].last = e.type === "command_output.delta" ? { ...e, chunk: by[k].text } : e; }
    return { order, by };
  };
  if (/"op":"open"/.test(readFileSync(a, "utf8"))) own.delete("provider_session.updated");
  const want = clean(lines(a)), w = digest(want), bad = [];
  // Both servers wait 50 ms for more words, so a whole answer is one report, or two when the machine stalled between its words and its end.
  const early = ({ event: e }) => e && (e.node?.kind ?? e.turnItem?.type) === "assistant_message" && status(e) === "running" && w.by[key(e)]?.states.join() === "completed";
  const got = clean(lines(b)).filter((l) => !early(l)), g = digest(got);
  // The recorded server left out what a thread has not; since then it is stored as null or an empty list.
  const none = (p, x, y) => x === undefined && /providerThread\.(goal|pendingBackgroundTasks)$/.test(p) && (y === null || y?.length === 0);
  const diff = (p, x, y) => { if (none(p, x, y)) return; if (JSON.stringify(sorted(x)) === JSON.stringify(sorted(y))) return; if (x && y && typeof x === "object" && typeof y === "object") { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diff(`${p}.${k}`, x[k], y[k]); } else bad.push(`${p}\n    want ${JSON.stringify(x)?.slice(0, 700)}\n    got  ${JSON.stringify(y)?.slice(0, 700)}`); };
  const ops = (ls) => ls.filter((l) => l.op).map((l) => ("fail" in l ? { op: l.op, fail: l.fail } : { op: l.op, reply: l.reply ?? null }));
  diff("ops", ops(want), ops(got).slice(0, ops(want).length));
  for (const k of w.order) if (!g.by[k]) bad.push(`missing ${k}: ${JSON.stringify(w.by[k].last).slice(0, 500)}`); else { diff(`${k} states`, w.by[k].states, g.by[k].states); diff(k, w.by[k].last, g.by[k].last); }
  for (const k of g.order) if (!w.by[k]) bad.push(`extra ${k}: ${JSON.stringify(g.by[k].last).slice(0, 500)}`);
  const both = w.order.filter((k) => g.by[k]), same = g.order.filter((k) => w.by[k]); if (JSON.stringify(both) !== JSON.stringify(same)) { const i = both.findIndex((k, n) => k !== same[n]); bad.push(`order at ${i}: want ${both.slice(i, i + 4).join(" | ")}\n    got  ${same.slice(i, i + 4).join(" | ")}`); }
  if (bad.length) { console.log(bad.join("\n")); process.exit(1); }
}
