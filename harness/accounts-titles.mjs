// Thread titles and branch names through the runs part: what the model is asked, with the links of the first message looked up. Needs the runs part.
//   node harness/accounts-titles.mjs [CASE ..]      SHOW=1 prints the original's prompt
import { execFileSync } from "node:child_process"; import { randomUUID } from "node:crypto"; import { existsSync, readFileSync, writeFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, wait = (ms) => new Promise((r) => setTimeout(r, ms)), only = process.argv.slice(2), H = "https://github.com/acme/links", G = "https://gitlab.com/a/b%20c/-/";
const cases = {
  plain: "Make the button blue", links: `Look at (${H}/pull/1/files?x=1#y), ${H}/issues/3. And ${H}/issues/1`, same: `${H}/pull/1 and HTTPS://GitHub.com/acme/links/pull/1#z`, long: `${H}/issues/2`, wrong: `${H}/issues/4 ${H}/issues/9`,
  other: `https://example.invalid/acme/links/pull/1 http://github.com/acme/links/pull/1 https://github.com/acme/links/pull/0 https://github.com/acme/links`, gitlab: `<${G}issues/7> ${G}merge_requests/8`, cjk: `见 ${H}/issues/1。谢谢 ${H}/issues/3、x`, words: `${"word ".repeat(3000)}${H}/issues/1`, tree: `Name a branch for ${H}/issues/1`,
};
const sides = {}; for (const w of ["orig", "blood"]) {
  const s = await connect(process.env.LAB ?? "accounts", w); await s.call("server.updateSettings", { patch: { textGenerationModelSelection: { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, sourceControlWriterModelSelection: null } });
  let shell; const t = s.stream("orchestration.subscribeShell", {}, (v) => { shell ??= v.snapshot; }); while (!shell) await wait(50); t.stop(); let project = shell.projects.find((p) => p.workspaceRoot === `${L}/proj`)?.id;
  if (!project) { project = randomUUID(); await s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: project, title: "Lab", workspaceRoot: `${L}/proj` }); } sides[w] = { s, project };
}
const read = (f) => existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []; let bad = 0;
for (const [name, text] of Object.entries(cases).filter(([k]) => !only.length || only.includes(k))) {
  const out = {}; await Promise.all(Object.entries(sides).map(async ([w, { s, project }]) => {
    const calls = read(`${L}/calls.${w}.jsonl`).length, asked = read(`${L}/net.${w}.jsonl`).length, threadId = randomUUID(), branch = `wt-${randomUUID().slice(0, 8)}`;
    const r = await s.call("orchestration.launchThread", { commandId: randomUUID(), threadId, projectId: project, title: "New thread", generateTitle: true, modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: name === "tree" ? { type: "worktree", baseRef: "main", branchName: { type: "generated" } } : { type: "root" }, initialMessage: { text, attachments: [] } });
    if (r._tag !== "Success") console.log(name, w, JSON.stringify(r).slice(0, 400)); await wait(name === "tree" ? 9000 : 6000);
    const p = (await s.call("orchestration.getThreadProjection", { threadId })).value; await s.call("orchestration.dispatchCommand", { type: "thread.delete", commandId: randomUUID(), threadId });
    const made = read(`${L}/calls.${w}.jsonl`).slice(calls).filter((c) => c.argv.includes("--json-schema")).map((c) => ({ argv: c.argv, stdin: c.stdin, cwd: c.cwd })).sort((a, b) => a.stdin < b.stdin ? -1 : 1);
    out[w] = JSON.stringify({ title: p?.thread?.title, branch: p?.thread?.branch, made, asked: [...new Set(read(`${L}/net.${w}.jsonl`).slice(asked).filter((l) => /links/.test(l.path)).map((l) => `${l.method} ${l.host}${l.path}`)), ...read(`${L}/calls.${w}.jsonl`).slice(calls).filter((c) => c.name === "glab" && c.argv[0] === "api").map((c) => c.argv)] }, null, 1).replaceAll(`${L}/${w}/`, "BASE/").replace(/\/tmp\/[^"\\\s]*/g, "TMP").replace(/worktrees\/[^"\\]*/g, "TREE");
  }));
  if (out.orig === out.blood) console.log("same", name); else { bad++; const x = out.orig.split("\n"), y = out.blood.split("\n"); console.log("DIFF", name); for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) console.log("  orig ", x[i]?.slice(-700), "\n  blood", y[i]?.slice(-700)); } if (process.env.SHOW) console.log(out.orig);
}
console.log(bad ? `${bad} differ` : "all same"); process.exit(0);
