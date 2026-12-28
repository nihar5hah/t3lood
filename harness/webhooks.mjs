// Compares webhook placeholders, filters and duplicate-key checks with the original's own code:  node harness/webhooks.mjs [CASES]
// It writes made-up requests and the original's answers to a folder of its own, then runs the test that reads them.
import { WORK } from "./where.mjs";
import { registerHooks } from "node:module"; import { mkdtempSync, writeFileSync, rmSync } from "node:fs"; import { spawnSync } from "node:child_process"; import { fileURLToPath, pathToFileURL } from "node:url";
const W = WORK + "/ref/t3code", dir = process.env.T3B_CASES = mkdtempSync("/tmp/t3b-webhooks-");
registerHooks({ resolve: (s, c, next) => s === "effect" ? { url: pathToFileURL(`${W}/.repos/effect/packages/effect/src/index.ts`).href, shortCircuit: true } : s.startsWith("effect/") ? { url: pathToFileURL(`${W}/.repos/effect/packages/effect/src/${s.slice(7)}.ts`).href, shortCircuit: true } : next(s, c) });
const T = await import(`${W}/apps/server/src/scheduledTasks/webhookTemplate.ts`), F = await import(`${W}/apps/server/src/scheduledTasks/webhookFilter.ts`);
const contracts = await import(`${W}/packages/contracts/src/scheduledTask.ts`).catch((e) => (console.log("contracts:", e.message.slice(0, 200)), {}));
let seed = 11; const r = (k) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % k; }, of = (l) => l[r(l.length)];
const names = ["a", "b", "items", "0", "1", "10", "01", "id", "x y", "token", "", "length", "é", "constructor", "a[]"], words = ["hi", "", "@you", "a@b", "$5 €3", "/run it", "see /etc/hosts now", "/ok", "t3-context:x", "T3-Context: y", "webhook-data-abc", "Webhoo\u212a-DATA", "line\n/cmd\nx", "\u2028/cmd", "ünï 😀", "{{body}}", "true", "12", "\\u0041", "&=+%20", "₿￥﹩"];
const value = (d) => { const k = r(d > 3 ? 6 : 9); return k === 0 ? "null" : k === 1 ? of(["true", "false"]) : k === 2 ? of(["0", "-0", "1", "-17", "1.0", "1.50", "1e3", "1E21", "1e-7", "0.000001", "0.1e-9", "9007199254740991", "9007199254740993", "-12345678901234567890", "123456789012345678901.5", "2.5e-9", "1e22", "123456.789e3", "100000000000000000000"]) : k < 6 ? JSON.stringify(of(words)) : k === 6 ? `[${Array.from({ length: r(4) }, () => value(d + 1)).join(", ")}]` : `{${Array.from({ length: r(6) }, () => `${JSON.stringify(of(names))}:${value(d + 1)}`).join(",")}}`; };
const enc = (s) => r(3) ? encodeURIComponent(s).replaceAll("%20", r(2) ? "+" : "%20") : s.replaceAll(/[\s"]/g, "_"), form = () => of(["", "", "?", "&"]) + Array.from({ length: r(5) }, () => r(5) ? `${enc(of([...names, "api_key", "sig", "Pass+Word", "%zz", "a.b"]))}=${enc(of(words))}${r(6) ? "" : "%e9%"}` : enc(of(names))).join("&");
const path = () => of(["body", "body", "body", "headers", "query", "request", "Body", "other"]) + Array.from({ length: r(5) }, () => "." + of([...names, "[]", "items[]", "a[]", "X-Test", "content-type", " a", ""])).join("");
const out = [];
for (let i = 0; i < Number(process.argv[2] ?? 5000); i++) {
  const isForm = !r(4), headers = {}; for (const h of ["x-test", "content-type", "authorization", "x-hub-signature-256", "x-event", "cookie-ish", "set-cookie", "x-t3-relay-delivery-id", "monkey", "10"]) if (r(2)) headers[h] = of(words).replaceAll(/[\n\u2028]/g, " ");
  if (isForm) headers["content-type"] = of(["application/x-www-form-urlencoded", "Application/X-WWW-Form-Urlencoded ; charset=utf-8"]); else if (r(2)) headers["content-type"] = "application/json";
  const request = { method: of(["GET", "POST"]), path: "/api/hooks/x", query: form(), headers, bodyText: isForm ? form() : r(8) ? value(0) : of(words) };
  const template = Array.from({ length: 1 + r(4) }, () => of(["", "x ", "}} ", "{{", "{ ", "\n"]) + (r(6) ? `{{${of(["", " ", "\n"])}${path()}${of(["", " "])}}}` : of(["{{a{b}}", "{{}}", "{{ }}", "plain", "{{{body.a}}}"]))).join("");
  const raw = !r(3), p = T.renderWebhookPrompt(template, request, "f00d", raw);
  const filters = Array.from({ length: 1 + r(3) }, () => { const op = of(["equals", "notEquals", "in", "startsWith", "exists"]); return { path: path().replace(/^(request|Body|other)/, "body"), op, ...(op === "exists" ? {} : op === "in" ? { value: [of(words), "1", "true"] } : { value: of([...words, "1", "0", "h"]) }) }; });
  const failed = F.findFailedWebhookFilter(filters, request);
  out.push(JSON.stringify({ request, template, raw, prompt: p.prompt, missing: p.missing, filters, failed: failed ? F.describeFailedWebhookFilter(failed) : "", dedupes: contracts.isWebhookDedupeTemplate?.(template), query: T.redactQuery(request.query) }));
}
writeFileSync(`${dir}/webhooks.txt`, out.join("\n"));
const b = spawnSync("blood", ["test", "-k", "webhooks read as", "--show-output"], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, BLOOD_NO_VERDICT_CACHE: "1" }, encoding: "utf8", timeout: 300000 });
console.log(b.status === 0 ? "same" : "DIFFERS", (b.stdout + b.stderr).trim().split("\n").slice(b.status === 0 ? -1 : -8).join("\n").slice(0, 3000)); rmSync(dir, { recursive: true, force: true }); process.exit(b.status);
