// What a killed server left running, on Linux without systemd: the next server ends what a record names, and nothing else.
//   node harness/left-agents.mjs LAB orig|blood PORT      the server must be down; it is up afterwards
import { execFileSync, spawn } from "node:child_process"; import { randomUUID as id } from "node:crypto"; import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { hostname } from "node:os"; import { labs } from "./t3.mjs";
const [lab, which, port] = process.argv.slice(2), state = `${labs}/${lab}/${which}/userdata`, dir = `${state}/provider-processes`, boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
const since = (pid) => { const w = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" "); return `${boot}:${w[19]}`; };
const there = (pid) => { try { return !readFileSync(`/proc/${pid}/stat`, "utf8").includes(") Z "); } catch { return false; } };
const gone = { pid: 999999, startTime: `${boot}:1` }; mkdirSync(dir, { recursive: true });
const make = (name, over = {}, start) => { const p = spawn("sleep", ["3333"], { detached: true, stdio: "ignore" }); p.unref(); const file = `${dir}/${id()}.json`;
  writeFileSync(file, over.text ?? JSON.stringify({ version: 1, instanceId: id(), hostname: hostname(), stateDir: state, owner: gone, processes: [{ pid: p.pid, startTime: start ?? since(p.pid), pgid: p.pid }], ...over })); return { name, pid: p.pid, file }; };
const all = [make("left behind"), make("a number used again", {}, `${boot}:5`), make("another machine's", { hostname: "elsewhere" }), make("another folder's", { stateDir: "/x" }), make("its server lives", { owner: { pid: process.pid, startTime: since(process.pid) } }), make("unreadable", { text: "{" })];
execFileSync("sh", [new URL("lab.sh", import.meta.url).pathname, lab, which, port]); await new Promise((r) => setTimeout(r, 8000));
for (const x of all) { console.log(`${x.name}: ${there(x.pid) ? "runs" : "ended"}, record ${existsSync(x.file) ? "kept" : "removed"}`); if (there(x.pid)) process.kill(x.pid); }
process.exit(0);
