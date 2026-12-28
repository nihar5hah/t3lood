// Writes src/issues_queries.blood: the GraphQL documents of the original's issue tracker and source control provider, as they go
// over the wire (its generator's `document` literals, joined the way effect/graphql joins them).  node harness/gen-issue-queries.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const W = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1];
const from = `${W}/ref/t3code/packages/source-control-github/src/server`;
const body = (b) => (typeof b === "string" ? b : b.join(""));
const constant = (name) => name.replace(/^T3/, "").replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase();
const out = ["/// GitHub's GraphQL documents, exactly as the original sends them. Written by harness/gen-issue-queries.mjs: do not edit.", "namespace t3.issues_queries", ""];
const linear = ["/// Linear's GraphQL documents, exactly as the original sends them. Written by harness/gen-issue-queries.mjs: do not edit.", "namespace t3.tracker_linear_queries", ""];
const files = [["issues.graphql.ts"], ["pullRequestMutations.graphql.ts", ["AddReaction", "RemoveReaction"]], ["sourceControlProvider.graphql.ts", ["PullRequestByNumber"]], ["../../../issue-tracker-linear/src/server/LinearApi.graphql.ts"]];
for (const [file, only] of files) {
  const text = readFileSync(`${from}/${file}`, "utf8"), to = file.includes("linear") ? linear : out;
  for (const [, kind, name, literal] of text.matchAll(/GraphQL\.(query|mutation)\("(\w+)", \{\n  document: (\{[\s\S]*?\n  \}),?\n/g)) {
    if (only && !only.includes(name)) continue;
    const d = new Function(`return ${literal}`)();
    const vars = (d.variables ?? []).map((v) => `$${v.name}:${v.body}`).join("");
    const selections = d.selections.map((s) => s.name + body(s.body)).join("");
    const fragments = (d.fragments ?? []).map((f) => `fragment ${f.name} ${body(f.body)}`).join("");
    const doc = `${kind} ${name}${vars ? `(${vars})` : ""}{${kind === "query" && to === out ? "rateLimit{cost} " : ""}${selections}}${fragments}`;
    to.push(`pub const ${constant(name)}: str = ${JSON.stringify(doc).replaceAll("$", "$$$$")}`);
  }
}
writeFileSync(join(here, "../src/issues_queries.blood"), out.join("\n") + "\n");
writeFileSync(join(here, "../src/tracker_linear_queries.blood"), linear.join("\n") + "\n");
