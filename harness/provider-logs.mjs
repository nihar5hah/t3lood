// What both servers wrote to logs/provider for their last COUNT threads, side by side, without ids, times and sizes that hold them.
//   node harness/agents.mjs LAB diff AGENT NAME...; node harness/provider-logs.mjs LAB COUNT
import { readFileSync, readdirSync, statSync } from "node:fs";
import { labs } from "./t3.mjs";
const [lab, count = "1"] = process.argv.slice(2);
const read = (side) => {
  const D = `${labs}/${lab}/${side}/userdata/logs/provider/`;
  return readdirSync(D).filter((f) => f.endsWith(".log")).map((f) => [statSync(D + f).birthtimeMs, D + f]).sort((a, b) => a[0] - b[0]).slice(-count).map(([, f]) => readFileSync(f, "utf8").trim().split("\n").map((l) => l
    .replaceAll(`/${side}/`, "/SIDE/").replace(/^\[[^\]]*\]/, "[T]").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/"byteLength":\d+/g, '"byteLength":0').replace(/\b(ses|msg|prt|call|per|que|evt)_?\w+/g, "$1")));
};
const [o, b] = ["orig", "blood"].map(read);
let bad = 0;
o.forEach((x, i) => {
  const left = [...b[i] ?? []], only = x.filter((l) => { const at = left.indexOf(l); if (at >= 0) left.splice(at, 1); return at < 0; });
  bad += only.length + left.length;
  console.log(`thread ${i + 1}: ${x.length} lines and ${b[i]?.length ?? 0}, ${x.length - only.length} the same`);
  for (const l of only) console.log("  orig  " + l.slice(0, 600)); for (const l of left) console.log("  blood " + l.slice(0, 600));
});
console.log(bad ? `${bad} lines differ` : "the same"); process.exit(bad ? 1 : 0);
