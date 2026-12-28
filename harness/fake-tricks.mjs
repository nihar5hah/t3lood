// What the stand-ins do for agent-scopes.mjs: a process that leaves the agent's group, and memory without end.
import { spawn } from "node:child_process";
export const leave = () => spawn("sleep", ["3333"], { detached: true, stdio: "ignore" }).unref();
export const eat = async () => { const all = []; for (;;) { all.push(Buffer.alloc(8 << 20, 1)); await new Promise((r) => setTimeout(r, 30)); } };
/** Twenty-four commands that keep the processors busy for `s` seconds. */
export const spin = (s) => Promise.all(Array.from({ length: 24 }, () => new Promise((r) => spawn("timeout", [String(s), "sh", "-c", "while :; do :; done"]).on("exit", r))));
/** The same in a command of the agent; ends with what ended it. */
export const child = () => new Promise((r) => spawn(process.execPath, ["-e", "const a=[];setInterval(()=>a.push(Buffer.alloc(8<<20,1)),30)"], { stdio: "ignore" }).on("exit", (code, signal) => r(signal ?? code)));
