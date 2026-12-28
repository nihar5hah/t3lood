// Compares which result schemas can be used, and which results fit them, with the original's own code:  node harness/schemas.mjs [CASES]
// It writes made-up schemas and values and the original's answers to a folder of its own, then runs the test that reads them.
import { WORK } from "./where.mjs";
import { registerHooks } from "node:module"; import { mkdtempSync, writeFileSync, rmSync } from "node:fs"; import { spawnSync } from "node:child_process"; import { fileURLToPath, pathToFileURL } from "node:url";
const W = WORK + "/ref/t3code", E = `${W}/.repos/effect/packages/effect/src`, dir = process.env.T3B_CASES = mkdtempSync("/tmp/t3b-schemas-"), to = (f) => ({ url: pathToFileURL(f).href, shortCircuit: true });
registerHooks({ resolve: (s, c, next) => s === "effect" ? to(`${E}/index.ts`) : s.startsWith("effect/") ? to(`${E}/${s.slice(7)}.ts`) : s === "@t3tools/contracts" ? to(`${W}/packages/contracts/src/index.ts`) : s.startsWith("@t3tools/shared/") ? to(`${W}/packages/shared/src/${s.slice(16)}.ts`) : next(s, c) });
const O = await import(`${W}/apps/server/src/orchestration-v2/runOutput.ts`), { runSync } = await import(`${E}/Effect.ts`);
let seed = Number(process.env.SEED ?? 7); const r = (k) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % k; }, of = (l) => l[r(l.length)];
const types = ["string", "number", "integer", "boolean", "null", "object", "array"], names = ["a", "b", "c"], plain = ["x", "", 1, 2, true, null];
/** Mostly what people write; `odd` is one time in twelve of what they get wrong. */
function schema(d) {
  if (!r(12)) return of([3, "x", null, [], {}, true, false, { not: {} }, { type: "nope" }, { type: ["string", "nope"] }, { $ref: "#/$defs/none" }, { $ref: "#" }, { $ref: "#/definitions/t" }, { $ref: 3 }, { if: {} }, { if: {}, then: {} }, { pattern: "a" }, { type: "number", pattern: "a" }, { patternProperties: {} }, { type: "object", patternProperties: { a: {} } }, { type: "string", items: { not: 1 } }, { const: [1] }, { enum: "x" }, { enum: [{}] }, { type: "array", contains: {} }, { $ref: "#/$defs/t/properties/a" }, { enum: [] }]);
  const s = {}, k = d > 2 ? r(6) : r(11), list = (n) => Array.from({ length: 1 + r(n) }, () => schema(d + 1));
  if (k < 2) { s.type = of(types.slice(0, 5)); if (s.type === "string" && !r(3)) Object.assign(s, of([{ minLength: 1 }, { minLength: 2 }, { maxLength: 2 }])); if (/number|integer/.test(s.type) && !r(3)) Object.assign(s, of([{ minimum: 2 }, { maximum: 1 }, { exclusiveMinimum: 1 }, { multipleOf: 2 }])); }
  else if (k === 2) s.enum = Array.from({ length: 1 + r(3) }, () => of(plain));
  else if (k === 3) s.const = of(plain);
  else if (k === 4) s.$ref = `#/$defs/${of(["t", "u"])}`;
  else if (k === 5) s.type = [of(types), of(types)];
  else if (k < 9) { s.type = "object"; s.properties = Object.fromEntries(names.slice(0, 1 + r(3)).map((n) => [n, schema(d + 1)])); if (r(3)) s.required = names.slice(0, 1 + r(3)); if (r(2)) s.additionalProperties = r(3) ? false : schema(d + 1); if (!r(6)) s.minProperties = 1; if (!r(8)) s.propertyNames = schema(d + 1); }
  else if (k === 9) { s.type = "array"; if (r(6)) s.items = schema(d + 1); if (!r(4)) s.prefixItems = list(2); if (!r(3)) Object.assign(s, of([{ minItems: 1 }, { maxItems: 1 }, { uniqueItems: true }])); }
  else s[of(["anyOf", "oneOf", "allOf"])] = list(3);
  if (process.env.MIX && !r(5)) s[of(["anyOf", "oneOf", "allOf"])] = list(2);
  if (!r(4)) s.description = "Said";
  return s;
}
const value = (d) => { const k = r(d > 2 ? 6 : 10); return k < 6 ? of([...plain, "xyz", 1.5, 3, false]) : k < 9 ? Object.fromEntries(names.filter(() => r(2)).map((n) => [n, value(d + 1)])) : Array.from({ length: r(3) }, () => value(d + 1)); };
const fixed = [{ items: 3 }, { type: "array", items: 3 }, { type: "object", properties: { a: 3 } }, { type: "object", additionalProperties: 3 }, { definitions: { t: {} }, $ref: "#/definitions/t" }];
const out = [], n = Number(process.argv[2] ?? 4000);
for (let i = 0; i < n; i++) {
  let s = fixed[i] ?? schema(0); if (typeof s !== "object" || !s || Array.isArray(s)) s = { properties: { a: s } };
  if (JSON.stringify(s).includes("$defs")) s = { ...s, $defs: { t: schema(1), u: schema(1) } };
  let bad; try { bad = O.outputRequestProblem(s, { text: "x" }) ?? ""; } catch (e) { bad = `THREW ${e.message}`; }
  const tried = bad ? [] : Array.from({ length: 6 }, () => { const v = value(0); let f; try { const x = runSync(O.checkOutput(s, JSON.stringify(v))); f = x._tag === "Success" ? "" : O.rejectionText(x.failure); } catch (e) { f = `THREW ${e.message}`; } return { v, said: f }; });
  out.push(JSON.stringify({ schema: s, bad, tried }));
}
writeFileSync(`${dir}/schemas.txt`, out.join("\n")); console.log(`${n} schemas, ${out.filter((l) => JSON.parse(l).bad).length} of them refused`);
if (process.env.ONLY_WRITE) process.exit(0);
const b = spawnSync("blood", ["test", "-k", "schemas judged as", "--show-output"], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, BLOOD_NO_VERDICT_CACHE: "1" }, encoding: "utf8", timeout: 600000 });
console.log(b.status === 0 ? "same" : "DIFFERS", (b.stdout + b.stderr).trim().split("\n").slice(-60).join("\n").slice(0, 9000)); rmSync(dir, { recursive: true, force: true }); process.exit(b.status);
