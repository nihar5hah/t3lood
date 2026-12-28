// The systemd scopes agents, terminals and browsers run in on Linux: what each server makes, and what it does with them.
//   echo "XDG_RUNTIME_DIR=/run/user/$(id -u)" > run/labs/LAB/env, `agents.mjs LAB setup`, both servers up, then
//   node harness/agent-scopes.mjs LAB orig|blood [CHECK...]      (checks below; compare the two outputs)
import { execFileSync } from "node:child_process";
import { createHash, randomUUID as id } from "node:crypto";
import { readFileSync } from "node:fs";
import { use, world } from "./runs.mjs";
import { labs } from "./t3.mjs";
const [lab, which, ...only] = process.argv.slice(2), L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), w = await world(lab, which);
const ctl = (...a) => execFileSync("systemctl", ["--user", ...a], { encoding: "utf8" });
const pid = () => Number(readFileSync(`${L}/${which}.pid`, "utf8"));
const procs = (unit) => { try { return readFileSync(`/sys/fs/cgroup${ctl("show", unit, "-p", "ControlGroup", "--value").trim()}/cgroup.procs`, "utf8").trim().split("\n").filter(Boolean).map(Number); } catch { return []; } };
const slice = `app-t3code-agents-${createHash("sha256").update(`${L}/${which}/userdata`).digest("hex").slice(0, 12)}.slice`;
const units = () => ctl("list-units", "--all", "t3code-*.scope", "--no-legend", "--plain").split("\n").map((l) => l.trim().split(/\s+/)[0]).filter(Boolean);
const mine = () => units().filter((u) => ctl("show", u, "-p", "Slice", "--value").trim() === slice);
const others = (was) => units().filter((u) => !was.includes(u) && ctl("show", u, "-p", "Slice", "--value").trim() === "app-t3code-agents.slice");
const tidy = (s) => s.replaceAll(slice, "<own slice>").replaceAll(L, "LAB").replace(/-[0-9a-f]{8}\.scope/g, "-<id>.scope").replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, "<uuid>").replace(/port=\d+/g, "port=<n>");
const models = { claude: "claude-sonnet-4-6", codex: "gpt-5.4", opencode: "openai/gpt-5", opencode2: "openai/gpt-5", cursor: "composer-2.5", pi: "openai/gpt-5", muse: "muse-spark-1.3" };
const as = (name) => { const model = models[name] ?? "fake-large"; use({ instanceId: name === "claude" ? "claudeAgent" : name, model }); };
const begin = async (name, text, o) => { as(name); const t = await w.thread(o); await w.send(t, text); return t; };
const until = async (f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = f(); if (v) return v; } };
const left = () => execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }).split("\n").filter((l) => l.trim().endsWith("sleep 3333")).map((l) => Number(l.trim().split(" ")[0]));
const said = (t) => { const r = w.runs(t).at(-1), items = w.rows("select payload_json p from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal", t).map((x) => JSON.parse(x.p)); return `${r?.status} ${items.filter((i) => i.failure || i.type === "assistant_message").map((i) => JSON.stringify(i.failure ?? i.text)).join(" | ")}`; };
const checks = {
  // Every kind of agent at work, and a terminal: its unit and what systemd knows of it.
  async units() {
    const shows = (u) => console.log(tidy(`${u}: ${ctl("show", u, "-p", "Slice,OOMPolicy,TimeoutStopUSec,Delegate,CollectMode,MemoryMax").trim().split("\n").sort().join(" ")}`), "scores", [...new Set(procs(u).map((p) => readFileSync(`/proc/${p}/oom_score_adj`, "utf8").trim()))].join());
    for (const a of ["claude", "codex", "acp", "opencode", "opencode2", "cursor", "pi", "muse", "kiro", "fx"]) {
      const was = mine(), t = await begin(a, a === "claude" ? "slow" : "hang");
      await w.running(t); await sleep(2500);
      const now = mine().filter((u) => !was.includes(u));
      console.log(`${a}: ${now.length ? "" : "no unit of its own"}`); now.forEach(shows);
      await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id }); await sleep(300);
    }
    const was = units(), t = id(); await w.call("terminal.open", { threadId: t, terminalId: "term-1", cwd: `${L}/proj`, cols: 80, rows: 24 });
    await sleep(1500); console.log("terminal"); others(was).forEach(shows); await w.call("terminal.close", { threadId: t }); await sleep(1500); console.log("closed:", others(was).length, "left");
  },
  // A stop leaves nothing of the agent behind, whatever left its group.
  async stop() {
    for (const [a, how] of [["claude", "force"], ["acp", "force"], ["codex", "force"], ["claude", "archive"], ["acp", "interrupt"]]) {
      const was = left(), t = await begin(a, "leave"); const p = await until(() => left().find((x) => !was.includes(x))); await w.running(t); await sleep(300);
      const e = how === "force" ? await w.call("orchestration.forceStopThread", { threadId: t }) : how === "archive" ? await w.cmd("thread.archive", { threadId: t }) : await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id });
      const from = Date.now(); await until(() => !left().includes(p), 9000);
      console.log(`${a} ${how}: ${e._tag} ${JSON.stringify(e.value ?? "").replace(/"sequence":\d+/, "")} leftover ${left().includes(p) ? "STILL THERE" : `gone in ${Date.now() - from < 3000 ? "time" : Date.now() - from + " ms"}`}; ${said(t)}`);
      if (left().includes(p)) process.kill(p);
    }
  },
  // Without memory left the agent ends, and the thread says so; a command of the agent ends without it.
  async memory() {
    for (const [a, word] of [["claude", "eat"], ["acp", "eat"], ["codex", "eat"], ["claude", "feed"]]) {
      const was = mine(), t = await begin(a, "hello"); await w.idle(t); await sleep(300);
      const u = mine().find((x) => !was.includes(x)) ?? mine().find((x) => x.startsWith(`t3code-${a}-`));
      ctl("set-property", "--runtime", u, "MemoryMax=220M", "MemorySwapMax=0");
      await w.send(t, word); await w.idle(t, 2);
      console.log(tidy(`${a} ${word}: ${said(t)}`)); if (a === "codex") { await w.send(t, "hello"); await w.idle(t, 3); console.log(`  after: ${said(t).split("|").at(-1)}`); }
      await sleep(1500); console.log(`  unit ${units().includes(u) ? ctl("show", u, "-p", "ActiveState,Result").trim().replace("\n", " ") : "unloaded"}`);
    }
  },
  // Killed with agents and a terminal at work: the next one stops what is left, before it goes on.
  async killed() {
    const was = left(), all = units(); await begin("claude", "leave"); await begin("acp", "leave"); await begin("codex", "leave");
    const term = id(); await w.call("terminal.open", { threadId: term, terminalId: "term-1", cwd: `${L}/proj`, cols: 80, rows: 24 });
    await w.call("terminal.write", { threadId: term, terminalId: "term-1", data: "setsid -f sleep 3333\r" });
    await until(() => left().length >= was.length + 4); await sleep(1500);
    const shell = others(all).flatMap(procs), pids = mine().flatMap(procs), alive = (l) => l.filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } }).length;
    process.kill(pid(), "SIGKILL"); await sleep(1500); console.log(`after the kill: ${alive(pids) > 0} agents' processes there, terminal ${alive(shell)} of ${shell.length}`);
    await w.restart("KILL"); console.log(`after the restart: ${alive(pids)} of the old there, terminal ${alive(shell)} of ${shell.length}`);
    console.log(tidy(readFileSync(`${L}/${which}.log`, "utf8").split("\n").filter((l) => /gents left|limits/.test(l) || l.includes("slice:")).map((l) => l.replace(/^\[[^\]]*\] /, "").replace(/#\d+/, "#")).join("\n")));
    const t = await begin("claude", "hello"); await w.idle(t); console.log("then:", said(t));
    others(all).forEach((u) => ctl("stop", u));
  },
  // Agents that keep the processors busy, and one held back at a memory limit: what the sidebar warns of, and whom it names.
  async pressure() {
    const seen = [], s = w.s.stream("subscribeServerConfig", { hostPressure: true }, (v) => { const x = JSON.stringify(v); if (x.includes("heaviestAgents")) seen.push(x.slice(x.indexOf('{"memory"')).slice(0, 900)); });
    const calm = await begin("acp", "hello"); await w.idle(calm); const t = await begin("claude", "spin"); await w.idle(t); await sleep(20000);
    const was = mine(), slow = await begin("claude", "hello"); await w.idle(slow); ctl("set-property", "--runtime", mine().find((u) => !was.includes(u)), "MemoryHigh=80M");
    await w.send(slow, "eat"); await sleep(40000); await w.call("orchestration.forceStopThread", { threadId: slow }); s.stop();
    const name = (x) => x.replaceAll(calm, "<calm>").replaceAll(t, "<busy>").replaceAll(slow, "<slow>"); console.log(tidy(name(seen.join("\n"))));
  },
  // The resource page's figures.
  async figures() {
    const t = await begin("claude", "slow"); await w.running(t); await sleep(1000);
    const e = await w.call("server.getHostResources", {}); console.log(JSON.stringify(e.value));
    await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t)[0].id });
  },
};
for (const n of only.length ? only : Object.keys(checks)) { console.log(`-- ${n}`); try { await checks[n](); } catch (e) { console.log("FAILED", e); } }
process.exit(0);
