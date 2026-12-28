// Terminals in odd places on both lab servers: a worktree that is gone, a viewer that fell behind.  node harness/terminals.mjs LAB
import { connect, labs, session } from "./t3.mjs";
import { randomUUID as id } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const lab = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(w) {
  const s = await connect(lab, w), out = [], base = `${labs}/${lab}/${w}`, dir = `${labs}/${lab}/${w}-term-${id().slice(0, 8)}`, tag = id().slice(0, 6);
  const git = (...a) => execFileSync("git", ["-C", dir, "-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a], { encoding: "utf8" });
  mkdirSync(dir, { recursive: true }); git("init", "-q", "-b", "main"); mkdirSync(`${dir}/sub`); writeFileSync(`${dir}/sub/a`, "1"); git("add", "-A"); git("commit", "-qm", "1"); git("branch", "work");
  const p = id(); await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: p, title: "T", workspaceRoot: dir });
  const tidy = (v) => JSON.stringify(v, (k, x) => (k === "sequence" || k === "pid" || k === "updatedAt" || k === "sessionGeneration" || k === "history" ? typeof x : x)).replaceAll(dir, "DIR").replaceAll(base, "BASE").replaceAll(tag, "TAG").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID");
  const thread = async (branch, name) => { const t = id(), worktreePath = `${base}/worktrees/p-${tag}/${name}`; await s.call("orchestration.dispatchCommand", { type: "thread.create", commandId: id(), threadId: t, projectId: p, title: "T", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch, worktreePath, createdBy: "user", creationSource: "web" }); return { t, path: worktreePath }; };
  const open = async (what, t, cwd, more = {}) => { const e = await Promise.race([s.call("terminal.open", { threadId: t, terminalId: "term-1", cwd, cols: 80, rows: 24, ...more }), wait(15000).then(() => "TIMEOUT")]); out.push(`${what} ${tidy(e)}`); };
  const a = await thread("work", "one");
  await open("gone worktree", a.t, a.path);
  out.push(`there ${existsSync(`${a.path}/sub/a`)} ${existsSync(a.path) && execFileSync("git", ["-C", a.path, "branch", "--show-current"], { encoding: "utf8" }).trim()}`);
  await s.call("terminal.close", { threadId: a.t }); await wait(300); rmSync(a.path, { recursive: true });
  // By attaching, and in a folder below it.
  const seen = []; const at = s.stream("terminal.attach", { threadId: a.t, terminalId: "term-2", cwd: `${a.path}/sub`, cols: 80, rows: 24 }, (v) => seen.push(v));
  for (let i = 0; i < 80 && !seen.length; i++) await wait(100);
  out.push(`attached ${tidy(seen[0] ?? null)}`); at.stop(); await s.call("terminal.close", { threadId: a.t });
  await open("elsewhere", a.t, `${dir}/nope`);
  const b = await thread(null, "two"); await open("no branch", b.t, b.path);
  await open("unknown thread", id(), `${base}/worktrees/p-${tag}/three`);
  const n = await thread("work2", "four"); await open("branch made", n.t, n.path);
  for (const x of [a, b, n]) await s.call("terminal.close", { threadId: x.t, deleteHistory: true });
  // A viewer that stops acknowledging misses a query.
  const { base: url, cookie } = await session(lab, w), ws = new WebSocket(`${url.replace("http", "ws")}/ws?orchestrationProtocol=2&ackWindow=4`, { headers: { cookie } });
  const q = { threadId: `slow-${tag}`, terminalId: "term-1", cwd: dir, cols: 80, rows: 24 }, got = []; let hold = false, owed = 0;
  await new Promise((r) => (ws.onopen = r)); let parts = "";
  const ack = () => ws.send(JSON.stringify({ _tag: "Ack", requestId: 1 }));
  ws.onmessage = (e) => { if (e.data[0] === "\u001e") return void (parts += e.data.slice(1)); const t = parts + e.data; parts = ""; for (const m of [JSON.parse(t)].flat()) if (m._tag === "Chunk") { got.push(...m.values); if (hold) owed++; else ack(); } };
  ws.send(JSON.stringify({ _tag: "Request", id: 1, tag: "terminal.attach", payload: q, headers: [] }));
  await wait(1500); hold = true; const from = got.length;
  let text = ""; s.stream("terminal.attach", q, (v) => (text = (text + (v.data ?? "")).slice(-4000)));
  // Bytes no reader of the shell answers: `cat` keeps the tty from echoing a reply.
  await s.call("terminal.write", { ...q, data: "seq 1 3000000; printf '\\033[6n\\033]4;1;?\\007\\033[>cQ'; echo do''ne; sleep 3\r" });
  for (let i = 0; i < 300 && !text.includes("done\r"); i++) await wait(100);
  await wait(500); hold = false; while (owed-- > 0) ack(); await wait(2500);
  const late = got.slice(from), at2 = late.findLastIndex((v) => v.type === "snapshot");
  out.push(`behind: snapshot ${at2 >= 0}, then ${tidy(late.slice(at2 + 1).filter((v) => v.sequence === undefined))}`);
  await s.call("terminal.close", { threadId: q.threadId, deleteHistory: true }); ws.close();
  for (const f of [dir, `${base}/worktrees/p-${tag}`]) rmSync(f, { recursive: true, force: true });
  s.close(); return out;
}
const [o, b] = [await run("orig"), await run("blood")]; let same = 0;
o.forEach((l, i) => { if (l === b[i]) { same++; if (process.env.SHOW) console.log("same", l.slice(0, 400)); } else console.log(`DIFFERENT\n  orig  ${l.slice(0, 900)}\n  blood ${b[i]?.slice(0, 900)}`); });
console.log(`${same} same, ${o.length - same} different`); process.exit(0);
