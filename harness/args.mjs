// Sends every agent tool calls with one or more wrong arguments, to both servers of a lab, and shows where the refusals differ.
//   node harness/args.mjs LAB [ROUNDS] [SEED] [TOOL]
import { readFileSync } from "node:fs"; import { open } from "./tools.mjs";
const [lab, rounds = "20", seed = "1", only] = process.argv.slice(2);
let s = Number(seed); const rnd = (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }, pick = (a) => a[rnd(a.length)];
const text = readFileSync(new URL("../src/tool_defs.blood", import.meta.url), "utf8"), defs = text.slice(text.indexOf('r###"') + 5, text.lastIndexOf('"###')).split("\n").map((l) => l.split("\t")).filter((l) => l[5] && (!only || l[0] === only)).map((l) => [l[0], JSON.parse(l[5])]);
/** Something the node takes, or mostly. */
const good = (n) => { switch (n.k) { case "s": return pick(["a", "thread-1", "main", "https://a.invalid/x"]); case "n": return 1; case "b": return true; case "u": return undefined; case "0": return null; case "l": return n.v; case "e": return pick(n.v); case "a": return [good(n.t)]; case "|": return good(pick(n.t)); case "o": return Object.fromEntries([...(n.p ?? []).filter(([, c]) => !c.opt || !rnd(3)).map(([k, c]) => [k, good(c)]), ...(n.i ? [["key", good(n.i)]] : [])]); default: return "x"; } };
/** Something it does not take. */
const bad = (n) => { const c = pick(n.c ?? [[]]); if (rnd(2) && c[0] === "isMaxLength") return "y".repeat(c[2] + 1 + rnd(5)); if (rnd(2) && c[0] === "nonBlank") return pick(["", "  "]); if (rnd(2) && c[0] === "isPattern") return "?? !"; if (rnd(2) && /Greater|Less|Between|isInt/.test(c[0])) return pick([-1e9, 1e12, 1.5, -0.5]);
  switch (n.k) { case "s": return pick([3, {}, [], ["a"], false]); case "n": return pick(["x", {}, [1], true, "1e400"]); case "b": return pick(["yes", 3, {}, []]); case "l": case "e": return pick(["zzz", 7, {}]); case "a": return pick([{}, 3, true, n.t ? [bad(n.t)] : 5, n.t ? [good(n.t), bad(n.t), bad(n.t)] : 5]); case "|": return pick([{ zz: 1 }, 1.25, [[]], bad(pick(n.t)), "\u0000"]);
    case "o": { const o = good(n), p = pick(n.p ?? [["key", n.i]]); if (!p[1] || !rnd(6)) return pick(["x", 3, [], true]); if (n.p && !rnd(5)) { delete o[p[0]]; if (!p[1].opt) return o; } if (n.i && !n.p && !rnd(3)) return { "not a key!": good(n.i) }; o[p[0]] = bad(p[1]); if (!rnd(6)) o.extra = 1; return o; } default: return { q: undefined }; } };
const [A, B] = [await open(lab, "orig"), await open(lab, "blood")], [a, b] = [await A.agent(), await B.agent()]; let same = 0, unmerged = 0, passed = 0; const seen = new Map();
for (let i = 0; i < Number(rounds); i++) for (const [name, n] of defs) {
  if (n.k !== "o" || !n.p?.length) continue; const args = bad(n), call = { name, arguments: args };
  // Only calls that both refuse at the door are safe to send: the first server's answer decides, and most tools are harmless in a lab.
  if (/^(device_|preview_|t3_preview|ci_|pull_request|t3_feedback|request_secret|t3_workflow|t3_environment_link|t3_thread_handoff|html_)/.test(name) && typeof args === "object" && !("extra" in args)) args.extra = 1;
  const [x, y] = [JSON.stringify(await a.rpc("tools/call", call)), JSON.stringify(await b.rpc("tools/call", call))].map((t) => t.replace(/^\{"jsonrpc":"2.0","id":\d+,/, "{")); if (!x.includes("-32602")) passed++;
  const door = (t) => t.includes("-32602"); if (y.includes("' not found\"") && !door(x)) unmerged++; else if (x === y || (!door(x) && !door(y))) same++; else { const k = `${name} ${x.slice(0, 60)}`; if (!seen.has(k)) { seen.set(k, 1); console.log(`${name} ${JSON.stringify(args).slice(0, 400)}\n  orig  ${x.slice(0, 600)}\n  blood ${y.slice(0, 600)}`); } }
}
console.log(`${same} same, of them ${passed} let through; ${unmerged} let through to a tool this copy lacks; ${seen.size} kinds differ`); await A.close(); await B.close(); process.exit(0);
