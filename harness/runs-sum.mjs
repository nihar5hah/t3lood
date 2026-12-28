// After `runs.mjs LAB diff ...`: what differs per scenario, ignoring order.  node harness/runs-sum.mjs LAB SCENARIO...
import { readFileSync } from "node:fs"; import { labs } from "./t3.mjs";
const [lab, ...names] = process.argv.slice(2);
const count = (l) => l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
const paths = (v, p = "") => v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v).flatMap(([k, x]) => paths(x, `${p}.${k}`)) : [p + (typeof v === "string" && (p.endsWith(".failure.message") || v.length < 24 && !v.includes("<")) ? `=${v}` : `:${v === null ? "null" : typeof v}`)];
const facts = (f) => { const l = readFileSync(f, "utf8").trim().split("\n"), out = [];
  for (const x of l) { const t = x.split(" "); if (x[0] === "#") out.push(x.slice(0, 200)); else if (x[0] === "E") { out.push(`E ${t[1]}`); const j = x.indexOf(" {", x.indexOf("} ")); try { for (const p of paths(JSON.parse(x.slice(j)))) out.push(`   ${t[1]}${p}`); } catch {} } else out.push(`${t[0]} ${t[1]} ${x[0] === "F" ? t.slice(3, 5).join(" ") : t.slice(3).join(" ")}`); }
  return count(out); };
for (const n of names) { let a, b; try { a = facts(`${labs}/${lab}/${n}.orig.txt`); b = facts(`${labs}/${lab}/${n}.blood.txt`); } catch (e) { console.log(`${n}: ${e.message}`); continue; }
  const d = [...new Set([...a.keys(), ...b.keys()])].filter((k) => { const n = (x) => (a.get(x) ?? 0) - (b.get(x) ?? 0), t = k.match(/^   ([a-z-]+\.[a-z-]+)/)?.[1]; return n(k) !== 0 && (!t || n(k) !== n("E " + t)); }).map((k) => `  ${k}  orig ${a.get(k) ?? 0} blood ${b.get(k) ?? 0}`);
  console.log(`${n}: ${d.length ? "\n" + d.slice(0, 40).join("\n") : "SAME"}`); }
