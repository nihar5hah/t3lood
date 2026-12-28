// Runs one scenario of commands on a lab server and prints the event rows it stored, with ids and times made stable.
//   node harness/runs.mjs LAB orig|blood SCENARIO...     (scenarios: see below)
//   node harness/runs.mjs LAB diff SCENARIO...           both, and where they differ
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./t3.mjs";
const here = dirname(fileURLToPath(import.meta.url));
const labs = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1] + "/run/labs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let sel = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
/** Runs the scenarios with another agent (see agents.mjs). */
export const use = (selection) => { sel = selection; };
const by = { createdBy: "user", creationSource: "web" };

export async function world(lab, which) {
  const s = await connect(lab, which), root = `${labs}/${lab}/${which}/userdata/statev2.sqlite`;
  const db = () => new DatabaseSync(root, { readOnly: true, timeout: 5000 });
  const rows = (sql, ...a) => { const d = db(); try { return d.prepare(sql).all(...a); } finally { d.close(); } };
  const w = { s, lab, which, rows, ids: new Map(), log: [] };
  w.cmd = async (type, body = {}) => {
    const exit = await Promise.race([w.s.call("orchestration.dispatchCommand", { type, commandId: body.commandId ?? `cmd-${randomUUID()}`, ...body }), sleep(20000).then(() => "TIMEOUT")]);
    const e = exit.exit ?? exit;
    w.log.push(`${type} -> ${e._tag === "Success" ? "ok" : JSON.stringify(e.cause ?? e)}`);
    return e;
  };
  w.call = async (tag, p) => { const e = await Promise.race([w.s.call(tag, p), sleep(20000).then(() => "TIMEOUT")]); w.log.push(`${tag} -> ${JSON.stringify(e).slice(0, 1500)}`); return e; };
  w.project = rows("select project_id from projection_projects where workspace_root = ? and deleted_at is null", `${labs}/${lab}/proj`)[0]?.project_id;
  if (!w.project) {
    w.project = randomUUID();
    await w.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: w.project, title: "proj", workspaceRoot: `${labs}/${lab}/proj` });
    w.log.length = 0;
  }
  w.threads = [];
  w.thread = async (o = {}) => {
    const id = randomUUID(); w.threads.push(id);
    await w.cmd("thread.create", { ...by, threadId: id, projectId: w.project, title: "New thread", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, ...o });
    return id;
  };
  w.send = (threadId, text, o = {}) => w.cmd("message.dispatch", { ...by, threadId, messageId: randomUUID(), text, attachments: [], dispatchMode: { type: "start_immediately" }, ...o });
  w.runs = (t) => rows("select payload_json p from orchestration_v2_projection_runs where thread_id = ? order by ordinal", t).map((r) => JSON.parse(r.p));
  w.until = async (what, f, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = f(); if (v) return v; if (Date.now() > end) { w.log.push("TIMEOUT waiting for " + what); return; } await sleep(50); } };
  w.idle = async (t, n = 1) => {
    await w.until(`${n} finished runs`, () => { const r = w.runs(t); return r.length >= n && r.every((x) => ["completed", "failed", "interrupted", "cancelled", "rolled_back"].includes(x.status)); });
    await w.until("effects", () => rows("select count(*) n from orchestration_v2_effect_outbox where thread_id = ? and status in ('pending','running')", t)[0].n === 0);
    await sleep(500);
  };
  w.running = (t, n = 1) => w.until("a running turn", () => { const r = w.runs(t); return r.length >= n && r.at(-1).status === "running" && rows("select 1 from orchestration_v2_projection_provider_turns where thread_id = ? and status = 'running'", t).length; }).then(() => sleep(400));
  w.row = (t) => JSON.parse(w.rows("select payload_json p from orchestration_v2_projection_threads where thread_id = ?", t)[0].p);
  // A project of its own with one commit and these scripts.
  w.repo = async (scripts) => {
    const dir = `${labs}/${lab}/${which}/repos/${randomUUID()}`, id = randomUUID(), git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a]);
    mkdirSync(dir, { recursive: true }); git("init", "-q", "-b", "main"); writeFileSync(dir + "/a.txt", "one\n"); git("add", "."); git("commit", "-qm", "first");
    await w.s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: id, title: "tree", workspaceRoot: dir });
    if (scripts.length) { const e = await w.s.call("projects.mutate", { type: "project.update", commandId: randomUUID(), projectId: id, scripts }); if (e._tag !== "Success") w.log.push("scripts: " + JSON.stringify(e)); }
    return id;
  };
  // A plain project folder holding these repositories.
  w.plain = async (names) => {
    const dir = `${labs}/${lab}/${which}/repos/${randomUUID()}`, id = randomUUID(); mkdirSync(dir, { recursive: true });
    for (const n of names) { const at = join(dir, n), git = (...a) => execFileSync("git", ["-C", at, "-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a]); mkdirSync(at, { recursive: true }); git("init", "-q", "-b", "main"); writeFileSync(at + "/a.txt", n + "\n"); git("add", "."); git("commit", "-qm", "first"); }
    writeFileSync(dir + "/notes.txt", "plain\n");
    await w.s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: id, title: "plain", workspaceRoot: dir });
    return id;
  };
  // A Claude conversation's file, and how many are made-up copies.
  const projects = `${labs}/${lab}/home/.claude/projects`, files = () => readdirSync(projects).flatMap((d) => readdirSync(`${projects}/${d}`).filter((f) => f.endsWith(".jsonl")).map((f) => `${projects}/${d}/${f}`));
  w.file = (id) => { const f = files().find((x) => x.endsWith(`/${id}.jsonl`)); return f ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []; };
  w.copies = () => files().filter((f) => readFileSync(f, "utf8").includes("T3 Code (background compaction)")).length;
  w.root = (p) => rows("select workspace_root r from projection_projects where project_id = ?", p)[0]?.r;
  // What a worktree holds: links, and each checkout with its branch.
  w.tree = async (t) => { const at = w.row(t).worktreePath, out = []; const walk = (d, r) => { for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { if (e.name === ".git") out.push(`${r || "."} on ${execFileSync("git", ["-C", d, "branch", "--show-current"], { encoding: "utf8" }).trim() === w.row(t).branch}`); else if (e.isDirectory()) walk(join(d, e.name), join(r, e.name)); else out.push(join(r, e.name) + (e.isSymbolicLink() ? "@" : "")); } }; if (at && existsSync(at)) walk(at, ""); w.log.push("tree " + (at ? out.join(", ") : "none")); };
  w.checkpoints = (t) => w.rows("select checkpoint_id c, scope_id s, app_run_ordinal o, ordinal_within_scope n, status from orchestration_v2_projection_checkpoints where thread_id = ? order by scope_id, ordinal_within_scope", t);
  w.stages = new Map();
  w.launch = async (projectId, o = {}, more = {}) => {
    const t = randomUUID(), seen = []; w.threads.push(t); w.stages.set(t, seen);
    w.s.stream("subscribeWorktreeSetup", { threadId: t, includeProjectCheck: true }, (v) => seen.push(v));
    await w.call("orchestration.launchThread", { ...by, commandId: "cmd-" + randomUUID(), threadId: t, projectId, title: "New thread", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "worktree", baseRef: "main", ...o }, initialMessage: { text: "hello tree", attachments: [] }, ...more });
    return t;
  };
  // What the setup stream said: each state once, then the last one whole.
  w.shows = async (t) => { const all = w.stages.get(t), said = all.filter(Boolean).map((v) => `${v.phase} ${v.stages.map((x) => `${x.id}:${x.status}`).join(" ")}`); w.log.push(...said.filter((x, i) => x !== said[i - 1]).map((x) => "setup " + x)); w.log.push("setup last " + JSON.stringify(all.at(-1)).replace(/"attemptId":"[^"]*"/, '"attemptId":"x"')); };
  // Ends the server the hard way ("KILL") or politely ("TERM") and starts it again.
  w.restart = async (signal) => {
    const at = `${labs}/${lab}/${which}`, pid = Number(readFileSync(at + ".pid", "utf8")), port = readFileSync(at + ".port", "utf8").trim();
    try { w.s.close(); } catch {}
    try { process.kill(pid, signal === "KILL" ? "SIGKILL" : "SIGTERM"); } catch (e) { if (e.code !== "ESRCH") throw e; }
    await w.until("the server to end", () => { try { process.kill(pid, 0); return false; } catch { return true; } });
    execFileSync("sh", [join(here, "lab.sh"), lab, which, port], { stdio: "ignore" });
    await w.until("the server", () => { try { execFileSync("curl", ["-sf", "-o", "/dev/null", `http://127.0.0.1:${port}/.well-known/t3/environment`]); return true; } catch { return false; } }, 30000);
    await sleep(1000); w.s = await connect(lab, which);
  };
  return w;
}

export const scenarios = {
  // Commands with real ids in states they do not fit.
  async wrongstate(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); const r = w.runs(t)[0].id, c = w.checkpoints(t), claude = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
    const all = async (id) => {
      for (const [k, b] of [["run.interrupt", {}], ["queued-run.cancel", {}], ["queued-run.edit", { text: "x" }], ["queued-run.reorder", { beforeRunId: null }], ["queued-run.start", {}], ["prepared-run.release", {}], ["prepared-run.retry", {}], ["prepared-run.progress", { phase: "setup" }], ["prepared-run.fail", { failure: { class: "unknown", message: "x", code: null, retryable: null } }], ["subagent.stop", { subagentId: "node:none" }]]) await w.cmd(k, { threadId: t, runId: id, ...b });
      await w.cmd("queued-message.promote-to-steer", { threadId: t, queuedRunId: id, targetRunId: id }); await w.cmd("queue.resume", { threadId: t });
      await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[0].s, checkpointId: "checkpoint:none" }); await w.cmd("runtime-request.respond", { threadId: t, requestId: "none", decision: "accept" });
      await w.cmd("thread.merge_back", { ...by, sourceThreadId: t, targetThreadId: t, sourcePoint: { type: "latest_stable" } }); await w.cmd("provider.switch", { threadId: t, modelSelection: { instanceId: "nobody", model: "x" } }); await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: { instanceId: "nobody", model: "x" } });
    };
    await all(r); await w.cmd("thread.unarchive", { threadId: t }); await w.cmd("thread.unsettle", { threadId: t, reason: "user" }); await w.cmd("thread.unsnooze", { threadId: t, reason: "user" }); await w.cmd("thread.unpin", { threadId: t }); await w.cmd("provider.switch", { threadId: t, modelSelection: claude });
    await w.send(t, "slow one"); await w.running(t, 2); const r2 = w.runs(t)[1].id;
    for (const [k, b] of [["queued-run.cancel", {}], ["queued-run.edit", { text: "x" }], ["queued-run.reorder", { beforeRunId: null }], ["queued-run.start", {}], ["prepared-run.release", {}], ["prepared-run.retry", {}]]) await w.cmd(k, { threadId: t, runId: r2, ...b });
    await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[0].s, checkpointId: c[0].c }); await w.cmd("thread.settle", { threadId: t }); await w.cmd("thread.snooze", { threadId: t, snoozedUntil: "2099-01-01T00:00:00.000Z" }); await w.cmd("run.interrupt", { threadId: t, runId: r }); await w.cmd("run.interrupt", { threadId: t, runId: r2 }); await w.cmd("run.interrupt", { threadId: t, runId: r2 }); await w.idle(t, 2);
  },
  // Another choice of agent or model between turns, and what it ends.
  async switches(w) {
    const codex = { instanceId: "codex", model: "gpt-5.4" }, twin = { instanceId: "codex_twin", model: "gpt-5.4" }, claude = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t);
    await w.cmd("provider.switch", { threadId: t, modelSelection: claude }); await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: { ...claude, model: "claude-opus-4-6" } }); await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: { ...claude, options: [{ id: "effort", value: "high" }] } });
    await w.cmd("provider.switch", { threadId: t, modelSelection: codex }); await sleep(1000); await w.send(t, "hello codex", { modelSelection: codex }); await w.idle(t, 2);
    await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: twin }); await sleep(1000); await w.send(t, "hello twin", { modelSelection: twin }); await w.idle(t, 3);
    await w.cmd("provider.switch", { threadId: t, modelSelection: claude }); await sleep(1000);
    for (const instanceId of ["bare", "acp"]) { const u = await w.thread({ modelSelection: { instanceId, model: "default" } }); await w.send(u, "hello", { modelSelection: { instanceId, model: "default" } }); await w.idle(u); await w.cmd("thread.model-selection.set", { threadId: u, modelSelection: { instanceId, model: "other" } }); await w.send(u, "again", { modelSelection: { instanceId, model: "other" } }); await sleep(2500); }
  },
  // Archived and deleted in the middle of a turn, with more waiting.
  async cutoff(w) {
    for (const how of ["thread.archive", "thread.delete"]) {
      const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.send(t, "later", { dispatchMode: { type: "queue_after_active" } });
      await w.cmd(how, { threadId: t }); await sleep(2500); await w.send(t, "more"); await sleep(2500);
      if (how === "thread.archive") { await w.cmd("thread.unarchive", { threadId: t }); await w.send(t, "and again"); await sleep(3000); }
    }
  },
  // Two clients at once: one command sent twice, one message under two commands, two messages, two stops.
  async pair(w) {
    const t = await w.thread(), other = await connect(w.lab, w.which), say = (s, commandId, messageId, text) => s.call("orchestration.dispatchCommand", { type: "message.dispatch", ...by, commandId, messageId, threadId: t, text, attachments: [], dispatchMode: { type: "start_immediately" } }), brief = (l) => w.log.push("both " + JSON.stringify(l.map((e) => (e.exit ?? e)._tag === "Success" ? "ok" : (e.exit ?? e).cause ?? e).sort()));
    const one = "cmd-" + randomUUID(), m = randomUUID(); brief(await Promise.all([say(w.s, one, m, "hello"), say(other, one, m, "hello")])); await w.idle(t);
    const n = randomUUID(); brief(await Promise.all([say(w.s, "cmd-" + randomUUID(), n, "again"), say(other, "cmd-" + randomUUID(), n, "again")])); await sleep(2500); await w.idle(t, 2);
    await w.send(t, "slow one"); const at = w.runs(t).length; await w.running(t, at); const id = w.runs(t).at(-1).id;
    brief(await Promise.all([w.s, other].map((s) => s.call("orchestration.dispatchCommand", { type: "run.interrupt", commandId: "cmd-" + randomUUID(), threadId: t, runId: id })))); await w.idle(t, at);
    w.log.push(w.runs(t).map((r) => r.status).join(" ")); other.close();
  },
  // Text of every size and kind.
  async texts(w) {
    const t = await w.thread(); let n = 0;
    for (const x of ["", "   ", "x".repeat(120001), "x".repeat(119000), "a\u0000b", "\u{1f600} \u05d0\u05d1 \u202e x", "\ud800 alone", "/unknown-command", "<system-reminder>no</system-reminder>"]) { const e = await w.send(t, x); if (e._tag === "Success") await w.idle(t, ++n); }
    await w.send(t, "with a file", { attachments: [{ type: "file", id: "../../etc/passwd", name: "a.txt", mimeType: "text/plain", sizeBytes: 3 }] }); await sleep(1500);
  },
  async turn(w) { const t = await w.thread(); await w.send(t, "hello there", { titleSeed: "hello there" }); await w.idle(t); },
  async plain(w) { const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "again"); await w.idle(t, 2); },
  async tool(w) { const t = await w.thread(); await w.send(t, "tool please"); await w.idle(t); },
  async edit(w) { const t = await w.thread(); await w.send(t, "edit please"); await w.idle(t); },
  // What T3's own tools ask the person: pushing past a repository's hooks (declined, then accepted), and Codex's question before a tool.
  async hooks(w) {
    const p = await w.repo([]), dir = w.root(p), L = `${labs}/${w.lab}`, env = { ...process.env, PATH: `${L}/bin:${process.env.PATH}`, HOME: `${L}/home` }, git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a], { env, stdio: "ignore", timeout: 20000 });
    mkdirSync(`${L}/remotes/acme`, { recursive: true }); if (!existsSync(`${L}/remotes/acme/widgets.git`)) execFileSync("git", ["init", "-q", "--bare", "-b", "main", `${L}/remotes/acme/widgets.git`]);
    git("remote", "add", "origin", "git@github.com:acme/widgets.git"); git("push", "-qfu", "origin", "main");
    const branch = () => { git("checkout", "-qb", "feat-" + randomUUID().slice(0, 8)); git("commit", "-q", "--allow-empty", "-m", "feat"); };
    writeFileSync(`${dir}/.git/hooks/pre-push`, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    for (const [modelSelection, runtimeMode] of [[sel, "approval-required"], [{ instanceId: "codex", model: "gpt-5.4" }, "full-access"], [{ instanceId: "codex", model: "gpt-5.4" }, "approval-required"]]) {
      const t = await w.thread({ projectId: p, modelSelection, runtimeMode }); let n = 0;
      const said = async (text, decisions) => {
        await w.send(t, text);
        for (const decision of decisions) { const q = await w.until("a question", () => w.rows("select runtime_request_id id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0]); if (q) await w.cmd("runtime-request.respond", { threadId: t, requestId: q.id, decision }); await w.until("the answer", () => !w.rows("select 1 from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t).length); }
        await w.idle(t, ++n);
      };
      for (const x of runtimeMode === "full-access" ? [[]] : [["decline"], ["accept"]]) { branch(); await said('t3 pull_request_create {"title":"T","body":"B"}', x); }
      if (modelSelection !== sel && runtimeMode !== "full-access") { await said("t3ask t3_thread_list", ["accept"]); await said("t3ask t3_thread_list", ["acceptAlways"]); await said("t3ask t3_thread_list", []); }
    }
  },
  // A skill that runs as a fork shows its work in a thread of its own while it runs.
  async skill(w) {
    const t = await w.thread(), seen = new Set(); await w.send(t, "skill please");
    await w.until("the end", () => { for (const r of w.rows("select type, status from orchestration_v2_projection_turn_items where thread_id in (select thread_id from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ?)", t)) seen.add(`${r.type}:${r.status}`); return w.runs(t)[0]?.status === "completed"; }); await w.idle(t); w.log.push("while it ran: " + [...seen].sort().join(" "));
    for (const k of w.rows("select thread_id id from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ?", t)) w.threads.push(k.id);
  },
  // A thread whose project nobody knows.
  async gone(w) { const t = await w.thread({ projectId: "no-such-project" }); await w.send(t, "hello"); await sleep(1000); const u = await w.thread({ projectId: "no-such-project", worktreePath: "/tmp", branch: "x" }); await w.send(u, "hello"); await w.idle(u); },
  async fail(w) { const t = await w.thread(); await w.send(t, "fail please"); await w.idle(t); },
  async create(w) { await w.thread(); await w.thread({ title: "  Named  ", titleRenamed: true, branch: "main" }); const t = w.threads[0]; await w.cmd("thread.create", { ...by, threadId: t, projectId: w.project, title: "x", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null }); },
  async queue(w) {
    const t = await w.thread(); await w.send(t, "slow one"); await w.running(t);
    for (const x of ["second", "third", "fourth"]) await w.send(t, x, { dispatchMode: { type: "queue_after_active" } });
    const q = w.runs(t);
    await w.cmd("queued-run.reorder", { threadId: t, runId: q[3].id, beforeRunId: q[1].id });
    await w.cmd("queued-run.edit", { threadId: t, runId: q[2].id, text: "third, edited" });
    await w.cmd("queued-run.cancel", { threadId: t, runId: q[1].id });
    await w.cmd("run.interrupt", { threadId: t, runId: q[0].id });
    await w.until("interrupted", () => w.runs(t)[0].status === "interrupted"); await sleep(800);
    await w.cmd("queue.resume", { threadId: t }); await w.idle(t, 4);
  },
  async interrupt(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await w.idle(t); await w.send(t, "next"); await w.idle(t, 2); },
  /** A turn that runs for more than four minutes, for what is told again at that interval. */
  async long(w) { const t = await w.thread(); await w.send(t, "slowest one"); await w.running(t); await sleep(260_000); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await w.idle(t); },
  async stop(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.cmd("thread.stop", { threadId: t }); await w.idle(t); },
  async steer(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.send(t, "also this", { dispatchMode: { type: "steer_active", targetRunId: w.runs(t)[0].id }, deliveryIntent: "auto" }); await sleep(1500); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await w.idle(t); },
  // What the web client sends: an intent, and `start_immediately` whatever the thread is doing.
  async intent(w) {
    for (const deliveryIntent of ["auto", "steer", "restart"]) {
      const t = await w.thread(); await w.send(t, "slow one", { deliveryIntent }); await w.running(t);
      await w.send(t, "/foo bar", { deliveryIntent }); await w.send(t, "also this", { deliveryIntent }); await sleep(1500);
      await w.cmd("thread.stop", { threadId: t }); await w.idle(t);
    }
  },
  // Whatever the fake agent can do, one thread per command:  AGENT=codex WORDS="plan,files,ask" SAY=accept MODE=full-access node harness/runs.mjs LAB diff words
  async words(w) {
    const modelSelection = process.env.AGENT === "codex" ? { instanceId: "codex", model: "gpt-5.4" } : sel;
    for (const word of process.env.WORDS.split(",")) {
      const t = await w.thread({ modelSelection, runtimeMode: process.env.MODE ?? "full-access" }), asked = () => w.rows("select runtime_request_id id, payload_json p from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0];
      await w.send(t, word); let stopped = false;
      for (const end = Date.now() + 9000; ; await sleep(60)) {
        const q = asked(), r = w.runs(t)[0]; if (r && !["queued", "starting", "running", "waiting"].includes(r.status)) break;
        if (q) { await w.cmd("runtime-request.respond", { threadId: t, requestId: q.id, ...(/user_input/.test(JSON.parse(q.p).kind) ? { answers: Object.fromEntries((JSON.parse(q.p).questions ?? []).map((x) => [x.question ?? x.id, "A"])) } : { decision: process.env.SAY ?? "accept" }) }); await sleep(300); }
        if (Date.now() > end && !stopped) { stopped = true; await w.cmd("run.interrupt", { threadId: t, runId: r.id }); }
        if (Date.now() > end + 15000) { w.log.push(`${word}: still ${r?.status}`); break; }
      }
      await sleep(process.env.REST ?? 400);
    }
  },
  async approve(w) {
    const t = await w.thread({ runtimeMode: "approval-required" }); await w.send(t, "approve please");
    const ask = await w.until("a request", () => w.rows("select runtime_request_id id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0]);
    if (ask) await w.cmd("runtime-request.respond", { threadId: t, requestId: ask.id, decision: "accept" });
    await w.idle(t);
  },
  async question(w) {
    const t = await w.thread(); await w.send(t, "ask me");
    const ask = await w.until("a request", () => w.rows("select runtime_request_id id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0]);
    // Once its card is stored an answer has to name the question by its id, which not every agent takes from the text.
    const card = ask && await w.until("its card", () => w.rows("select json_extract(payload_json,'$.questions[0].id') id from orchestration_v2_projection_turn_items where thread_id = ? and json_extract(payload_json,'$.type') = 'user_input_request'", t)[0]);
    if (card) await w.cmd("runtime-request.respond", { threadId: t, requestId: ask.id, answers: { [card.id]: "A" } });
    await w.idle(t);
  },
  async meta(w) {
    const t = await w.thread(), at = "2027-01-01T00:00:00.000Z";
    await w.cmd("thread.metadata.update", { threadId: t, title: "Renamed" });
    await w.cmd("thread.metadata.update", { threadId: t, branch: "main", worktreePath: null });
    await w.cmd("thread.pin", { threadId: t }); await w.cmd("thread.pin", { threadId: t, orderKey: "a0" }); await w.cmd("thread.pin.reorder", { threadId: t, orderKey: "a1" }); await w.cmd("thread.unpin", { threadId: t }); await w.cmd("thread.unpin", { threadId: t });
    await w.cmd("thread.active.reorder", { threadId: t, orderKey: "b1" });
    await w.cmd("thread.tag.set", { threadId: t, tag: "todo", tagged: true }); await w.cmd("thread.tag.set", { threadId: t, tag: "todo", tagged: false });
    await w.cmd("thread.group.set", { threadId: t, group: { id: "g1", name: "Group" } }); await w.cmd("thread.group.set", { threadId: t, group: null });
    await w.cmd("thread.runtime-mode.set", { threadId: t, runtimeMode: "approval-required" }); await w.cmd("thread.interaction-mode.set", { threadId: t, interactionMode: "plan" });
    await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: { ...sel, model: "claude-opus-4-6" } });
    await w.cmd("thread.auto-settle.set", { threadId: t, enabled: false }); await w.cmd("thread.auto-settle.set", { threadId: t, enabled: true });
    await w.cmd("thread.snooze", { threadId: t, snoozedUntil: at }); await w.cmd("thread.unsnooze", { threadId: t, reason: "user" });
    await w.cmd("thread.settle", { threadId: t }); await w.cmd("thread.unsettle", { threadId: t, reason: "user" });
    await w.cmd("thread.visit", { threadId: t, visitedAt: at }); await w.cmd("thread.visit", { threadId: t, visitedAt: at, opened: true }); await w.cmd("thread.mark-unread", { threadId: t });
    await w.cmd("thread.archive", { threadId: t }); await w.cmd("thread.archive", { threadId: t }); await w.cmd("thread.unarchive", { threadId: t });
    await w.cmd("thread.delete", { threadId: t }); await w.cmd("thread.delete", { threadId: t }); await sleep(500);
  },
  /** Threads that may not watch a pull request. */
  async watchno(w) {
    const pr = { host: "git.example.invalid", repository: "lab/one", number: 9 }, on = (t) => w.cmd("thread.pull-request.watch", { threadId: t, ...pr, watching: true, link: { url: "https://git.example.invalid/lab/one/pull/9", source: "manual" } });
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.cmd("thread.settle", { threadId: t }); await on(t); await w.cmd("thread.pull-request.watch", { threadId: t, ...pr, watching: false });
    await w.cmd("thread.archive", { threadId: t }); await on(t); await w.cmd("thread.unarchive", { threadId: t }); await w.cmd("thread.unsettle", { threadId: t, reason: "user" }); await on(t); await on("nope"); await sleep(1500);
  },
  async settle(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t);
    await w.cmd("thread.visit", { threadId: t, visitedAt: new Date().toISOString() }); await w.cmd("thread.mark-unread", { threadId: t });
    await w.cmd("thread.settle", { threadId: t }); await w.cmd("thread.snooze", { threadId: t, snoozedUntil: "2027-01-01T00:00:00.000Z" });
    await w.send(t, "wake"); await w.idle(t, 2); await w.cmd("thread.archive", { threadId: t }); await w.cmd("thread.delete", { threadId: t }); await sleep(800);
  },
  async fork(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); const f = randomUUID(); w.threads.push(f);
    await w.cmd("thread.fork", { ...by, sourceThreadId: t, targetThreadId: f, sourcePoint: { type: "latest_stable" } }); await w.send(f, "on the fork"); await w.idle(f);
  },
  async rollback(w) {
    const t = await w.thread(); await w.send(t, "edit one"); await w.idle(t); await w.send(t, "edit two"); await w.idle(t, 2);
    const c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? order by app_run_ordinal", t);
    if (c.length > 1) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[0].s, checkpointId: c[0].c }); await sleep(2500);
  },
  async launch(w) {
    const t = randomUUID(); w.threads.push(t);
    const e = await w.call("orchestration.launchThread", { commandId: "cmd-" + randomUUID(), threadId: t, projectId: w.project, title: "New thread", generateTitle: true, modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { text: "hello launch", attachments: [] } }); await w.idle(t);
  },
  // What becomes of a finished task: waking a parent still at work, reading or refusing the result, more work for the child.
  async wake(w) {
    const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); const r = w.runs(t)[0];
    const ask = async (o = {}) => { const id = `cmd-${randomUUID()}`; await w.cmd("delegated_task.request", { commandId: id, ...by, createdBy: "agent", creationSource: "mcp", parentThreadId: t, parentRunId: r.id, parentNodeId: r.rootNodeId, task: "hello child", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", ...o }); const kid = "thread:delegated-task:" + id; w.threads.push(kid); return { task: "node:delegated-task:" + id, kid }; };
    const a = await ask(); await w.idle(a.kid); await sleep(500);
    const p = { parentThreadId: t, taskId: a.task };
    await w.cmd("delegated_task.wake-policy", { ...p, completionWake: "always" }); await sleep(800); await w.cmd("delegated_task.wake-policy", { ...p, completionWake: "always" }); await w.cmd("delegated_task.wake-policy", { ...p, taskId: "node:none", completionWake: "always" });
    await w.cmd("delegated_task.completion-delivery.acknowledge", { ...p, observedByRunId: r.id }); await w.cmd("delegated_task.completion-delivery.acknowledge", { ...p, observedByRunId: r.id });
    await w.send(a.kid, "hello again"); await w.idle(a.kid, 2); await sleep(1000);
    const b = await ask({ completionWake: "always", title: "Second" }); await w.idle(b.kid); await sleep(1000);
    await w.cmd("delegated_task.completion-delivery.dispose", { ...p, taskId: b.task });
    const wake = w.runs(t).find((x) => x.status === "queued"); if (wake) await w.cmd("queued-run.cancel", { threadId: t, runId: wake.id });
    await w.cmd("thread.created.record", { parentThreadId: t, parentRunId: r.id, parentNodeId: r.rootNodeId, targetThreadId: a.kid, targetRunId: null });
    await w.cmd("thread.created.record", { parentThreadId: t, parentRunId: r.id, parentNodeId: "node:none", targetThreadId: a.kid, targetRunId: null });
    await w.cmd("notification.delivery.accept", { threadId: t, messageId: "message:none" });
    await w.cmd("thread.guest-share.close", { threadId: t }); await w.cmd("thread.guest-message.dismiss", { threadId: t, guestMessageId: "none" }); await w.cmd("delegated_task.remote.stop", p);
    await w.cmd("run.interrupt", { threadId: t, runId: r.id }); await sleep(1500); await w.idle(t);
    await w.send(a.kid, "and once more"); await w.idle(a.kid, 3); await sleep(2000); await w.idle(t);
  },
  async meta2(w) {
    const t = await w.thread(), at = "2027-01-01T00:00:00.000Z", pr = { host: "git.example.invalid", repository: "lab/one", number: 7 }, issue = { tracker: "github", host: "git.example.invalid", scope: "lab/one", key: "3" };
    await w.cmd("thread.tool-overrides.set", { threadId: t, toolOverrides: { mcpServers: { a: false }, skills: { b: true } } }); await w.cmd("thread.tool-overrides.set", { threadId: t, toolOverrides: {} });
    await w.cmd("thread.pull-request.link", { threadId: t, ...pr, url: "https://git.example.invalid/lab/one/pull/7", source: "manual" }); await w.cmd("thread.pull-request.link", { threadId: t, ...pr, url: "https://git.example.invalid/lab/one/pull/7", source: "manual" });
    await w.cmd("thread.pull-request.watch", { threadId: t, ...pr, watching: true }); await w.cmd("thread.pull-request.unlink", { threadId: t, ...pr }); await w.cmd("thread.pull-request.unlink", { threadId: t, ...pr });
    await w.cmd("thread.issue.link", { threadId: t, ...issue, projectId: w.project, url: "https://git.example.invalid/lab/one/issues/3", displayKey: "#3", title: "Bug", source: "manual" }); await w.cmd("thread.issue.unlink", { threadId: t, ...issue }); await w.cmd("thread.issue.unlink", { threadId: t, ...issue });
    await w.cmd("thread.group.set", { threadId: t, group: { id: "g1", name: "Group" }, expectedGroup: { id: "g2", name: "Other" } });
    await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: { instanceId: "claude_two", model: "claude-sonnet-4-6" } });
    await w.cmd("thread.model-selection.set", { threadId: t, modelSelection: { instanceId: "nobody", model: "x" } });
    await w.cmd("thread.snooze", { threadId: t, snoozedUntil: at }); await w.cmd("thread.snooze", { threadId: t, snoozedUntil: at }); await w.cmd("thread.settle", { threadId: t }); await w.cmd("thread.settle", { threadId: t }); await w.cmd("thread.pin", { threadId: t });
    await w.cmd("thread.metadata.update", { threadId: t, title: "  " }); await w.cmd("thread.metadata.update", { threadId: randomUUID(), title: "x" }); await w.cmd("thread.archive", { threadId: t }); await w.cmd("thread.pin", { threadId: t }); await w.send(t, "hello"); await w.idle(t);
    await w.cmd("queue.resume", { threadId: t }); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0]?.id ?? "run:none" }); await w.cmd("queued-run.cancel", { threadId: t, runId: "run:none" }); await w.cmd("runtime-request.respond", { threadId: t, requestId: "none", decision: "accept" }); await w.cmd("thread.user-input.dismiss", { threadId: t, requestId: "none" }); await w.cmd("checkpoint.rollback", { threadId: t, scopeId: "none", checkpointId: "none" });
  },
  async keep(w) {
    const t = await w.thread(); await w.send(t, "edit one"); await w.idle(t); await w.send(t, "hello two"); await w.idle(t, 2);
    const c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? order by app_run_ordinal", t);
    if (c.length > 1) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[1].s, checkpointId: c[1].c, restoreFiles: false }); await sleep(2500); await w.send(t, "after"); await w.idle(t, 3);
  },
  async provider(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t);
    await w.cmd("provider.switch", { threadId: t, modelSelection: { instanceId: "claude_two", model: "claude-sonnet-4-6" } }); await sleep(800);
    await w.send(t, "second", { modelSelection: { instanceId: "claude_two", model: "claude-sonnet-4-6" } }); await w.idle(t, 2);
    await w.send(t, "third", { modelSelection: sel }); await w.idle(t, 3);
  },
  // A voice message alone opens a thread: its first answer names it.
  async voice(w) {
    const t = await w.thread(), wav = Buffer.alloc(3244), f = { type: "file", name: "Voice 1.wav", mimeType: "audio/wav", sizeBytes: wav.length }, up = (await w.s.call("attachments.createUploadUrl", f)).value;
    for (const method of ["PUT", "POST"]) if ((await fetch(w.s.base + up.relativeUrl, { method, headers: { cookie: w.s.cookie, "content-type": f.mimeType }, body: wav })).ok) break;
    await w.send(t, "", { titleSeed: "Voice", attachments: [{ ...f, id: up.attachmentId }] }); await w.idle(t); await sleep(1500); w.log.push("titled " + w.row(t).title);
  },
  // What putting a thread away leaves behind: open link cards, results still owed, and the files a fork goes on showing.
  async putaway(w) {
    const card = (t) => w.log.push("card " + JSON.stringify(w.rows("select json_extract(payload_json,'$.linkStatus') s from orchestration_v2_projection_turn_items where thread_id = ? and type = 'link_request'", t)));
    for (const how of ["thread.archive", "thread.settle", "thread.stop"]) { const t = await w.thread(); await w.send(t, 't3 t3_environment_link {"hint":"vps","reason":"To run tests","requestedAccess":"auto","clientRequestId":"k1"}'); await w.idle(t); card(t); await w.cmd(how, { threadId: t }); await sleep(800); card(t); }
    const d = await w.thread(); await w.send(d, "slow one"); await w.running(d); const r = w.runs(d)[0];
    await w.cmd("delegated_task.request", { ...by, createdBy: "agent", creationSource: "mcp", parentThreadId: d, parentRunId: r.id, parentNodeId: r.rootNodeId, task: "hello child", title: "Child", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default" });
    const kid = await w.until("a child", () => w.rows("select thread_id id from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ?", d)[0]);
    if (kid) { w.threads.push(kid.id); await w.idle(kid.id); } await w.idle(d, 2); await w.cmd("thread.stop", { threadId: d }); await sleep(800); await w.cmd("thread.archive", { threadId: d }); await sleep(800);
    const dir = `${labs}/${w.lab}/${w.which}/userdata/attachments`, files = {}, up = async (k) => {
      const f = { type: "file", name: `${k}.txt`, mimeType: "text/plain", sizeBytes: 3 }, u = (await w.s.call("attachments.createUploadUrl", f)).value;
      for (const method of ["PUT", "POST"]) if ((await fetch(w.s.base + u.relativeUrl, { method, headers: { cookie: w.s.cookie, "content-type": f.mimeType }, body: "abc" })).ok) break;
      return [{ ...f, id: u.attachmentId }];
    };
    const t = await w.thread(), f = randomUUID(), held = (say) => w.log.push(say + ": " + Object.entries(files).filter(([, id]) => readdirSync(dir).some((n) => n.startsWith(id))).map(([k]) => k).sort().join(" "));
    const note = () => { for (const m of w.rows("select payload_json p from orchestration_v2_projection_messages where thread_id in (?, ?)", t, f)) for (const a of JSON.parse(m.p).attachments ?? []) files[a.name[0]] = a.id; };
    await w.send(t, "with a", { attachments: await up("a") }); await w.idle(t); await w.cmd("thread.fork", { ...by, sourceThreadId: t, targetThreadId: f, sourcePoint: { type: "latest_stable" } }); w.threads.push(f);
    await w.send(t, "with b", { attachments: await up("b") }); await w.idle(t, 2); await w.send(f, "with c", { attachments: await up("c") }); await w.idle(f); note(); held("all");
    await w.cmd("thread.delete", { threadId: t }); await sleep(2500); held("source gone"); await w.cmd("thread.delete", { threadId: f }); await sleep(2500); held("fork gone");
  },
  // Launches a worktree cannot be made for.
  async launchbad(w) {
    const p = await w.repo([]), dir = w.root(p), git = (...a) => execFileSync("git", ["-C", dir, ...a]), said = new Set(), go = async (project, o, more) => { const t = await w.launch(project, o, more); await sleep(2500); if (w.rows("select 1 from orchestration_v2_projection_threads where thread_id = ?", t)[0]) w.log.push("made " + JSON.stringify([w.runs(t).map((r) => r.status), !!w.row(t).worktreePath, w.row(t).branch?.replace(/[0-9a-f]{8}$/, "<hash>")])); };
    git("branch", "one"); git("branch", "two/three"); git("tag", "v1"); git("checkout", "-q", "-b", "other"); git("checkout", "-q", "main");
    for (const o of [{ baseRef: undefined }, { baseRef: "" }, { baseRef: "none" }, { baseRef: ":/first" }, { baseRef: ":/nothing" }, { baseRef: "-" }, { baseRef: "v1" }, { baseRef: "--help" }, { branch: "one" }, { branch: "one/more" }, { branch: "two" }, { branch: "bad name" }, { branch: "-x" }, { startFromOrigin: true }, { repositories: [] }, { repositories: [{ path: "../x" }] }]) { w.log.push(JSON.stringify(o)); await go(p, o); }
    const plain = await w.plain([]), empty = await w.repo([]), broken = await w.repo([]), gone = await w.repo([]);
    writeFileSync(w.root(broken) + "/.git/config", "[core]\n\trepositoryformatversion = 0\n\tworktree = /nowhere/else\n"); rmSync(w.root(empty) + "/.git", { recursive: true }); execFileSync("git", ["-C", w.root(empty), "init", "-q", "-b", "main"]); rmSync(w.root(gone), { recursive: true });
    for (const [k, x] of [["plain", plain], ["empty", empty], ["broken", broken], ["gone", gone]]) { w.log.push(k); await go(x, {}); await go(x, { baseRef: undefined }); }
  },
  // A queued message for another agent that is sent while the thread is still being rewound waits for it.
  async rewindnext(w) {
    const codex = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(); await w.send(t, "edit one"); await w.idle(t); await w.send(t, "edit two"); await w.idle(t, 2);
    await w.send(t, "slow one"); await w.running(t, 3); await w.send(t, "over there", { ...codex, dispatchMode: { type: "queue_after_active" } }); await w.send(t, "and here", { dispatchMode: { type: "queue_after_active" } });
    await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[2].id, holdQueue: true }); await w.until("the stop", () => w.runs(t)[2].status === "interrupted"); await sleep(1500);
    const c = w.checkpoints(t)[0], q = w.runs(t).find((r) => r.status === "queued"), n = w.log.length;
    if (c && q) await Promise.all([w.cmd("checkpoint.rollback", { threadId: t, scopeId: c.s, checkpointId: c.c, restoreFiles: false }), w.cmd("queued-run.start", { threadId: t, runId: q.id })]);
    w.log.splice(n, Infinity, ...w.log.slice(n).sort()); await sleep(6000); w.log.push(w.runs(t).map((r) => `${r.ordinal} ${r.providerInstanceId} ${r.status} ${!!r.queueHeld}`).join("; "));
  },
  // An account behind a hub that knows when its limits reset, which the agent's answer leaves out.
  async limithub(w) {
    const mode = `${labs}/${w.lab}/mode.json`, was = existsSync(mode) ? readFileSync(mode, "utf8") : "{}", set = (patch) => w.s.call("server.updateSettings", { patch }), now = (await w.s.call("server.getSettings", {})).value.providerInstances ?? {};
    writeFileSync(mode, JSON.stringify({ ...JSON.parse(was), hub: "full" }));
    try {
      await set({ usageLimitSources: { h: { kind: "cliproxy", url: "https://hub.invalid", managementKey: "lab-key", enabled: true } }, providerInstances: { ...now, claude_hub: { driver: "claudeAgent", displayName: "Hub", enabled: true, environment: [{ name: "ANTHROPIC_BASE_URL", value: "https://hub.invalid", sensitive: false }] } } }); await sleep(6000);
      const t = await w.thread({ modelSelection: { ...sel, instanceId: "claude_hub" } }); await w.send(t, "limitopen"); await w.idle(t);
    } finally { writeFileSync(mode, was); await set({ usageLimitSources: { h: null } }); }
  },
  // The CLI's file was replaced by an update: another model starts the new one, the same model stays with the old.
  async newcli(w) {
    const t = await w.thread(), bin = `${labs}/${w.lab}/bin/claude`; await w.send(t, "hello"); await w.idle(t);
    const { renameSync: mv, symlinkSync, unlinkSync } = await import("node:fs"); mv(bin, bin + "-next"); symlinkSync(bin + "-next", bin);
    try { await w.send(t, "again"); await w.idle(t, 2); await w.send(t, "other", { modelSelection: { ...sel, model: "claude-opus-4-6" } }); await w.idle(t, 3); } finally { unlinkSync(bin); mv(bin + "-next", bin); }
  },
  async model(w) { const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "again", { modelSelection: { ...sel, model: "claude-opus-4-6" } }); await w.idle(t, 2); },
  async merge(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); const f = randomUUID(); w.threads.push(f);
    await w.cmd("thread.fork", { ...by, sourceThreadId: t, targetThreadId: f, sourcePoint: { type: "latest_stable" } }); await w.send(f, "on the fork"); await w.idle(f);
    await w.cmd("thread.merge_back", { ...by, sourceThreadId: f, targetThreadId: t, sourcePoint: { type: "latest_stable" } }); await w.send(t, "what came back"); await w.idle(t, 2);
  },
  async side(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); const f = randomUUID(); w.threads.push(f);
    await w.cmd("thread.fork", { ...by, sourceThreadId: t, targetThreadId: f, sourcePoint: { type: "latest_stable" }, sideChat: true }); await w.send(f, "aside"); await w.idle(f);
  },
  async promote(w) {
    const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.send(t, "second", { dispatchMode: { type: "queue_after_active" } }); await w.send(t, "third", { dispatchMode: { type: "queue_after_active" } }); const q = w.runs(t);
    await w.cmd("queued-message.promote-to-steer", { threadId: t, queuedRunId: q[1].id, targetRunId: q[0].id }); await sleep(800);
    await w.cmd("queued-run.start", { threadId: t, runId: q[2].id }); await w.idle(t, 3);
  },
  async restart(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.send(t, "instead", { dispatchMode: { type: "restart_active", targetRunId: w.runs(t)[0].id } }); await sleep(1000); await w.idle(t); },
  // A run stopped before its turn began, with another message waiting: at first, and after a restart.
  async quick(w) {
    const q = { dispatchMode: { type: "queue_after_active" } }, stop = async (t, id) => { const end = Date.now() + 5000; let s = ""; while (Date.now() < end) { s = w.runs(t).find((r) => r.id === id)?.status; if (s === "starting") break; await sleep(1); } await w.cmd("run.interrupt", { threadId: t, runId: id }); await sleep(3500); w.log.push(`${s}: ` + w.runs(t).map((r) => r.status).join(" ")); };
    const t = await w.thread(); w.send(t, "slow one"); const r = `run:thread:${t}:ordinal:1`; const a = stop(t, r); await w.send(t, "later", q); await a;
    const u = await w.thread(); await w.send(u, "slow one"); await w.running(u); await w.send(u, "later", q); await w.send(u, "slow two", { dispatchMode: { type: "restart_active", targetRunId: w.runs(u)[0].id } }); await stop(u, w.runs(u)[2].id);
  },
  // A usage limit that resets at once: resumed because the person asked, or because the settings say so.
  async limitask(w) {
    const t = await w.thread(); await w.send(t, "limitsoon now"); await w.idle(t);
    const f = () => JSON.parse(w.rows("select payload_json p from orchestration_v2_projection_turn_items where thread_id = ? and type = 'error' order by ordinal desc", t)[0]?.p ?? "{}").failure;
    await w.cmd("thread.metadata.update", { threadId: t, limitRecovery: { runId: w.runs(t)[0].id, resetAt: f()?.resetAt, autoResume: true } });
    await w.until("the resume", () => w.runs(t).length > 1); await w.idle(t, 2); await sleep(1000);
  },
  async limitauto(w) {
    const set = (on) => w.s.call("server.updateSettings", { patch: { autoResumeLimitedThreads: on, snoozeLimitedThreads: on } }); await set(true);
    try { const t = await w.thread(); await w.send(t, "limitsoon now"); await w.idle(t); await w.until("the resume", () => w.runs(t).length > 1); await w.idle(t, 2); await sleep(1000); } finally { await set(false); }
  },
  // Continuing by hand starts Claude again, with prompt suggestions on or off.
  async limitstop(w) {
    const was = (await w.s.call("server.getSettings", {})).value.promptSuggestionsEnabled;
    try { for (const promptSuggestionsEnabled of [true, false]) { await w.s.call("server.updateSettings", { patch: { promptSuggestionsEnabled } });
    const t = await w.thread(); await w.send(t, "limitsoon now"); await w.idle(t); await w.cmd("thread.stop", { threadId: t }); await sleep(8000);
    await w.cmd("message.dispatch", { ...by, threadId: t, messageId: randomUUID(), text: "", attachments: [], manualContinuationOfRunId: w.runs(t)[0].id, dispatchMode: { type: "start_immediately" } }); await w.idle(t, 2); await sleep(500);
    } } finally { await w.s.call("server.updateSettings", { patch: { promptSuggestionsEnabled: was } }); }
  },
  async held(w) {
    const t = await w.thread(), q = { dispatchMode: { type: "queue_after_active" } }; await w.send(t, "slow one"); await w.running(t);
    await w.send(t, "from an agent", { ...q, createdBy: "agent", creationSource: "mcp" }); await w.send(t, "typed", q); await w.cmd("thread.stop", { threadId: t }); await sleep(1500);
    await w.send(t, "hello"); await sleep(4000);
  },
  async workflow(w) { const t = await w.thread(); await w.send(t, "workflow"); await w.idle(t); await w.idle(t, 2); await sleep(1500); },
  async cite(w) {
    const t = await w.thread(), r = (kind, contextId, o) => ({ version: 1, kind, contextId, label: kind, ...o });
    const q = "[Assistant quote](t3-citation://v1/env/thr/msg?text=a+%3Cb%3E+%26+c&start=1&end=9&prefix=x&suffix=y&comment=why%3F)";
    const text = "see [the file](t3-context://v1/mention/m1), [term](t3-context://v1/terminal/t1) ![pic](t3-context://v1/image/i1)\n[note](t3-context://v1/review-comment/r1) " + q + " and " + q + "\n`[x](t3-context://v1/file/f9)`\n```\n[x](t3-context://v1/file/f8)\n```\n[th](t3-context://v1/thread/h1)";
    await w.send(t, text, { context: { version: 1, records: [r("mention", "m1", { path: "src/a.ts" }), r("terminal", "t1", { terminalId: "1", terminalLabel: "Terminal 1", lineStart: 3, lineEnd: 4, text: "one </context>\ntwo\nthree" }), r("review-comment", "r1", { sectionId: "s", sectionTitle: "Diff", filePath: "b.ts", startIndex: 1, endIndex: 2, rangeLabel: "L1", text: "hm", diff: "+a\n-b\n" }), r("thread", "h1", { environmentId: "env", threadId: "thr", title: "Other" })] } });
    await w.idle(t);
  },
  async compact(w) { const t = await w.thread(); await w.send(t, "/compact"); await w.idle(t); await w.send(t, "hello"); await w.idle(t, 1); await w.send(t, "/compact"); await w.idle(t, 2); },
  // With background compaction on: a copy is compacted beside the thread and taken when the next message would not fit, or for a bare /compact.
  async copy(w) {
    await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: true } });
    try {
      const native = (t) => { const id = JSON.parse(w.rows("select payload_json p from orchestration_v2_projection_provider_threads where json_extract(payload_json,'$.appThreadId') = ?", t)[0].p).nativeThreadRef.nativeId; return [id, w.file(id)]; };
      const t = await w.thread(); await w.send(t, "full 90000"); await w.idle(t); const [a] = native(t); await w.send(t, "full 115000"); await w.idle(t, 2); await sleep(3000);
      await w.send(t, "full 150000"); await w.idle(t, 3); w.log.push(`the same session: ${native(t)[0] === a}`); await sleep(1000); await w.send(t, "hello"); await w.idle(t, 4);
      const [b, lines] = native(t); w.log.push(`the same session: ${b === a}`, `the copy: ${lines.map((l) => [l.type, l.subtype, l.isCompactSummary && "summary", l.forkedFrom && "forked", l.customTitle].filter(Boolean).join("/")).join(" ")}`);
      const u = await w.thread(); await w.send(u, "full 120000"); await w.idle(u); await sleep(3000); await w.send(u, "/compact"); await w.idle(u, 2); await w.send(u, "hello"); await w.idle(u, 3);
      const v = await w.thread(); await w.send(v, "full 120000"); await w.idle(v); await sleep(3000); const n = w.copies(); await w.cmd("thread.archive", { threadId: v }); await sleep(1500); w.log.push(`copies left out: ${n - w.copies()}`);
    } finally { await w.s.call("server.updateSettings", { patch: { backgroundCompactionEnabled: false } }); }
  },
  // Compacted by itself two minutes before its five minutes of prompt cache end; takes over three minutes.
  async warm(w) {
    await w.s.call("server.updateSettings", { patch: { idleCompaction: "beforeCacheExpires" } });
    const t = await w.thread(); await w.send(t, "big"); await w.idle(t); await w.until("the compaction", () => w.runs(t).length > 1, 200000); await w.idle(t, 2);
    await w.s.call("server.updateSettings", { patch: { idleCompaction: "onReturn" } });
  },
  // What the user's own Claude settings say of compaction and tool search, and the Chrome extension in one of their browsers.
  async usersets(w) {
    const L = `${labs}/${w.lab}`, home = `${L}/home`, mine = `${home}/.claude/settings.json`, theirs = `${L}/proj/.claude/settings.json`, chrome = `${home}/Library/Application Support/Google/Chrome`;
    const say = async (own, shared) => { for (const [p, v] of [[mine, own], [theirs, shared]]) if (v) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, v); } else rmSync(p, { force: true }); };
    try {
      mkdirSync(`${chrome}/Profile 1/Extensions/fcoeoabgfenejglbffodgkkbkcdhcgfn`, { recursive: true });
      await say(`{ // mine\n "autoCompactWindow": 150000, "env": { "ENABLE_TOOL_SEARCH": "auto" } }`); const t = await w.thread(); await w.send(t, "env ENABLE_TOOL_SEARCH CLAUDE_CODE_ENABLE_CFC"); await w.idle(t);
      await say(`{ "env": { "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "120k" } }`, `{ "modelSettings": { "claude-sonnet-4-6": { "autoCompactWindow": 160000 } } }`); await w.send(t, "hello"); await w.idle(t, 2);
      await say(`{ "autoCompactWindow": 150000 }`, `{ "modelSettings": { "claude-sonnet-4-6": { "autoCompactWindow": 160000 } } }`); await w.send(t, "hello"); await w.idle(t, 3);
      await say(`{ "autoCompactEnabled": false, "autoCompactWindow": 150000 }`); await w.send(t, "hello"); await w.idle(t, 4);
    } finally { await say(); rmSync(`${home}/Library`, { recursive: true, force: true }); }
  },
  // A schedule's fresh runs stay beside the conversation: a message after them goes on where the user was.
  async aside(w) {
    const t = await w.thread(), task = { createdBy: "agent", creationSource: "server", scheduledTaskId: "scheduled-task:made-up", freshContext: true };
    await w.send(t, "hello"); await w.idle(t); await w.send(t, "the schedule", task); await w.idle(t, 2); await w.send(t, "me again"); await w.idle(t, 3);
    await w.send(t, "slow one", task); await w.running(t); await w.send(t, "queued", { dispatchMode: { type: "queue_after_active" } }); await w.idle(t, 5); await w.send(t, "last"); await w.idle(t, 6);
    const u = await w.thread(); await w.send(u, "the schedule", { ...task, freshContext: undefined }); await w.idle(u); await w.send(u, "the schedule", task); await w.idle(u, 2); await w.send(u, "me"); await w.idle(u, 3);
  },
  // An account that did not see a compaction gets the thread told anew.
  async switchback(w) {
    const two = { instanceId: "claude_two", model: "claude-sonnet-4-6" };
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "second", { modelSelection: two }); await w.idle(t, 2);
    await w.send(t, "/compact", { modelSelection: two }); await w.idle(t, 3); await w.send(t, "back", { modelSelection: sel }); await w.idle(t, 4);
  },
  // `/clear` with words: a new conversation, sent at once, queued, and in a fork that has not begun.
  async fresh(w) {
    const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "start over", { freshContext: true }); await w.idle(t, 2); await w.send(t, "after"); await w.idle(t, 3);
    await w.send(t, "slow one"); await w.running(t); await w.send(t, "anew", { freshContext: true, dispatchMode: { type: "queue_after_active" } }); await w.idle(t, 5);
    const f = randomUUID(); w.threads.push(f); await w.cmd("thread.fork", { ...by, sourceThreadId: t, targetThreadId: f, sourcePoint: { type: "latest_stable" } });
    await w.send(f, "clean fork", { freshContext: true }); await w.idle(f); await w.send(f, "then on", { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }); await w.idle(f, 2);
  },
  // Two accounts over one Codex home: the conversation leaves the first one's process, which another thread keeps.
  async codexshare(w) {
    const now = (await w.s.call("server.getSettings", {})).value.providerInstances ?? {}; await w.s.call("server.updateSettings", { patch: { providerInstances: { ...now, codex_twin: { driver: "codex", displayName: "Twin", enabled: true, config: {} } } } }); await sleep(3000);
    const one = { instanceId: "codex", model: "gpt-5.4" }, two = { instanceId: "codex_twin", model: "gpt-5.4" };
    const t = await w.thread({ modelSelection: one }), u = await w.thread({ modelSelection: one }); await w.send(t, "hello"); await w.idle(t); await w.send(u, "hello"); await w.idle(u);
    await w.send(t, "over there", { modelSelection: two }); await w.idle(t, 2); await w.send(u, "still here"); await w.idle(u, 2); await w.send(t, "and back", { modelSelection: one }); await w.idle(t, 3);
  },
  // Two threads on one Codex: both have T3's tools again after the server or that Codex went, and the last one to be put away ends it.
  async codextools(w) {
    const at = `${labs}/${w.lab}/${w.which}`, f = `${labs}/${w.lab}/codex.${readFileSync(at + ".port", "utf8").trim()}.servers.json`, m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } };
    const a = await w.thread(m), b = await w.thread(m), say = async (t, x) => { rmSync(f, { force: true }); await w.send(t, x); await w.idle(t, w.runs(t).length); w.log.push(`${t === a ? "a" : "b"} ${x}: ${w.runs(t).at(-1).status}, T3's tools ${existsSync(f)}`); };
    await say(a, "hello"); await say(b, "hello"); await w.restart("TERM"); await say(a, "again"); await say(b, "again"); await say(a, "crash"); await sleep(1500); await say(a, "on"); await say(b, "on");
    await w.restart("TERM"); await say(a, "last"); await w.cmd("thread.archive", { threadId: a }); await sleep(2500);
    w.log.push("then " + w.rows("select s.status s from orchestration_v2_projection_provider_sessions s join orchestration_v2_projection_provider_threads h using (provider_session_id) where h.thread_id = ?", a).map((r) => r.s));
  },
  async delegate(w) {
    const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); const r = w.runs(t)[0];
    await w.cmd("delegated_task.request", { ...by, createdBy: "agent", creationSource: "mcp", parentThreadId: t, parentRunId: r.id, parentNodeId: r.rootNodeId, task: "hello child", title: "Child", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default" });
    const kid = await w.until("a child", () => w.rows("select thread_id id from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ?", t)[0]);
    if (kid) { w.threads.push(kid.id); await w.idle(kid.id); } await sleep(1000); await w.cmd("run.interrupt", { threadId: t, runId: r.id }); await sleep(1500); await w.idle(t);
  },
  async dismiss(w) {
    const t = await w.thread(); await w.send(t, "ask me");
    const ask = await w.until("a request", () => w.rows("select runtime_request_id id from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0]);
    if (ask) await w.cmd("thread.user-input.dismiss", { threadId: t, requestId: ask.id }); await sleep(1500); await w.cmd("thread.stop", { threadId: t }); await w.idle(t);
  },
  async recover(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.send(t, "later", { dispatchMode: { type: "queue_after_active" } }); await w.restart("KILL"); await sleep(4000); await w.idle(t); },
  async reboot(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.restart("TERM"); await sleep(4000); await w.idle(t); await w.send(t, "hello"); await w.idle(t, 2); },
  async asked(w) {
    for (const [x, how, o] of [["ask me", "KILL"], ["ask me", "TERM"], ["approve please", "TERM", { runtimeMode: "approval-required" }]]) { const t = await w.thread(o); await w.send(t, x); await w.until("a request", () => w.rows("select 1 from orchestration_v2_projection_runtime_requests where thread_id = ? and status = 'pending'", t)[0]); await w.restart(how); await sleep(4000); await w.idle(t); }
  },
  // The server goes while a worktree is being set up, and while a delegated child is at work.
  async rebootsetup(w) {
    for (const how of ["TERM", "KILL"]) {
      const p = await w.repo([{ id: "up", name: "Up", command: "sleep 6; echo made > made.txt", icon: "configure", runOnWorktreeCreate: true, async: false }]);
      const t = await w.launch(p); await sleep(3500); await w.restart(how); await sleep(9000); await w.idle(t); const at = w.row(t).worktreePath; w.log.push(`${how} ${w.runs(t).map((r) => r.status)} there ${!!at && existsSync(at)} made ${!!at && existsSync(at + "/made.txt")}`);
    }
  },
  // The server goes while a title is being written: the next one writes it.
  async reboottitle(w) {
    const was = (await w.s.call("server.getSettings", {})).value?.textGenerationModelSelection, set = (v) => w.s.call("server.updateSettings", { patch: { textGenerationModelSelection: v } });
    await set({ instanceId: "claudeAgent", model: "claude-haiku-5-5" });
    for (const how of ["TERM", "KILL"]) {
      const t = await w.thread(); await w.send(t, "hello, take your time"); await w.idle(t); await w.cmd("thread.metadata.update", { threadId: t, regenerateTitle: true }); await sleep(2000); await w.restart(how); await sleep(8000); await w.idle(t);
      const r = w.row(t); w.log.push(`${how} ${r.title} ${JSON.stringify(r.titleRegeneration)} ${r.lastTitleRegeneration?.status}`);
    }
    if (was) await set(was);
  },
  async rebootchild(w) {
    for (const how of ["TERM", "KILL"]) {
      const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); const r = w.runs(t)[0], id = `cmd-${randomUUID()}`;
      await w.cmd("delegated_task.request", { ...by, commandId: id, createdBy: "agent", creationSource: "mcp", parentThreadId: t, parentRunId: r.id, parentNodeId: r.rootNodeId, task: "slow child", title: "Child", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default" }); await sleep(2000);
      const kid = w.rows("select thread_id t from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ?", t)[0]?.t; if (kid) w.threads.push(kid); await w.restart(how); await sleep(6000); await w.idle(t); if (kid) await w.idle(kid); await sleep(1500); await w.idle(t);
      w.log.push(`${how} parent ${w.runs(t).map((r) => r.status)} child ${kid && w.runs(kid).map((r) => r.status)}`);
    }
  },
  // A delegated prompt no agent had taken when the server was killed: it waits for the person, it is not sent again.
  async rebootkid(w) {
    const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); const r = w.runs(t)[0];
    await w.cmd("delegated_task.request", { ...by, createdBy: "agent", creationSource: "mcp", parentThreadId: t, parentRunId: r.id, parentNodeId: r.rootNodeId, task: "slow child", title: "Child", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default" });
    await w.restart("KILL"); await sleep(8000); await w.idle(t);
    const kid = w.rows("select thread_id t from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ?", t)[0]?.t; w.threads.push(kid); w.log.push("child " + w.runs(kid).map((r) => [r.status, r.queueHeld, r.queuePosition]));
  },
  // A launch in a new worktree: its setup script, one that fails, one that is cancelled, and the settle script.
  async tree(w) {
    const p = await w.repo([{ id: "up", name: "Up", command: 'echo "in $T3CODE_WORKTREE_PATH"; echo made > made.txt', icon: "configure", runOnWorktreeCreate: true, async: false }]);
    const t = await w.launch(p); await w.idle(t); await w.shows(t); w.log.push("made: " + existsSync(w.row(t).worktreePath + "/made.txt"));
  },
  async treebg(w) { const p = await w.repo([{ id: "up", name: "Up", command: "sleep 1; echo late", icon: "configure", runOnWorktreeCreate: true }]); const t = await w.launch(p); await w.idle(t); await sleep(1500); await w.shows(t); },
  async treefail(w) { const p = await w.repo([{ id: "up", name: "Up", command: "echo oops; exit 3", icon: "configure", runOnWorktreeCreate: true, async: false }]); const t = await w.launch(p); await w.idle(t); await w.shows(t); await w.send(t, "hello again"); await w.idle(t, 2); await w.shows(t); },
  async treecancel(w) { const p = await w.repo([{ id: "up", name: "Up", command: "sleep 20", icon: "configure", runOnWorktreeCreate: true, async: false }]); const t = await w.launch(p); await sleep(2000); await w.call("worktreeSetup.cancel", { threadId: t }); await w.idle(t); await w.shows(t); await w.call("worktreeSetup.cancel", { threadId: t }); },
  // What may happen to a thread while its worktree is still being prepared.
  async treearchive(w) {
    const p = await w.repo([{ id: "up", name: "Up", command: "sleep 6; echo up", icon: "configure", runOnWorktreeCreate: true, async: false }]);
    for (const how of ["thread.archive", "thread.delete", "thread.stop", "run.interrupt", "thread.settle", "queued-run.cancel"]) {
      const t = await w.launch(p); await sleep(1500); const id = w.runs(t)[0]?.id; w.log.push(how + " " + w.runs(t)[0]?.status);
      await w.cmd(how, { threadId: t, ...(how.includes("run") ? { runId: id } : {}) }); await sleep(2500); await w.send(t, "and now"); await sleep(9000); w.log.push(w.runs(t).map((r) => r.status).join(" "));
      if (how === "run.interrupt") { await w.cmd("prepared-run.retry", { threadId: t, runId: id }); await sleep(8000); w.log.push(w.runs(t).map((r) => r.status).join(" ")); }
    }
  },
  async treebase(w) { const p = await w.repo([]); const t = await w.launch(p, { baseRef: "nowhere" }); await w.idle(t); await w.shows(t); const u = await w.launch(p, { branch: "feature/mine" }); await w.idle(u); await w.shows(u); const v = await w.launch(p, { branch: "feature/mine" }); await w.idle(v); await w.shows(v); },
  // A launch without words: the first message waits for the worktree, and never runs in the project's own checkout when there is none.
  async treeempty(w) {
    const p = await w.repo([{ id: "up", name: "Up", command: "sleep 2; echo up > made.txt", icon: "configure", runOnWorktreeCreate: true, async: false }]);
    const t = await w.launch(p, {}, { initialMessage: undefined }); await w.send(t, "edit one"); await w.idle(t); w.log.push("in " + !!w.row(t).worktreePath);
    writeFileSync(w.root(p) + "/.git/hooks/post-checkout", "#!/bin/sh\nexit 1\n", { mode: 0o755 }); const u = await w.launch(p, {}, { initialMessage: undefined }); await sleep(1500); await w.send(u, "edit two"); await w.send(u, "again", { deliveryIntent: "auto" }); await sleep(1500); w.log.push("in " + w.row(u).worktreePath);
    await w.shows(t); await w.shows(u);
  },
  // The pull request of a thread's branch is found and kept on the thread.
  async branchpull(w) {
    const p = await w.repo([]), git = (...a) => execFileSync("git", ["-C", w.root(p), ...a]), pull = (t) => w.log.push("pull " + JSON.stringify([w.row(t).branchPullRequest, w.row(t).pullRequests]));
    git("remote", "add", "origin", "https://github.com/acme/widgets.git"); const all = {};
    for (const n of [4, 5, 6, 7]) { git("branch", `change-${n}`); git("update-ref", `refs/remotes/origin/change-${n}`, "main"); all[n] = await w.thread({ projectId: p, branch: `change-${n}` }); }
    const none = await w.thread({ projectId: p, branch: "main" }); await sleep(6000); for (const t of [...Object.values(all), none]) pull(t);
    await w.cmd("thread.metadata.update", { threadId: all[4], branch: "change-5" }); await sleep(4000); pull(all[4]);
    await w.cmd("thread.metadata.update", { threadId: all[4], branch: null }); await sleep(3000); pull(all[4]);
    await w.cmd("thread.metadata.update", { threadId: none, branch: "change-4" }); await w.send(none, "hello"); await w.idle(none); await sleep(5000); pull(none);
  },
  // A plain folder of repositories: each is snapshotted on its own.
  async repos(w) {
    const p = await w.plain(["api", "web"]), t = await w.thread({ projectId: p });
    await w.send(t, "write api"); await w.idle(t); await w.send(t, "write api,web"); await w.idle(t, 2); await w.send(t, "hello"); await w.idle(t, 3);
    for (const [a, b] of [[0, 1], [1, 2], [2, 3]]) await w.call("orchestration.getTurnDiff", { threadId: t, fromTurnCount: a, toTurnCount: b });
    await w.call("orchestration.getFullThreadDiff", { threadId: t, toTurnCount: 3 });
    for (const c of w.checkpoints(t).slice(0, 3)) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c.s, checkpointId: c.c });
    await sleep(1500);
  },
  // The same project in a worktree thread: a task folder with a worktree of each.
  async folder(w) {
    const p = await w.plain(["api", "web"]), t = await w.launch(p, {}); await w.idle(t); await w.shows(t);
    const at = w.row(t).worktreePath; w.log.push("folder " + at + " " + w.row(t).branch); w.log.push("holds " + (at ? readdirSync(at).sort().join(" ") : ""));
    await w.call("workspace.taskFolder", { worktreePath: at ?? "/none" });
    await w.send(t, "write api"); await w.idle(t, 2); await w.send(t, "write api,web"); await w.idle(t, 3);
    const c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? and app_run_ordinal = 2", t)[0];
    if (c) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c.s, checkpointId: c.c }); await sleep(2500);
    for (const d of ["api", "web"]) w.log.push(d + " " + (existsSync(join(at ?? "/none", d, "made.txt")) ? readFileSync(join(at, d, "made.txt"), "utf8") : "none"));
  },
  // A repository that holds another one: its own worktree, and one of the inner one inside it.
  async foldernest(w) {
    const p = await w.plain(["", "libs/ui"]), t = await w.launch(p, { branch: "feature/both" }); await w.idle(t); await w.shows(t); await w.tree(t);
    const u = await w.launch(p, { repositories: [] }); await w.idle(u); await w.tree(u);
    const v = await w.launch(p, { repositories: [{ path: w.root(p) + "/none" }] }); await w.idle(v);
  },
  // Choosing repositories, adding one later, and losing one on disk.
  async folderpick(w) {
    const p = await w.plain(["api", "web"]), t = await w.launch(p, { repositories: [{ path: w.root(p) + "/api" }] }); await w.idle(t); await w.tree(t);
    await w.call("workspace.addTaskFolderRepository", { threadId: t, repositoryPath: w.root(p) + "/web" }); await w.tree(t);
    await w.call("workspace.addTaskFolderRepository", { threadId: t, repositoryPath: w.root(p) + "/web" });
    const at = w.row(t).worktreePath; rmSync(at + "/web", { recursive: true }); await w.send(t, "hello"); await w.idle(t, 2); await w.tree(t);
    rmSync(at, { recursive: true }); await w.send(t, "hello"); await w.idle(t, 3); await w.tree(t);
    rmSync(at + "/api", { recursive: true }); mkdirSync(at + "/api"); execFileSync("git", ["-C", at + "/api", "init", "-q"]); await w.send(t, "hello"); await w.idle(t, 4); await w.tree(t);
  },
  // The project's own layout command: unapproved, approved, failing, and its teardown.
  async folderlay(w) {
    const p = await w.plain(["api", "web"]), root = w.root(p), lay = (create, remove) => writeFileSync(root + "/t3.json", JSON.stringify({ worktreeLayout: { create, ...(remove ? { remove } : {}) } }));
    const make = 'mkdir -p "$T3_WORKTREE_ROOT"; for r in $T3_WORKTREE_REPOSITORIES; do git -C "$r" worktree add -q -b "$T3_WORKTREE_BRANCH" "$T3_WORKTREE_ROOT/$(basename "$r")" || exit 1; done; env | grep ^T3_ | sort > "$T3_WORKTREE_ROOT/env.txt"';
    lay(make, "echo gone >> $T3_PROJECT_ROOT/gone.txt"); const a = await w.launch(p, {}); await w.idle(a); await w.shows(a);
    for (const c of [make, make + "; exit 3", 'mkdir -p "$T3_WORKTREE_ROOT/api"; git -C "$T3_WORKTREE_ROOT/api" init -q']) {
      lay(c, "echo gone >> $T3_PROJECT_ROOT/gone.txt"); await w.call("workspace.approveLayoutCommands", { projectId: p, approvals: [{ kind: "create", command: c }, { kind: "remove", command: "echo gone >> $T3_PROJECT_ROOT/gone.txt" }] });
      const t = await w.launch(p, {}); await w.idle(t); await w.shows(t); await w.tree(t); if (w.row(t).worktreePath) w.log.push(readFileSync(w.row(t).worktreePath + "/env.txt", "utf8"));
    }
    w.log.push("gone: " + (existsSync(root + "/gone.txt") ? readFileSync(root + "/gone.txt", "utf8") : ""));
    for (const r of ["api", "web"]) w.log.push(execFileSync("git", ["-C", root + "/" + r, "branch", "--format=%(refname:short)"], { encoding: "utf8" }));
  },
  // One repository cannot get its worktree: found ones are left out, chosen ones fail the launch.
  async folderbad(w) {
    const p = await w.plain(["api", "web"]), root = w.root(p); writeFileSync(root + "/web/.git/hooks/post-checkout", "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const t = await w.launch(p, {}); await w.idle(t); await w.shows(t); await w.tree(t);
    const u = await w.launch(p, { repositories: [{ path: root + "/api" }, { path: root + "/web" }] }); await w.idle(u); await w.shows(u); await w.tree(u);
    for (const r of ["api", "web"]) w.log.push(execFileSync("git", ["-C", root + "/" + r, "worktree", "list"], { encoding: "utf8" }).split("\n").length + " " + execFileSync("git", ["-C", root + "/" + r, "branch", "--format=%(refname:short)"], { encoding: "utf8" }));
    // A project of one repository: Git keeps the worktree whose hook failed, and so its branch.
    const q = await w.repo([]); writeFileSync(w.root(q) + "/.git/hooks/post-checkout", "#!/bin/sh\nexit 1\n", { mode: 0o755 }); const v = await w.launch(q, {}); await w.idle(v); await w.shows(v); await w.tree(v);
    w.log.push(execFileSync("git", ["-C", w.root(q), "worktree", "list"], { encoding: "utf8" }).split("\n").length + " " + execFileSync("git", ["-C", w.root(q), "branch", "--format=%(refname:short)"], { encoding: "utf8" }));
  },
  // The worktree calls of a client in a project with several repositories.
  async foldervcs(w) {
    const p = await w.plain(["", "libs/ui"]), root = w.root(p), r = await w.call("vcs.createWorktree", { cwd: root, refName: "main", newRefName: "feat/x", path: null });
    const at = r.value?.worktree?.path; w.log.push("there " + (at && existsSync(at + "/libs/ui/a.txt")));
    const t = await w.thread({ projectId: p, branch: "feat/x", worktreePath: at }); await w.call("vcs.removeWorktree", { cwd: root, path: at }); await w.cmd("thread.delete", { threadId: t }); await sleep(500);
    writeFileSync(at + "/libs/ui/new.txt", "x"); await w.call("vcs.removeWorktree", { cwd: root, path: at }); await w.call("vcs.removeWorktree", { cwd: root, path: at, force: true }); w.log.push("left " + existsSync(at));
    await w.call("vcs.createWorktree", { cwd: root, refName: "nowhere", newRefName: "feat/y", path: null });
  },
  async treesettle(w) {
    const p = await w.repo([{ id: "down", name: "Down", command: 'echo "$T3CODE_PROJECT_ROOT" > ../settled.txt; echo x >> ../times.txt', icon: "configure", runOnWorktreeCreate: false, runOnSettle: true }]);
    const t = await w.launch(p); await w.idle(t); const at = w.row(t), o = { projectId: p, branch: at.branch, worktreePath: at.worktreePath }, u = await w.thread(o), dir = dirname(at.worktreePath);
    await sleep(500); await w.cmd("thread.settle", { threadId: t }); await sleep(2500); w.log.push("while another works: " + existsSync(dir + "/settled.txt") + " " + w.rows("select count(*) n from pending_settle_scripts where thread_id = ?", t)[0].n);
    await w.cmd("thread.settle", { threadId: u }); await sleep(3500);
    const read = (f) => { try { return readFileSync(`${dir}/${f}`, "utf8"); } catch { return "nothing"; } };
    w.log.push("after both: " + JSON.stringify([read("settled.txt"), read("times.txt"), w.rows("select count(*) n from pending_settle_scripts where thread_id in (?, ?)", t, u)[0].n]));
  },
  // A thread whose worktree folder went away between turns, then its branch too, then one the server did not make.
  async treegone(w) {
    const p = await w.repo([{ id: "up", name: "Up", command: "echo made >> made.txt", icon: "configure", runOnWorktreeCreate: true, async: false }]), root = w.rows("select workspace_root r from projection_projects where project_id = ?", p)[0].r;
    const t = await w.launch(p); await w.idle(t); const at = w.row(t), has = () => w.log.push("there: " + existsSync(at.worktreePath + "/a.txt") + " " + existsSync(at.worktreePath + "/made.txt"));
    rmSync(at.worktreePath, { recursive: true }); await w.send(t, "hello again"); await w.idle(t, 2); has();
    rmSync(at.worktreePath, { recursive: true }); execFileSync("git", ["-C", root, "worktree", "prune"]); execFileSync("git", ["-C", root, "branch", "-D", at.branch]); mkdirSync(at.worktreePath + "/node_modules", { recursive: true });
    await w.send(t, "hello third"); await w.idle(t, 3); has(); w.log.push(String(execFileSync("git", ["-C", at.worktreePath, "branch", "--show-current"])).trim());
    const other = root + "-own"; execFileSync("git", ["-C", root, "worktree", "add", "-q", "-b", "own", other]); const u = await w.thread({ projectId: p, branch: "own", worktreePath: other });
    rmSync(other, { recursive: true }); await w.send(u, "hello"); await w.idle(u); w.log.push("own there: " + existsSync(other));
  },
  // Codex: plain turns, its tools, steering, stopping, and a thread that goes from one provider to the other and back.
  async codex(w) { const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(m); for (const [i, x] of ["hello there", "run command", "again"].entries()) { await w.send(t, x); await w.idle(t, i + 1); } },
  // Codex will not start a turn, or ends instead: its own words stay out unless they are known to help.
  async codexno(w) {
    const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(m); let n = 0;
    for (const x of ["hello", "refuse key=sk-abcdefghijklmnopqrstu at https://u:p@x.invalid/?a=1", "refuse invalid value for `sandbox_mode`: `DangerFullAccess` is not in the allowed set [ReadOnly]", "refuse managed requirements do not allow `:workspace` here", "/goal refuse this", "vanish", "hello again"]) { await w.send(t, x); await w.idle(t, ++n); await sleep(500); }
  },
  // Codex dies in the middle of a turn, and T3 closes one that is busy because its settings changed: what its turn is afterwards, and the next message.
  async codexgone(w) {
    const on = (instanceId) => ({ modelSelection: { instanceId, model: "gpt-5.4" } }), t = await w.thread(on("codex")); await w.send(t, "crash"); await w.idle(t); await sleep(2000); await w.send(t, "hello"); await w.idle(t, 2); await sleep(1500);
    const was = (await w.s.call("server.getSettings", {})).value.providerInstances;
    for (const [id, model, x] of [["codex_twin", "gpt-5.4", "hang on"], ["codex_twin", "gpt-5.4", "approvefile"], ["claude_two", "claude-sonnet-4-6", "slowtool"], ["claude_two", "claude-sonnet-4-6", "approve please"], ["claude_two", "claude-sonnet-4-6", "slow one"]]) {
      const u = await w.thread({ modelSelection: { instanceId: id, model }, ...(/^approve/.test(x) ? { runtimeMode: "approval-required" } : {}) }); await w.send(u, x); await w.running(u);
      try { await w.s.call("server.updateSettings", { patch: { providerInstances: { ...was, [id]: { ...was[id], enabled: false } } } }); await w.until("the end", () => w.runs(u)[0].status !== "running", 25_000); await sleep(1500); }
      finally { await w.s.call("server.updateSettings", { patch: { providerInstances: was } }); }
    }
  },
  // A Codex dies under two threads at once: the command the other one ran is cut off, not failed, and its next prompt says so.
  async codexboth(w) {
    const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, a = await w.thread(m), b = await w.thread(m); await w.send(a, "hang on"); await w.running(a); await sleep(500); await w.send(b, "crash"); await w.idle(b); await w.idle(a); await sleep(1500);
    w.log.push(`a ${w.runs(a)[0].status} ${w.rows("select status s from orchestration_v2_projection_turn_items where thread_id = ? and type = 'command_execution'", a).map((r) => r.s)} lost ${w.runs(a)[0].restartCancelledBackgroundWork?.map((x) => x.label)}`);
    await Promise.all([w.send(a, "hello"), w.send(b, "hello")]); await w.idle(a, 2); await w.idle(b, 2);
  },
  // What becomes of an open approval or question when its thread is stopped, put away, moved to another agent or written to.
  async pending(w) {
    for (const [instanceId, model, other] of [["claudeAgent", "claude-sonnet-4-6", { instanceId: "codex", model: "gpt-5.4" }], ["codex", "gpt-5.4", sel]]) for (const x of ["approve please", "ask me"]) for (const how of ["run.interrupt", "thread.stop", "thread.archive", "thread.settle", "thread.delete", "provider.switch", "send"]) { if (process.env.ONLY && process.env.ONLY !== `${instanceId} ${x} ${how}`) continue;
      const t = await w.thread({ modelSelection: { instanceId, model }, runtimeMode: "approval-required" }), open = () => w.rows("select runtime_request_id id, status, json_extract(payload_json,'$.responseCapability.type') c from orchestration_v2_projection_runtime_requests where thread_id = ?", t); await w.send(t, x);
      await w.until("a request", () => open()[0]); await sleep(300); const r = w.runs(t)[0];
      if (how === "send") await w.send(t, "never mind"); else await w.cmd(how, { threadId: t, ...(how === "run.interrupt" ? { runId: r.id } : how === "provider.switch" ? { modelSelection: other } : {}) });
      await sleep(2500); w.log.push(`${instanceId} ${x} ${how}: ${open().map((q) => q.status + "/" + q.c)} ${w.runs(t).map((q) => q.status)}`);
      if (/interrupt|stop|switch/.test(how)) { await w.send(t, "hello", how === "provider.switch" ? { modelSelection: other } : {}); await sleep(2500); w.log.push(`then ${open().map((q) => q.status + "/" + q.c)} ${w.runs(t).map((q) => q.status)}`); }
      if (how === "send" && w.runs(t).at(-1).status !== "completed") { await w.cmd("thread.stop", { threadId: t }); await sleep(1000); }
    }
    await sleep(20_000);
  },
  // A Codex conversation that fails for good is left for a new one.
  // Work of Codex that ends after its turn: a command and a child each bring the thread back.
  async codexwake(w) {
    const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } };
    for (const x of ["background", "sublate"]) { const t = await w.thread(m); await w.send(t, x); await w.idle(t, 2); await sleep(500); }
    const t = await w.thread(m); await w.send(t, "background"); await w.idle(t); await w.cmd("thread.archive", { threadId: t }); await sleep(1500);
  },
  async codexlost(w) {
    const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(m); let n = 0;
    for (const x of ["hello", "scramble", "hello again", "and more"]) { await w.send(t, x); await w.idle(t, ++n); await sleep(500); }
  },
  // Claude ends before it says a word.
  async claudeno(w) {
    for (const model of ["lab-root", "lab-lost", "lab-exit", "lab-eperm"]) {
      const m = { modelSelection: { instanceId: "claudeAgent", model } }, t = await w.thread(); await w.send(t, "hello", m); await w.idle(t); await w.send(t, "hello again", { modelSelection: sel }); await w.idle(t, 2);
      await w.send(t, "and again", m); await w.idle(t, 3); await w.send(t, "at last", { modelSelection: sel }); await w.idle(t, 4);
    }
  },
  async claudedeaf(w) { const t = await w.thread(); await w.send(t, "hello", { modelSelection: { instanceId: "claudeAgent", model: "lab-deaf" } }); await w.idle(t); },
  // Back to an earlier turn, and on from there.
  async rollon(w) {
    const t = await w.thread(); for (const [i, x] of ["hello one", "hello two", "hello three"].entries()) { await w.send(t, x); await w.idle(t, i + 1); await sleep(300); }
    const c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? and app_run_ordinal is not null order by app_run_ordinal", t);
    if (c.length > 1) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[1].s, checkpointId: c[1].c }); await sleep(2500); await w.send(t, "hello four"); await w.idle(t, 4); await w.send(t, "hello five"); await w.idle(t, 5);
  },
  // What a suggestion for the next prompt used is kept for the usage page.
  async receipt(w) {
    await w.s.call("server.updateSettings", { patch: { promptSuggestionsEnabled: true } });
    try { const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(m); await w.send(t, "hello there"); await w.idle(t); await sleep(1500); const d = `${labs}/${w.lab}/${w.which}/userdata/usage/codex-samples`; for (const f of existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => f.includes(encodeURIComponent(w.rows("select json_extract(payload_json,'$.nativeThreadRef.nativeId') n from orchestration_v2_projection_provider_threads where json_extract(payload_json,'$.appThreadId') = ?", t)[0]?.n))) : ["none"]) w.log.push(`receipts ${f.split("/")[0]} ` + (f === "none" ? "" : readFileSync(`${d}/${f}`, "utf8"))); }
    finally { await w.s.call("server.updateSettings", { patch: { promptSuggestionsEnabled: false } }); }
  },
  // Signing in an MCP server through the thread's agent.
  async signin(w) {
    const t = await w.thread(), on = (server, more = {}) => ({ threadId: t, providerThreadId: w.rows("select provider_thread_id p from orchestration_v2_projection_provider_threads where json_extract(payload_json, '$.appThreadId') = ?", t)[0]?.p ?? "provider-thread:none", server, ...more });
    await w.call("provider.mcpSignIn.start", on("login")); await w.send(t, "hello"); await w.idle(t);
    for (const n of ["login", "login-bad"]) await w.call("provider.mcpSignIn.start", on(n));
    for (const u of ["", "http://", "localhost:1/callback", "http://127.0.0.1:1/callback?code=x"]) await w.call("provider.mcpSignIn.complete", on("login", { callbackUrl: u }));
    await w.call("provider.mcpSignIn.complete", on("never", { callbackUrl: "http://127.0.0.1:1/callback?code=x" }));
  },
  // Agents left alone: a thread leaves a shared Codex after two minutes, one somebody looks at and one with a server of its own later. Takes over three minutes.
  async leave(w) {
    const at = `${labs}/${w.lab}/${w.which}/codex-asked.log`; rmSync(at, { force: true });
    const now = (await w.s.call("server.getSettings", {})).value.providerInstances ?? {}; await w.s.call("server.updateSettings", { patch: { providerInstances: { ...now, codex_leave: { driver: "codex", displayName: "Leave", enabled: true, environment: [{ name: "FAKE_CODEX_LOG", value: at, sensitive: false }] } } } }); await sleep(3000);
    const m = { modelSelection: { instanceId: "codex_leave", model: "gpt-5.4" } }, [a, b, c] = [await w.thread(m), await w.thread(m), await w.thread(m)], p = await w.thread(), names = { [a]: "left", [b]: "busy", [c]: "looked at" };
    await w.send(p, "slow one"); await w.running(p); const r = w.runs(p)[0], id = `cmd-${randomUUID()}`, kid = "thread:delegated-task:" + id; w.threads.push(kid); names[kid] = "child";
    await w.cmd("delegated_task.request", { commandId: id, ...by, createdBy: "agent", creationSource: "mcp", parentThreadId: p, parentRunId: r.id, parentNodeId: r.rootNodeId, task: "hello child", ...m, runtimeMode: "full-access", interactionMode: "default" });
    await w.idle(kid); await w.cmd("delegated_task.completion-delivery.acknowledge", { parentThreadId: p, taskId: "node:delegated-task:" + id, observedByRunId: r.id }); await w.send(kid, "and then"); await w.idle(kid, 2); await w.idle(p);
    w.s.stream("orchestration.subscribeThread", { threadId: c }, () => {}); for (const t of [a, c]) { await w.send(t, "hello there"); await w.idle(t); }
    for (let n = 1; n <= 4; n++) { await w.send(b, "hello there"); await w.idle(b, n); if (n < 4) await sleep(50000); }
    const native = Object.fromEntries(Object.keys(names).map((t) => [w.rows("select json_extract(payload_json,'$.nativeThreadRef.nativeId') n from orchestration_v2_projection_provider_threads where thread_id = ? and driver = 'codex'", t)[0]?.n, names[t]]));
    const said = () => { for (const l of readFileSync(at, "utf8").split("\n")) { const j = l.match(/"method":"(thread\/(?:unsubscribe|archive))".*?"threadId":"([^"]+)"/); if (j) w.log.push(`${j[1]} ${native[j[2]] ?? j[2]}`); } rmSync(at); }; said();
    w.log.push(`the plain agent: ${w.rows("select status s from orchestration_v2_projection_provider_sessions where provider_session_id like ?", `%${p}%`)[0]?.s}`);
    await w.send(a, "back again"); await w.idle(a, 2);
  },
  // A Codex that this release does not work with.
  async codexold(w) {
    const now = (await w.call("server.getSettings", {})).value.providerInstances ?? {}; await w.call("server.updateSettings", { patch: { providerInstances: { ...now, codex_old: { driver: "codex", displayName: "Old", enabled: true, environment: [{ name: "FAKE_CODEX_VERSION", value: "0.140.0", sensitive: false }] } } } }); await sleep(3000);
    const t = await w.thread({ modelSelection: { instanceId: "codex_old", model: "gpt-5.4" } }); await w.send(t, "hello there"); await w.idle(t);
  },
  // A session that the agent saved by itself becomes a thread with its history. Needs the agents of agents.mjs.
  async savedsession(w) {
    const take = async (instanceId, more = {}) => { const r = await w.call("server.importAcpRegistrySession", { instanceId, projectId: w.project, sessionId, ...more }); const t = r.value?.threadId ?? r.cause?.[0]?.error?.threadId; if (t && !w.threads.includes(t)) w.threads.push(t); return t; };
    let sessionId = "saved-" + randomUUID(); const t = await take("acp", { title: "Saved one", updatedAt: "2026-01-02T03:04:05.000Z" }); await take("acp");
    await w.send(t, "hello", { modelSelection: { instanceId: "acp", model: w.row(t).modelSelection.model } }); await w.idle(t); await take("acp");
    sessionId = "saved-" + randomUUID(); await take("bare"); await take("bare"); sessionId = "saved-" + randomUUID(); await take("two");
  },
  // Muse has no way back.
  async museback(w) {
    const m = { modelSelection: { instanceId: "muse", model: "muse-spark-1.3" } }, t = await w.thread(m); await w.send(t, "hello"); await w.idle(t); await w.send(t, "again"); await w.idle(t, 2);
    const c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? order by app_run_ordinal", t);
    if (c.length > 1) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[0].s, checkpointId: c[0].c, restoreFiles: false }); await sleep(1500);
  },
  // An account's id that now stands for another agent cannot open its old conversations.
  async rebound(w) {
    const is = async (driver) => { const now = (await w.s.call("server.getSettings", {})).value.providerInstances ?? {}; await w.s.call("server.updateSettings", { patch: { providerInstances: { ...now, swap: { driver, displayName: "Swap", enabled: true } } } }); await sleep(3000); };
    await is("claudeAgent"); const m = { modelSelection: { ...sel, instanceId: "swap" } }, t = await w.launch(await w.repo([]), {}, m); await w.idle(t); await w.send(t, "edit two", m); await w.idle(t, 2);
    const at = w.row(t).worktreePath; await is("codex"); const c = w.rows("select checkpoint_id c, scope_id s from orchestration_v2_projection_checkpoints where thread_id = ? order by app_run_ordinal", t);
    rmSync(at, { recursive: true, force: true }); if (c.length > 1) await w.cmd("checkpoint.rollback", { threadId: t, scopeId: c[0].s, checkpointId: c[0].c, restoreFiles: false }); await sleep(4000); w.log.push(`there: ${existsSync(at)}`);
    await w.send(t, "hello", m); await w.idle(t, 3);
  },
  async codexstop(w) { const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(m); await w.send(t, "hang on"); await w.running(t); await w.send(t, "more", { dispatchMode: { type: "steer_active", targetRunId: w.runs(t)[0].id } }); await sleep(800); await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await w.idle(t); await w.send(t, "hello"); await w.idle(t, 2); },
  async codexmix(w) { const t = await w.thread(); await w.send(t, "hello"); await w.idle(t); await w.send(t, "second", { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }); await w.idle(t, 2); await w.send(t, "third", { modelSelection: sel }); await w.idle(t, 3); },
  // Steers nobody read go behind what was queued before them, in the order they were sent.
  async unread(w) {
    const m = { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }, t = await w.thread(m); await w.send(t, "brief one"); await w.running(t);
    await w.send(t, "queued first", { dispatchMode: { type: "queue_after_active" } }); await w.send(t, "steer one", { deliveryIntent: "auto" }); await w.send(t, "queued last", { dispatchMode: { type: "queue_after_active" } }); await w.send(t, "steer two", { deliveryIntent: "auto" });
    await w.idle(t, 5); w.log.push("said " + w.rows("select json_extract(m.payload_json,'$.text') x from orchestration_v2_projection_runs r join orchestration_v2_projection_messages m on m.message_id = json_extract(r.payload_json,'$.userMessageId') where r.thread_id = ? order by json_extract(r.payload_json,'$.startedAt') is null, json_extract(r.payload_json,'$.startedAt')", t).map((r) => r.x).join(" > "));
  },
  async codexsteer(w) {
    const t = await w.thread({ modelSelection: { instanceId: "codex", model: "gpt-5.4" } }), to = (type) => ({ dispatchMode: { type, targetRunId: w.runs(t)[0].id } }); await w.send(t, "hang on"); await w.running(t);
    await w.send(t, "also this", to("steer_active")); await w.send(t, "and instead", to("restart_active")); await sleep(1500); await w.idle(t);
    // One that reads the steer.
    const u = await w.thread({ modelSelection: { instanceId: "codex", model: "gpt-5.4" } }); await w.send(u, "steer me"); await w.running(u); await w.send(u, "this way", { deliveryIntent: "auto" }); await w.idle(u);
  },
  async force(w) { const t = await w.thread(); await w.send(t, "slow one"); await w.running(t); await w.call("orchestration.forceStopThread", { threadId: t }); await w.idle(t); await w.call("orchestration.stopWorkflow", { threadId: t, subagentId: "node:none" }); },
};

