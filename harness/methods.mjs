// Lists every method of the protocol (WS_METHODS and ORCHESTRATION_V2_WS_METHODS) with the source file that
// answers it, and ends with those nobody answers.
//   node harness/methods.mjs          exits 1 when a method has no handler
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), src = join(here, "../src");
const contracts = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1] + "/ref/t3code/packages/contracts/src/";
const names = (file, table) => {
  const text = readFileSync(contracts + file, "utf8"), at = text.indexOf(`export const ${table} = {`);
  if (at < 0) throw new Error(`${table} is not in ${file}`);
  return [...text.slice(at, text.indexOf("\n}", at)).matchAll(/^\s+\w+:\s*"([^"]+)"/gm)].map((m) => m[1]);
};
const methods = [...names("rpc.ts", "WS_METHODS"), ...names("orchestrationV2.ts", "ORCHESTRATION_V2_WS_METHODS")];
// Tables that name every method answer none; tests only call them.
const files = readdirSync(src).filter((f) => f.endsWith(".blood") && !/_tests\.blood$|^(scopes|auth_scopes|flows_forge|payload|payload_data|telemetry_.*|flows_worker_js)\.blood$/.test(f));
const code = files.map((f) => [f, readFileSync(join(src, f), "utf8").replace(/^\s*\/\/.*$/gm, "")]);
const quoted = (s) => `"${s.replace(/[.]/g, "\\.")}"`;
// An arm of a `match` on the tag, or a comparison with it.
const arm = (m) => new RegExp(`(^|[{|,]|=>)\\s*${quoted(m)}\\s*(\\||=>)|(tag|method|op) [!=]= ${quoted(m)}`, "m");
const missing = [];
for (const m of methods) {
  const by = code.filter(([, text]) => arm(m).test(text)).map(([f]) => f);
  if (!by.length) {
    // Some modules cut the family off (`c.tag[t3.cut.at(c.tag, "issues.".len)..c.tag.len]`, or with 7) and match on the rest, there or in a file of the same part.
    const [family, rest] = [m.slice(0, m.indexOf(".") + 1), m.slice(m.indexOf(".") + 1)];
    const parts = code.filter(([, text]) => text.includes(`c.tag[t3.cut.at(c.tag, "${family}".len)..`) || text.includes(`c.tag[t3.cut.at(c.tag, ${family.length})..`)).map(([f]) => f.replace(/[_.].*/, ""));
    by.push(...code.filter(([f, text]) => parts.includes(f.replace(/[_.].*/, "")) && arm(rest).test(text)).map(([f]) => f));
  }
  if (!by.length) missing.push(m);
  console.log(`${by.length ? "ok  " : "NONE"} ${m}  ${by.join(" ")}`);
}
console.log(`${methods.length} methods, ${missing.length} without a handler${missing.length ? ": " + missing.join(", ") : ""}`);
process.exit(missing.length ? 1 : 0);
