// Project methods on one lab server, one answer per line, ids and times made stable.  node harness/projects.mjs LAB orig|blood|diff
import { WORK } from "./where.mjs";
import { connect } from "./t3.mjs";
import { randomUUID as id } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
const [lab, which] = process.argv.slice(2), labs = WORK + "/run/labs";
async function run(w) {
  const s = await connect(lab, w), dir = `${labs}/${lab}/${w}-projects-${id().slice(0, 8)}`, out = [];
  rmSync(dir, { recursive: true, force: true }); mkdirSync(`${dir}/a/sub`, { recursive: true }); mkdirSync(`${dir}/b`); mkdirSync(`${dir}/x`); writeFileSync(`${dir}/file`, "");
  execFileSync("git", ["init", "-q", `${dir}/a/sub`]);
  const call = async (tag, p) => { const e = await Promise.race([s.call(tag, p), new Promise((r) => setTimeout(() => r("TIMEOUT"), 8000))]); out.push(`${tag} ${p.type ?? ""} ${JSON.stringify(e.exit ?? e)}`); return e; };
  const m = (type, p) => call("projects.mutate", { type, commandId: id(), ...p });
  const p = id(), q = id(), script = { id: "dev", name: "Dev", command: "npm run dev", icon: "play", runOnWorktreeCreate: false };
  const c = id();
  await m("project.create", { projectId: p, title: "A", workspaceRoot: `${dir}/a/`, commandId: c });
  await m("project.create", { projectId: p, title: "A", workspaceRoot: `${dir}/a/`, commandId: c });
  await m("project.create", { projectId: p, title: "A", workspaceRoot: `${dir}/b` });
  await m("project.create", { projectId: q, title: "A2", workspaceRoot: `${dir}/a` });
  await m("project.create", { projectId: id(), title: "none", workspaceRoot: `${dir}/none` });
  await m("project.create", { projectId: id(), title: "file", workspaceRoot: `${dir}/file` });
  await m("project.create", { projectId: id(), title: "bad script", workspaceRoot: `${dir}/x`, scripts: [{ ...script, id: "Bad Id" }] });
  await m("project.create", { projectId: q, title: "made", workspaceRoot: `${dir}/made/deep`, createWorkspaceRootIfMissing: true, scripts: [script], defaultModelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, trackedFolders: [{ path: `${dir}/b`, name: "b" }] });
  await m("project.update", { projectId: p, title: "Renamed", pinned: true });
  await m("project.update", { projectId: p, pinned: false, archived: true, faviconPath: "x.png", projectIcon: { kind: "monogram", text: "AB", color: "blue" } });
  await m("project.update", { projectId: p, archived: false, projectIcon: null, faviconPath: null, autoPull: true, defaultThreadEnvMode: "worktree" });
  await m("project.update", { projectId: p, workspaceRoot: `${dir}/made/deep` });
  await m("project.update", { projectId: p, workspaceRoot: `${dir}/b` });
  await m("project.update", { projectId: p, trackFolders: [{ path: `${dir}/x`, name: "x" }] });
  await m("project.update", { projectId: p, trackFolders: [{ path: `rel`, name: "x" }] });
  await m("project.update", { projectId: p, trackFolders: [{ path: `${dir}/zz`, name: "x" }] });
  await m("project.update", { projectId: p, trackFolders: [{ path: dir, name: "x" }] });
  await m("project.update", { projectId: p, untrackFolders: [`${dir}/x`] });
  await m("project.update", { projectId: id(), title: "nobody" });
  const t = id();
  await call("orchestration.dispatchCommand", { type: "thread.create", commandId: id(), threadId: t, projectId: p, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, createdBy: "user", creationSource: "web" });
  await m("project.delete", { projectId: p });
  await m("project.delete", { projectId: p, force: true, expectedThreadIds: [], snapshotSequence: 0 });
  await m("project.delete", { projectId: p, force: true });
  await m("project.delete", { projectId: p });
  await m("project.delete", { projectId: q });
  await m("project.delete", { projectId: id() });
  await call("projects.ensureScratch", {}); await call("projects.ensureScratch", {});
  const n = await call("projects.createNew", { name: "My Näme & Co" });
  const n2 = await call("projects.createNew", { name: "My Näme & Co" });
  const made = [n, n2].map((e) => (e.exit ?? e).value);
  if (made[0]) out.push(execFileSync("git", ["-C", made[0].workspaceRoot, "ls-files"]).toString() + execFileSync("cat", [`${made[0].workspaceRoot}/README.md`, `${made[0].workspaceRoot}/assets/icon.svg`]).toString());
  for (const x of made) if (x) await m("project.delete", { projectId: x.projectId });
  // Threads that change places.
  const base = `${labs}/${lab}/${w}`, got = await call("projects.ensureScratch", {}), none = (got.exit ?? got).value?.projectId, home = id(), ts = [];
  const thread = async (projectId, worktreePath, title) => { const t = id(); ts.push(t); await s.call("orchestration.dispatchCommand", { type: "thread.create", commandId: id(), threadId: t, projectId, title, modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath, createdBy: "user", creationSource: "web" }); return t; };
  const own = `${base}/scratch/lab-own-${id().slice(0, 8)}`; mkdirSync(own); mkdirSync(`${dir}/home`);
  await m("project.create", { projectId: home, title: "Home", workspaceRoot: `${dir}/home` });
  const one = await thread(none, own, "One"), two = await thread(none, own, "Two"), plain = await thread(home, null, "Plain"), loose = await thread(none, null, "Loose");
  for (const threadId of [id(), plain, loose, one, one, two]) await call("projects.createFromThread", { threadId });
  const go = (threadId, target) => call("threads.moveWorkspace", { threadId, target });
  await go(id(), { type: "scratch" }); await go(plain, { type: "directory", path: "rel" }); await go(plain, { type: "directory", path: `${dir}/nope` });
  await go(plain, { type: "project", projectId: id() }); await go(plain, { type: "directory", path: `${dir}/b` }); await go(plain, { type: "directory", path: `${dir}/b` });
  await go(plain, { type: "project-directory", path: `${dir}/b` }); await go(plain, { type: "project", projectId: home });
  await go(plain, { type: "project-directory", path: `${dir}/x` }); rmSync(`${dir}/home`, { recursive: true }); await go(plain, { type: "project-directory", path: `${dir}/nope` }); await go(plain, { type: "project-directory", path: `${dir}/x` });
  await go(plain, { type: "scratch" }); await go(plain, { type: "scratch" });
  await m("project.delete", { projectId: home, force: true });
  s.close(); rmSync(dir, { recursive: true, force: true });
  const db = new DatabaseSync(`${labs}/${lab}/${w}/userdata/statev2.sqlite`, { readOnly: true });
  const ids = [p, q];
  for (const e of db.prepare(`select * from orchestration_events where aggregate_kind='project' and stream_id in (?,?) order by sequence`).all(...ids)) { delete e.sequence; out.push("E " + JSON.stringify(e)); }
  for (const e of db.prepare(`select * from orchestration_command_receipts where aggregate_kind='project' and aggregate_id in (?,?) order by rowid`).all(...ids)) { delete e.result_sequence; out.push("R " + JSON.stringify(e)); }
  for (const e of db.prepare(`select * from projection_projects where project_id in (?,?) order by rowid`).all(...ids)) out.push("P " + JSON.stringify(e));
  for (const e of db.prepare(`select event_type, stream_id, command_id, metadata_json, payload_json from orchestration_events where stream_id in (${ts.map(() => "?").join(",")}) order by sequence`).all(...ts)) { const p = JSON.parse(e.payload_json); e.payload_json = Object.fromEntries(Object.keys(p).sort().map((k) => [k, p[k]])); out.push("T " + JSON.stringify(e)); }
  const seen = new Map();
  return out.join("\n").replace(/lab-own-\w{8}/g, "lab-own").replaceAll(dir, "<dir>").replaceAll(`${labs}/${lab}/${w}`, "<data>").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (v) => { if (!seen.has(v)) seen.set(v, `<id${seen.size + 1}>`); return seen.get(v); }).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, "<time>").replace(/\d{4}-\d\d-\d\d-plain-\w+/g, "<folder>").replace(/"sequence":\d+/g, '"sequence":N') + "\n";
}
for (const w of which === "diff" ? ["orig", "blood"] : [which]) { const f = `${labs}/${lab}/projects.${w}.txt`; writeFileSync(f, await run(w)); console.log(f); }
if (which === "diff") try { execFileSync("diff", ["-u", `${labs}/${lab}/projects.orig.txt`, `${labs}/${lab}/projects.blood.txt`]); console.log("projects: SAME"); } catch (e) { console.log(String(e.stdout).slice(0, 12000)); }
process.exit(0);
