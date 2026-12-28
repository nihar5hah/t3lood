// Which OpenCode servers outlive a T3 server that ends:  node harness/left.mjs LAB PORT orig|blood [ROUNDS=4] [mute]
// Both generations take a turn, start another that goes on, and the shared server of the check is up. Then, ROUNDS times each: SIGTERM;
// SIGKILL; SIGKILL and a new start. Every other round ends the server at a random moment of its first seconds instead. What SIGKILL leaves
// is for the next start; one killed between the start of an OpenCode server and its entry on file loses it for good, the original too.
// `mute` only does SIGTERM, a moment after six messages, with OpenCode servers that stop answering. The lab is made here (agents.mjs setup).
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
import { world } from "./runs.mjs"; import { labs } from "./t3.mjs";
const [lab, port, which, rounds = "4", mute] = process.argv.slice(2), here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sh = (...a) => execFileSync(join(here, "lab.sh"), [lab, ...a]);
const there = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } }, pid = () => Number(readFileSync(`${labs}/${lab}/${which}.pid`, "utf8"));
/** The stand-ins of this lab, known by the folder in their environment. */
const servers = () => execFileSync("/bin/ps", ["eww", "-Ao", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter((l) => /fake-opencode\.mjs serve/.test(l) && l.includes(`FAKE_STATE=/tmp/t3b-${lab}/`)).map((l) => { const m = l.match(/^\s*(\d+)\s+(\d+)/); return { pid: +m[1], parent: +m[2], what: l.match(/FAKE_STATE=\S*\/(\w+)/)[1] }; });
const tell = (l) => l.length ? l.map((x) => `${x.what} ${x.pid} (parent ${x.parent})`).join(", ") : "none";
execFileSync(process.execPath, [join(here, "agents.mjs"), lab, "setup"]);
{ const f = `${labs}/${lab}/${which}/userdata/settings.json`, o = JSON.parse(readFileSync(f, "utf8")); if (mute) for (const k of ["opencode", "opencode2"]) o.providerInstances[k].environment.push({ name: "FAKE_OPENCODE_MUTE", value: "1", sensitive: false }); writeFileSync(f, JSON.stringify(o)); }
const work = async (early) => {
  sh(which, port); if (early && !mute) return sleep(Math.random() * 7000); // the checks of the start begin a server too
  let w; for (let i = 0; i < 150 && !w; i++) { await sleep(200); w = await world(lab, which).catch(() => undefined); } w.s.ws.onclose = w.s.ws.onerror = () => {};
  if (mute) { const ts = []; for (let i = 0; i < 6; i++) ts.push(await w.thread({ modelSelection: { instanceId: i % 2 ? "opencode2" : "opencode", model: "openai/gpt-5" } })); for (const t of ts) w.send(t, "hello").catch(() => {}); return sleep(Math.random() * 1200); }
  const turns = []; for (const instanceId of ["opencode", "opencode2"]) for (const text of ["hello", "slow"]) { const t = await w.thread({ modelSelection: { instanceId, model: "openai/gpt-5" } }); await w.send(t, text); turns.push([t, text]); }
  for (const [t, text] of turns) await (text === "slow" ? w.running(t) : w.idle(t)); const how = turns.map(([t]) => w.runs(t).at(-1)?.status).join(); if (how !== "completed,running,completed,running") console.log("     turns:", how); return w;
};
let bad = 0;
for (const mode of mute ? ["TERM"] : ["TERM", "KILL", "KILL, start"]) for (let i = 0; i < Number(rounds); i++) {
  await work(i % 2 === 1); const up = servers(), p = pid(), t = Date.now(); process.kill(p, `SIG${mode.slice(0, 4)}`); while (there(p) && Date.now() - t < 40000) await sleep(10); const took = Date.now() - t;
  let left; if (mode !== "KILL, start") { await sleep(3000); left = servers(); } else { const old = servers(); await sleep(200); sh(which, port); await sleep(9000); const now = servers(); left = old.filter((x) => now.some((y) => y.pid === x.pid)); console.log(`     left by the kill: ${tell(old)}`); }
  if (left.length && mode !== "KILL") bad++; console.log(`${which} ${mode}${i % 2 ? " early" : ""}: ${up.length} up, ended after ${took} ms, left: ${tell(left)}`);
  // What is left goes before the next round: by the next start, or by number.
  if (mode === "KILL, start") { process.kill(pid(), "SIGTERM"); const q = pid(); while (there(q)) await sleep(50); await sleep(1500); } for (const x of servers()) { if (mode === "KILL, start") { bad++; console.log(`     still there after a new start and its end: ${tell([x])}`); } process.kill(x.pid, "SIGKILL"); }
}
sh("down"); console.log(bad ? `${bad} wrong` : "all right"); process.exit(bad ? 1 : 0);
