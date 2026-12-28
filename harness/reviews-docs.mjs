// Writes the GraphQL documents the reviews part sends, as the original's own client prints them.
//   node harness/reviews-docs.mjs ORIGINAL_SOURCE NAMESPACE "Doc comment" OP,OP,...   prints a .blood file
//   node harness/reviews-docs.mjs ORIGINAL_SOURCE check NET.jsonl                      compares with recorded requests
import { readFileSync, readdirSync } from "node:fs";
const [src, ns, about, list] = process.argv.slice(2), dir = `${src}/packages/source-control-github/src/server`, docs = {};
for (const f of readdirSync(dir).filter((f) => f.endsWith(".graphql.ts"))) {
  const text = readFileSync(`${dir}/${f}`, "utf8");
  for (const m of text.matchAll(/export const (\w+) = GraphQL\.(query|mutation)\([\s\S]*?\n  document: (\{\n[\s\S]*?\n  \}),\n/g)) {
    const d = new Function(`return ${m[3]}`)(), one = (s) => (s.alias ? `${s.alias}:` : "") + s.name + (s.body ?? []).join("");
    const vars = d.variables.length ? `(${d.variables.map((v) => `$${v.name}:${v.body}`).join("")})` : "";
    docs[m[1]] = `${m[2]} ${m[1]}${vars}{${m[2] === "query" ? "rateLimit{cost} " : ""}${d.selections.map(one).join(" ").replaceAll("} ", "}")}}${d.fragments.map((f) => `fragment ${f.name} ${f.body.join("")}`).join("")}`;
  }
}
if (ns === "check") {
  const seen = {};
  for (const l of readFileSync(about, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))) if (l.path === "/graphql") { const q = JSON.parse(l.body).query; seen[/(?:query|mutation)\s+(\w+)/.exec(q)[1]] = q; }
  for (const n in seen) console.log(n, seen[n] === docs[n] ? "ok" : `DIFFERS\n  ${seen[n]}\n  ${docs[n]}`);
} else {
  console.log(`/// ${about}\n/// Written by harness/reviews-docs.mjs from the original's *.graphql.ts; do not edit.\nnamespace ${ns}\n\npub fn text(op: str) -> str {\n    match op {`);
  for (const n of list.split(",")) { if (!docs[n]) throw new Error(`no document ${n}`); console.log(`        "${n}" => r#"${docs[n]}"#`); }
  console.log(`        _ => ""\n    }\n}`);
}
