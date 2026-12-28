// Compares the repositories both servers recognise in made-up folders: node harness/identity.mjs LAB
import { connect } from "./t3.mjs"; import { randomUUID } from "node:crypto"; import { execFileSync } from "node:child_process"; import { mkdirSync, rmSync, writeFileSync } from "node:fs";
const [lab] = process.argv.slice(2), root = `/private/tmp/t3b-${lab}/identity`, git = (d, ...a) => execFileSync("git", ["-C", d, ...a], { stdio: "pipe" });
rmSync(root, { recursive: true, force: true });
const cases = {
  none: [], https: [["origin", "https://user:pw@github.com/Me/My.App.git"]], fork: [["origin", "git@github.com:Me/App.git"], ["upstream", "https://github.com/Them/App"]],
  marked: [["origin", "git@github.com:Me/App.git"], ["zed", "https://github.com/Them/App"], "remote.zed.gh-resolved base"], gitlab: [["origin", "ssh://git@altssh.gitlab.com:443/Group/Sub/Thing.git"]],
  self: [["b", "https://git.example.invalid:8443/team/Repo.git"], ["a", "https://forgejo.example.invalid/team/Repo.git?x=1"]], local: [["origin", "../elsewhere"]], azure: [["origin", "https://me@dev.azure.com/org/Proj/_git/Repo"]],
  bitbucket: [["origin", "git@bitbucket.org:Team/Repo.git"]], stack: [["origin", "https://source.tanstack.com/@me/Repo"]], bare: "bare", folder: "folder", dirgit: [["origin", "https://git.example.invalid/a/b.git"]], odd: [["origin", "https://example.invalid/single"]], shorthand: [["origin", "github:me/app"]], cafe: [["origin", "https://git.cafe/me/repo.git"]],
};
for (const [n, c] of Object.entries(cases)) { const d = `${root}/${n}`; mkdirSync(d, { recursive: true }); if (c === "folder") continue; if (c === "bare") { git(d, "init", "-q", "--bare"); git(d, "remote", "add", "origin", "https://github.com/me/bare.git"); continue; } git(d, "init", "-q"); for (const r of c) typeof r === "string" ? git(d, "config", ...r.split(" ")) : git(d, "remote", "add", ...r); }
const seen = {};
for (const which of ["orig", "blood"]) {
  const s = await connect(lab, which), ids = {};
  for (const n of Object.keys(cases)) { ids[n] = randomUUID(); const r = await s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: ids[n], title: n, workspaceRoot: `${root}/${n}`, createdAt: new Date().toISOString() }); if (r._tag !== "Success") console.log(which, n, JSON.stringify(r).slice(0, 300)); }
  const read = async () => (await (await fetch(`${s.base}/api/projects`, { headers: { cookie: s.cookie } })).json()).projects;
  await read(); await new Promise((r) => setTimeout(r, 2500)); const all = await read();
  seen[which] = Object.fromEntries(Object.keys(cases).map((n) => [n, JSON.stringify(all.find((p) => p.id === ids[n])?.repositoryIdentity)]));
  for (const id of Object.values(ids)) await s.call("projects.mutate", { type: "project.delete", commandId: randomUUID(), projectId: id });
  s.close?.();
}
for (const n of Object.keys(cases)) console.log(n, seen.orig[n] === seen.blood[n] ? "SAME" : `\n  orig  ${seen.orig[n]}\n  blood ${seen.blood[n]}`);
process.exit(0);