/** Ids, times and paths replaced by names in order of appearance, so two servers' rows compare. */
export function stable(text, w) {
  const seen = new Map(), kinds = {};
  const name = (kind, v) => { if (!seen.has(v)) seen.set(v, `<${kind}${(kinds[kind] = (kinds[kind] ?? 0) + 1)}>`); return seen.get(v); };
  return text.replace(/"capabilities":\{.*?"turns":\{[^}]*\}\}/g, '"capabilities":"<caps>"').replaceAll(`${labs}/${w.lab}/${w.which}`, "<data>")
    // A scope id holds its folder, encoded once or twice.
    .replaceAll(encodeURIComponent(`${labs}/${w.lab}/${w.which}`), "<data>").replaceAll(encodeURIComponent(encodeURIComponent(`${labs}/${w.lab}/${w.which}`)), "<data>").replaceAll(encodeURIComponent(encodeURIComponent(encodeURIComponent(`${labs}/${w.lab}/${w.which}`))), "<data>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (v) => name("id", v))
    .replace(/(run-attempt(?::|%3A)|node:run:|provider-thread(?::|%3A))([\w-]{22})/g, (_, p, v) => p + name("digest", v))
    .replace(/t3([/-])([0-9a-f]{8})(-[0-9a-f]{16})?/g, (_, c, v, h) => "t3" + c + name("branch", v) + (h ? "-<hash>" : ""))
    .replace(/fake-(acp-[0-9a-z]+(?=-)|[0-9a-f]{8})/g, (v) => name("native", v))
    .replace(/feat-[0-9a-f]{8}\b/g, (v) => name("feat", v)).replace(/(?<![0-9a-z-])a[0-9a-f]{16}(?![0-9a-z-])/g, (v) => name("agent", v))
    .replace(/\b(wf_|w)[0-9a-f]{8}\b/g, (v, p) => name(p, v)).replace(/thread:subagent:[0-9a-f]{16}/g, (v) => name("member", v))
    .replace(/(msg|toolu)_[0-9a-f]{8,}/g, (v, p) => name(p, v))
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, (v) => v.startsWith("2027-01-01T00:00:00.000") ? v : "<time>")
    .replace(/"(durationMs|timeToFirstTokenMs|sequence|pid|runningMs|activeMs)":[\d.]+/g, '"$1":0');
}

