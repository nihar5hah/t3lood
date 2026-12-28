// Runs `t3 __service-launcher` of both programs over the same made-up runtimes and compares what they print, how they end
// and what they leave: node harness/cloud-launcher.mjs LAB [--slow]   (--slow adds the waits of a minute)
import { WORK } from "./where.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
const W = WORK, here = new URL("..", import.meta.url).pathname;
const [lab, slow] = process.argv.slice(2), ROOT = `${W}/run/labs/${lab}/launcher`, V = "1.0.0", UNIT = "com.t3tools.t3code.service.plist";
fs.rmSync(ROOT, { recursive: true, force: true });
const programs = { orig: [process.execPath, `${W}/ref/app/apps/server/dist/bin.mjs`], blood: [`${here}build/t3b`] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return "-"; } };
const state = (o) => JSON.stringify({ protocol: 4, activeVersion: V, ...o });
/** The runtime both start: it notes how it was started, then does what the file `do` says. */
const runtime = (base, v) => {
  const d = `${base}/runtime/versions/${v}`; fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(`${d}/t3`, `#!/bin/sh\necho "$0 $* lan=$T3CODE_LAN x=$X path=$PATH home=$T3CODE_HOME 1a=$(env | grep -c '^1A=') ctx=$T3_SERVICE_LAUNCHER_CONTEXT" >> "$T3CODE_HOME/started"\ntrap 'ls -A "$T3CODE_HOME/runtime" | grep stopping >> "$T3CODE_HOME/started"; echo bye; exit 0' TERM\necho hello\necho oops >&2\n. "$T3CODE_HOME/do"\n`, { mode: 0o755 });
  fs.writeFileSync(`${d}/.install-complete`, `${v}\n`);
};
const forever = "while :; do sleep 0.1; done\n";
const pending = { id: "u1", fromVersion: V, targetVersion: "9.0.0", dbPath: "/x/db", status: "pending" };
// name -> { state, act: what the server does, files, env, term: end it after this many ms }
const cases = {
  "runs until told": { term: 1500, "service.env": 'X="a b" # note\nexport T3CODE_LAN=true\nPATH=/evil\nT3CODE_HOME=/evil\n1A=2\n', files: { ".restart-pending": V, ".service-stopping": "" } },
  "a later version awaited": { term: 1500, files: { ".restart-pending": "2.0.0" } },
  "an earlier version awaited": { term: 1500, files: { ".restart-pending": "0.9.0" } },
  "odd version awaited": { term: 1500, files: { ".restart-pending": "x" } },
  "does not stop": { term: 1500, act: `trap '' TERM\n${forever}` },
  crashes: { act: "exit 3\n" }, "ends well": { act: "exit 0\n" }, "killed": { act: "kill -9 $$\n" },
  "no state": { state: null, term: 1500, more: ["1.2.0", "0.5.0"] }, "no state, no runtime": { state: null, bare: true },
  "bad state": { state: "{" }, "runtime missing": { state: state({ activeVersion: "3.0.0" }) }, "old state": { state: JSON.stringify({ protocol: 2, activeVersion: V }), term: 1500 },
  "old state with more": { state: JSON.stringify({ protocol: 2, activeVersion: V, x: 1 }) },
  "update that never came": { state: state({ update: pending }), term: 2500 },
  "update that failed": { state: state({ update: { ...pending, dbPath: undefined, status: "failed", reason: "why" } }), term: 1500 },
  "no home": { home: "" }, "log file grown": { term: 1500, log: 11 * 1024 * 1024 }, "log file small": { term: 1500, log: 1000 },
  ...(slow ? { "home taken": { act: 'if [ -e "$T3CODE_HOME/go" ]; then ' + forever.trim() + '; fi\nexit 78\n', owned: 5000, term: 100_000 } } : {}),
};
const one = async (side, title, c) => {
  const home = `${ROOT}/${side}-${title.replaceAll(/\W+/g, "-")}`, base = `${home}/t3`, run = `${base}/runtime`;
  fs.mkdirSync(`${run}/versions`, { recursive: true }); fs.mkdirSync(`${base}/userdata`, { recursive: true });
  if (!c.bare) for (const v of [V, ...(c.more ?? [])]) runtime(base, v);
  fs.writeFileSync(`${base}/do`, c.act ?? forever);
  if (c.state !== null) fs.writeFileSync(`${run}/service-state.json`, c.state ?? state());
  if (c["service.env"]) fs.writeFileSync(`${base}/service.env`, c["service.env"]);
  for (const [f, t] of Object.entries(c.files ?? {})) fs.writeFileSync(`${run}/${f}`, t);
  if (c.log) { fs.mkdirSync(`${home}/Library/LaunchAgents`, { recursive: true }); fs.writeFileSync(`${home}/Library/LaunchAgents/${UNIT}`, `<key>StandardOutPath</key>\n  <string>${home}/log</string>\n<key>T3CODE_HOME</key><string>${base}</string>`); fs.writeFileSync(`${home}/log`, "x".repeat(c.log)); }
  let owner; if (c.owned) { owner = new DatabaseSync(`${base}/userdata/server-owner.sqlite`); owner.exec("BEGIN EXCLUSIVE"); }
  const child = spawn(programs[side][0], [...programs[side].slice(1), "__service-launcher"], { env: { HOME: home, PATH: "/usr/bin:/bin", TMPDIR: "/tmp", ...(c.home === "" ? {} : { T3CODE_HOME: base }), T3_BOOT_SERVICE_UNIT: UNIT }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = ""; child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  const from = Date.now(), end = new Promise((r) => child.once("exit", (code, signal) => r({ code, signal })));
  if (c.owned) setTimeout(() => { owner.close(); fs.writeFileSync(`${base}/go`, ""); }, c.owned);
  const busy = () => { try { const d = new DatabaseSync(`${run}/service-serving.lock`); try { d.exec("BEGIN EXCLUSIVE"); return false; } catch { return true; } finally { d.close(); } } catch { return "?"; } };
  let serving = "-"; if (c.term) { setTimeout(() => { serving = busy(); child.kill("SIGTERM"); }, c.term); }
  const stop = setTimeout(() => child.kill("SIGKILL"), 130_000), r = await end; clearTimeout(stop);
  const clean = (t) => t.replaceAll(home, "HOME").split("\n").filter((l) => !/^\s+at |^\s*$|^node:|^Node\.js|^\s*\^|ExperimentalWarning|--trace-warnings/.test(l)).map((l) => l.replace(/^(\[[\d:.]+\] )?(ERROR \(#\d+\): )?(Error: )?/, "").replace(/\x1b\[[\d;]*m/g, "")).join("\n");
  return { ends: JSON.stringify(r), prints: clean(out), "says on stderr": clean(err), serving: String(serving), started: clean(read(`${base}/started`)), state: read(`${run}/service-state.json`), pending: read(`${run}/.restart-pending`), stopping: read(`${run}/.service-stopping`), log: c.log ? [read(`${home}/log`).length, read(`${home}/log.1`).length] + "" : "", slowly: String(Date.now() - from > (c.term ?? 0) + 4000) };
};
let same = 0, different = 0;
await Promise.all(Object.entries(cases).map(async ([title, c]) => {
  const [a, b] = await Promise.all([one("orig", title, c), one("blood", title, c)]);
  for (const k of Object.keys(a)) if (a[k] === b[k]) same++; else { different++; console.log(`DIFFERENT ${title}: ${k}\n   original ${a[k]}\n   blood    ${b[k]}`); }
}));
console.log(`${same} same, ${different} different`);
