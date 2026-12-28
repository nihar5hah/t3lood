// Writes src/github_queries.blood: the text of every GraphQL request the original makes to GitHub, taken from its generated files.
//   node harness/gen-github.mjs            and with a LABDIR/net.orig.jsonl as argument, checks the texts against what was really asked
import { readFileSync, readdirSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), W = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1], dir = `${W}/ref/t3code/packages/source-control-github/src/server`, ops = new Map();
for (const f of readdirSync(dir).sort()) if (f.endsWith(".graphql.ts")) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/= GraphQL\.(query|mutation)\("(\w+)", \{\n  document: (\{\n[\s\S]*?\n  \}),\n/g)) {
  const d = new Function(`return ${m[3]}`)(), body = (b) => b.map((x, i) => i % 2 ? `~${x}` : x).join("");
  const kind = m[1], vars = (d.variables ?? []).map((v) => `$~${v.name}:${v.body}`).join(""), sel = d.selections.map((s) => `~~${s.name}${body(s.body ?? [])}`).join(""), frag = (d.fragments ?? []).map((x) => `fragment ${x.name} ${body(x.body)}`).join("");
  if (ops.has(m[2]) && ops.get(m[2]).join() !== [kind, vars, sel, frag].join()) console.error(`two different ${m[2]}`);
  ops.set(m[2], [kind, vars, sel, frag]);
}
export const single = (n) => { const [k, v, s, f] = ops.get(n); return `${k} ${n}${v ? `(${v})` : ""}{${s}}${f}`.replaceAll("~", ""); };
if (process.argv[2]) {
  const seen = new Set(); let bad = 0;
  for (const l of readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean)) { const x = JSON.parse(l); if (x.path !== "/graphql") continue; const q = JSON.parse(x.body).query.replace("rateLimit{cost} ", ""), n = q.match(/\w+ (\w+)/)[1]; if (seen.has(n) || q.includes("_0_")) continue; seen.add(n); if (single(n) !== q) { bad++; console.log(`${n}\n  asked ${q}\n  ours  ${single(n)}`); } }
  console.log(`${seen.size - bad} of ${seen.size} texts the same`); process.exit(bad);
}
const lit = (s) => JSON.stringify(s).replaceAll("$", "$$$$");
writeFileSync(join(here, "../src/github_queries.blood"), `/// The text of every GraphQL request the original makes to GitHub. Written by harness/gen-github.mjs; do not edit.
namespace t3.github

/// The request \`name\` for one set of variables; "" for an unknown name.
pub fn query(name: str) -> str { let (kind, vars, body, fragments) = parts(name); "$kind $name\${if vars.len > 0 { "($vars)" } else { "" }}{$body}$fragments".replace("~", "") }

/// The request \`name\` asked \`n\` times at once: variables and answers of the i-th are prefixed with \`_i_\`.
pub fn query_many(name: str, n: u64) -> str {
    let (kind, vars, body, fragments) = parts(name)
    let v = ""
    let b = ""
    for i in 0..n { v.push(vars.replace("~", "_\${i}_")); b.push(body.replace("~~\${root(body)}", "_\${i}_\${root(body)}:\${root(body)}").replace("~", "_\${i}_")) }
    "$kind $name($v){$b}$fragments"
}

/// The first field a request asks for, whose answer \`query_many\` renames.
priv fn root(body: str) -> str { let end: u64 = 2; while end < body.len && std.text.is_ascii_alnum(body.byte(end)) { end += 1 }; body[2..end].clone() }

/// Kind, variables, fields and fragments; \`~\` stands before a variable's name and \`~~\` before a top field.
priv fn parts(name: str) -> (str, str, str, str) {
    match name {
${[...ops].map(([n, p]) => `        "${n}" => (${p.map(lit).join(", ")})`).join("\n")}
        _ => ("", "", "", "")
    }
}
`);
