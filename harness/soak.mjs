// Work without a pause, and whether the server grows: turns, terminals, clients that come and go, pages, file searches.
//   node harness/soak.mjs LAB [MINUTES] [orig|blood]      every 20 s: memory, open files, threads, children, what was done
import { connect, labs } from "./t3.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID as id } from "node:crypto";
const [lab, minutes = "10", which = "blood"] = process.argv.slice(2), L = `${labs}/${lab}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), pid = readFileSync(`${L}/${which}.pid`, "utf8").trim(), ends = Date.now() + Number(minutes) * 60000;
const run = (c, ...a) => spawnSync(c, a, { encoding: "utf8" }).stdout;
const look = () => {
  const m = run("footprint", "-p", pid).match(/Footprint: ([\d.]+) (KB|MB|GB)/);
  return { memory: m ? Math.round(Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]]) : 0, files: run("lsof", "-nP", "-p", pid).split("\n").length - 2, threads: run("ps", "-M", pid).trim().split("\n").length - 1, children: run("pgrep", "-P", pid).trim().split("\n").filter(Boolean).length };
};
const done = { turns: 0, failed: 0, terminals: 0, clients: 0, pages: 0, searches: 0 };
const main = await connect(lab, which), by = { createdBy: "user", creationSource: "web" }, sel = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" };
let project; main.stream("orchestration.subscribeShell", {}, (v) => { if (v.snapshot) project ??= v.snapshot.projects.find((p) => p.workspaceRoot === `${L}/proj`)?.id; });
await wait(1500);
if (!project) { project = id(); await main.call("projects.mutate", { type: "project.create", commandId: id(), projectId: project, title: "proj", workspaceRoot: `${L}/proj` }); }
const say = async (s, c) => { const e = await s.call("orchestration.dispatchCommand", { commandId: id(), ...by, ...c }); if (e._tag !== "Success") throw new Error(JSON.stringify(e).slice(0, 300)); };
async function turns(text) {
  while (Date.now() < ends) {
    const threadId = id(); let over; const finished = new Promise((r) => (over = r));
    await say(main, { type: "thread.create", threadId, projectId: project, title: "Soak", modelSelection: sel, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null });
    const h = main.stream("orchestration.subscribeThread", { threadId }, (v) => { if (v.event?.type?.startsWith("run.") && ["completed", "failed", "cancelled"].includes(v.event.payload?.status)) over(v.event.payload.status); });
    await say(main, { type: "message.dispatch", threadId, messageId: id(), text, attachments: [], dispatchMode: { type: "start_immediately" } });
    const how = await Promise.race([finished, wait(60000).then(() => "TIMEOUT")]);
    how === "completed" ? done.turns++ : (done.failed++, console.log("turn", how), await wait(1000));
    h.stop(); await say(main, { type: "thread.delete", threadId });
  }
}
async function terminals() {
  while (Date.now() < ends) {
    const all = Array.from({ length: 4 }, () => ({ threadId: id(), terminalId: "term-1", text: "" }));
    const hs = all.map((t) => main.stream("terminal.attach", { ...t, cwd: `${L}/proj`, cols: 80, rows: 24 }, (v) => { t.text += v.data ?? v.snapshot?.history ?? ""; }));
    await wait(700);
    for (const t of all) await main.call("terminal.write", { threadId: t.threadId, terminalId: t.terminalId, data: "seq 1 5000; echo end$((40+2))\n" });
    for (let i = 0; i < 100 && !all.every((t) => t.text.includes("end42")); i++) await wait(50);
    if (all.every((t) => t.text.includes("end42"))) done.terminals += all.length; else { done.failed++; console.log("a terminal did not answer"); }
    for (const t of all) await main.call("terminal.close", { threadId: t.threadId });
    hs.forEach((h) => h.stop());
  }
}
async function clients() {
  while (Date.now() < ends) {
    const s = await connect(lab, which);
    s.stream("orchestration.subscribeShell", {}, () => {}); s.stream("subscribeServerConfig", {}, () => {});
    await Promise.all([s.call("server.getConfig"), s.call("server.getSettings"), s.call("projects.searchEntries", { cwd: `${L}/proj`, query: "a", limit: 50 })]);
    done.searches++;
    // Half of them leave in the middle of something.
    if (done.clients % 2) void s.call("server.getConfig");
    s.close(); done.clients++;
    await wait(20);
  }
}
async function pages() {
  while (Date.now() < ends) { for (const p of ["/", "/api/auth/session", "/favicon.ico", "/.well-known/t3/environment"]) { await (await fetch(main.base + p, { headers: { cookie: main.cookie } })).arrayBuffer(); done.pages++; } await wait(20); }
}
const seen = [];
const watch = (async () => { while (Date.now() < ends) { const v = look(); seen.push(v.memory); console.log(new Date().toISOString().slice(11, 19), JSON.stringify(v), JSON.stringify(done)); await wait(20000); } })();
await Promise.all([turns("hello"), turns("flood 300"), terminals(), clients(), clients(), pages(), watch]);
main.close(); await wait(25000);
const last = look(), third = Math.floor(seen.length / 3), mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const early = mean(seen.slice(third, 2 * third)), late = mean(seen.slice(2 * third));
console.log(`memory: middle third ${early.toFixed(0)} MB, last third ${late.toFixed(0)} MB, at rest ${last.memory} MB; at rest ${last.files} files, ${last.threads} threads, ${last.children} children`);
process.exit(late > early * 1.1 + 5 || done.failed ? 1 : 0);