export async function record(lab, which, name) {
  const w = await world(lab, which); await scenarios[name](w); w.s.close();
  // The threads agents made for their own members count too.
  for (const t of w.threads) for (const r of w.rows("select thread_id id from orchestration_v2_projection_threads where json_extract(payload_json,'$.lineage.parentThreadId') = ? order by thread_id", t)) if (!w.threads.includes(r.id)) w.threads.push(r.id);
  const list = w.threads.map((t) => `'${t}'`).join(",");
  const events = w.rows(`select event_type t, stream_id th, command_id c, causation_event_id ca, correlation_id co, actor_kind a, metadata_json m, payload_json p from orchestration_events where stream_id in (${list}) order by sequence`);
  const effects = w.rows(`select effect_type t, effect_id e, status s, attempt_count a, payload_json p, last_error l from orchestration_v2_effect_outbox where thread_id in (${list}) order by rowid`);
  const receipts = w.rows(`select command_type t, command_id c, status s, error e from orchestration_command_receipts where aggregate_id in (${list}) order by rowid`);
  const sort = (v) => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v;
  const lines = [
    ...w.log.map((l) => "# " + l),
    ...events.map((e) => `E ${e.t} ${w.threads.indexOf(e.th)} ${e.c} ${e.ca} ${e.co} ${e.a} ${e.m} ${JSON.stringify(sort(JSON.parse(e.p)))}`),
    ...effects.map((e) => `F ${e.t} ${e.e} ${e.s} ${e.a} ${e.p} ${e.l}`),
    ...receipts.map((r) => `R ${r.t} ${r.c} ${r.s} ${r.e}`),
  ];
  return stable(lines.join("\n"), w).split("\n");
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [lab, which, ...names] = process.argv.slice(2);
  for (const n of names) {
    for (const w of which === "diff" ? ["orig", "blood"] : [which]) {
      const lines = await record(lab, w, n); const f = `${labs}/${lab}/${n}.${w}.txt`;
      writeFileSync(f, lines.join("\n") + "\n"); console.log(`${n} ${w}: ${lines.length} lines in ${f}`);
    }
    if (which === "diff") try { execFileSync("diff", ["-u", `${labs}/${lab}/${n}.orig.txt`, `${labs}/${lab}/${n}.blood.txt`]); console.log(`${n}: SAME`); } catch (e) { console.log(String(e.stdout).slice(0, 6000)); }
  }
  process.exit(0);
}
