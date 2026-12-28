// Stands before the user's own glab in a lab and lets only questions through: bin/glab runs it as `node real-guard.mjs LAB-FOLDER REAL ...`.
// Whatever could change something ends with 97 and is written to refused.jsonl. `node real-guard.mjs test` checks the rules.
import { spawnSync } from "node:child_process"; import { appendFileSync, readFileSync } from "node:fs"; import assert from "node:assert";
export function reads(a, stdin) {
  if (a.length === 1 && ["--version", "version"].includes(a[0])) return true;
  if (a[0] === "auth") return a[1] === "status"; if (a[0] === "config") return a[1] === "get"; if (["mr", "repo", "issue"].includes(a[0])) return ["list", "view"].includes(a[1]);
  if (a[0] !== "api") return false;
  let method = "", body = false, graphql = a.some((x) => /^\/?graphql$/.test(x));
  for (let i = 1; i < a.length; i++) {
    const x = a[i];
    if (x === "-X" || x === "--method") method = a[++i]; else if (/^(-X|--method=)/.test(x)) method = x.replace(/^(-X=?|--method=)/, "");
    else if (/^(-f|-F|--field|--raw-field|--input|--form)/.test(x)) body = true;
  }
  if (graphql) return !/\bmutation\b/i.test(a.join("\n") + stdin) && !/@/.test(a.filter((x) => /^(query|variables)=@/.test(x)).join(""));
  return method ? method.toUpperCase() === "GET" : !body;
}
if (process.argv[2] === "test") {
  for (const a of [["--version"], ["auth", "status", "--all"], ["api", "projects/1"], ["api", "--method", "GET", "x", "-f", "a=b"], ["api", "graphql", "-f", "query=query { a }"]]) assert(reads(a, ""), a.join(" "));
  for (const a of [["auth", "login"], ["config", "set", "a", "b"], ["mr", "merge", "1"], ["mr", "create"], ["api", "x", "-f", "a=b"], ["api", "-XPOST", "x"], ["api", "--method=DELETE", "x"], ["api", "x", "--input", "-"], ["api", "graphql", "-f", "query=mutation { a }"], ["repo", "fork"]]) assert(!reads(a, ""), a.join(" "));
  assert(!reads(["api", "graphql", "--input", "-"], "mutation M { a }")); console.log("ok");
} else {
  const [L, real, ...a] = process.argv.slice(2), needs = a.some((x, i) => x === "-" || /=@?-$/.test(x)), stdin = needs ? readFileSync(0, "utf8") : "";
  const ok = reads(a, stdin); appendFileSync(`${L}/${ok ? "asked" : "refused"}.jsonl`, JSON.stringify({ a, stdin }) + "\n");
  if (!ok) { console.error("refused by the lab: this would change something"); process.exit(97); }
  const env = { ...process.env, HOME: process.env.HOME, GLAB_CHECK_UPDATE: "false" }; delete env.NODE_OPTIONS; delete env.XDG_CONFIG_HOME;
  const r = spawnSync(real, a, { env, input: needs ? stdin : undefined, stdio: [needs ? "pipe" : "ignore", "inherit", "inherit"] }); process.exit(r.status ?? 98);
}
