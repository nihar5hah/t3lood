// Very many terminals at once, a large paste, output without end and typing order.   node harness/terminals-many.mjs LAB orig|blood [COUNT]
import { connect } from "./t3.mjs"; import { randomUUID as id } from "node:crypto";
const [lab, w, count = "120"] = process.argv.slice(2), s = await connect(lab, w), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = true; const check = (what, good, more = "") => { ok &&= good; console.log(good ? "ok" : "FAILED", what, more); };
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return Date.now() - t; await wait(5); } return -1; };
const cwd = process.env.TMPDIR ?? "/tmp", terms = [];
let from = Date.now();
for (let i = 0; i < Number(count); i++) { const t = { threadId: id(), terminalId: "term-1", text: "" }; terms.push(t); s.stream("terminal.attach", { threadId: t.threadId, terminalId: t.terminalId, cwd, cols: 80, rows: 24 }, (v) => { t.text += v.data ?? v.snapshot?.history ?? ""; t.last = v; }); }
check(`${count} opened`, await until(() => terms.every((t) => t.text.length > 0), 60000) >= 0, `${Date.now() - from} ms, ${terms.filter((t) => t.text).length} with a prompt`);
await wait(1500); from = Date.now();
const write = (t, data) => s.call("terminal.write", { threadId: t.threadId, terminalId: t.terminalId, data });
await Promise.all(terms.map((t, i) => write(t, `echo $((${i} + 1000))x\n`)));
check("each answers for itself", await until(() => terms.every((t, i) => t.text.includes(`${i + 1000}x`)), 30000) >= 0, `${Date.now() - from} ms`);
const [a, b] = terms; a.text = "";
for (const c of "echo abcdefghijklmnopqrstuvwxyz0123456789\n") void write(a, c);
check("typing keeps its order", await until(() => (a.text.match(/abcdefghijklmnopqrstuvwxyz0123456789/g) ?? []).length > 1) >= 0);
a.text = ""; await write(a, "stty raw -echo; head -c 1000000 | wc -c; stty sane\n"); await wait(500); from = Date.now(); void write(a, "y".repeat(500000)); void write(a, "z".repeat(500000));
check("a paste of 1 MB", await until(() => a.text.includes("1000000"), 30000) >= 0, `${Date.now() - from} ms`);
b.text = ""; void write(b, "yes hello\n"); await wait(2000); const ms = []; for (let i = 0; i < 20; i++) { const c = terms[2 + i % 50], tag = `q${i}q`; from = performance.now(); await write(c, `echo ${tag}\n`); await until(() => c.text.includes(`\n${tag}`) || c.text.split(tag).length > 2, 5000); ms.push(performance.now() - from); }
ms.sort((x, y) => x - y); check("others while one prints without end", ms[10] < 500, `echo median ${ms[10].toFixed(1)} ms, worst ${ms.at(-1).toFixed(1)} ms, printed ${(b.text.length / 1e6).toFixed(1)} MB`);
from = Date.now(); void write(b, "\x03"); await wait(300); void write(b, "echo done$((1+1))\n"); check("Ctrl+C ends it", await until(() => b.text.includes("done2"), 20000) >= 0, `${Date.now() - from} ms`);
from = Date.now(); await write(terms[3], "exit 7\n"); check("exit code", await until(() => terms[3].last?.type === "exited" && terms[3].last.exitCode === 7) >= 0, `${Date.now() - from} ms`);
from = Date.now(); await Promise.all(terms.map((t) => s.call("terminal.close", { threadId: t.threadId }))); console.log("closed", Date.now() - from, "ms");
process.exit(ok ? 0 : 1);
