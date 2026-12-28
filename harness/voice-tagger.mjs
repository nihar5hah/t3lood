// The cleanup tagger's worker against the original's runtime.ts, both on made-up models (harness/voice/tagger.mjs) through the real ONNX Runtime.
//   blood build …; node harness/voice-tagger.mjs [TEXTS] [SEED]     TAGGER=DIR takes the real model from there (a server's userdata/speech/cleanup/tagger-3)
import { spawn } from "node:child_process";
import { cpSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { write, plain, classes } from "./voice/tagger.mjs";
const W = readFileSync(new URL("./lab.env", import.meta.url), "utf8").match(/^W=(.*)$/m)[1], S = W + "/ref/t3code/apps/server/src/speech/cleanup/", APP = W + "/ref/app/";
// config.ts checks with a package that is not here; it is compared through the running original instead (voice-tidy.mjs).
const config = `export const OUTPUTS = ["action_logits","left_punct_proj","right_punct_proj","case_logits","span_logits"], WIDTHS = [15,64,64,4,11];
const own = (f = {}) => ({ keepBias: f.keep_bias ?? 0.2, minSpanProb: f.min_span_prob ?? 0.5, minPunctEditProb: f.min_punct_edit_prob ?? 0.95, minNonseamPunctEditProb: Math.fround(f.min_nonseam_punct_edit_prob ?? 0.85), minCaseEditProb: f.min_case_edit_prob ?? 0.95, deleteOpeners: f.delete_openers ?? false, useItn: f.use_itn ?? true });
export const parseConfig = (json) => { const f = JSON.parse(json); return { maxSeqLen: f.max_seq_len, actionCrf: f.action_crf, punctPair: { weight: f.punct_pair.weight.map((r) => r.map(Math.fround)), bias: f.punct_pair.bias.map(Math.fround) }, prefixTokens: f.prefix_tokens ?? false, decode: (a) => own((f.decode_by_asr ?? {})[a] ?? f.decode) }; };`;
registerHooks({ load: (url, c, next) => (url.endsWith("/cleanup/config.ts") ? { format: "module", shortCircuit: true, source: config } : next(url, c)) });
const { loadCleanupTagger } = await import(S + "runtime.ts");
const count = Number(process.argv[2] ?? 500), dir = "/tmp/t3b-voice/tagger"; let seed = Number(process.argv[3] ?? 1);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)], many = (n, f) => Array.from({ length: n }, f);
const mark = (w) => (int(5) ? w : w + pick([",", ".", "?", "!", ":", ";", " —", "…", ".”", ")"])), run = (k) => many(1 + int(6), () => pick(classes[k].split(" ")).replace(/^./, (c) => (int(8) ? c : c.toUpperCase())));
const text = () => many(int(pick([8, 30, 30, 200])), () => pick([() => [mark(pick(plain))], () => [mark(pick(plain))], () => { const r = run(pick(Object.keys(classes))); r.push(mark(r.pop())); return r; }, () => { const w = pick(plain); return [w, w]; }])().join(" ")).join(" ").replace(/ /g, () => (int(60) ? " " : pick(["\n", "  ", "\u00a0", "\t", "\n\n", "\u0085", ""])));
class Worker {
  constructor() { this.p = spawn("build/t3b", ["__speech-worker", "tidy"], { stdio: ["pipe", "pipe", "ignore"] }); this.b = Buffer.alloc(0); this.w = []; this.p.stdout.on("data", (d) => { this.b = Buffer.concat([this.b, d]); while (this.b.length >= 4 && this.b.length >= 4 + this.b.readUInt32LE(0)) { const n = 4 + this.b.readUInt32LE(0), f = this.b.subarray(4, n); this.b = this.b.subarray(n); this.w.shift()?.(JSON.parse(f.subarray(0, f.indexOf(10)).toString())); } }); this.p.on("exit", () => this.w.forEach((f) => f({ error: "exited" }))); }
  ask(v) { const h = Buffer.from(JSON.stringify(v) + "\n"), n = Buffer.alloc(4); n.writeUInt32LE(h.length); return new Promise((ok) => { this.w.push(ok); this.p.stdin.write(Buffer.concat([n, h])); }); }
}
let good = 0, bad = 0;
const library = APP + (process.platform === "darwin" ? "node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/libonnxruntime.1.dylib" : "node_modules/onnxruntime-node/bin/napi-v6/linux/arm64/libonnxruntime.so.1");
const real = process.env.TAGGER;
for (const [name, o] of real ? [["real", {}]] : [["plain", {}], ["no prefix", { prefix: false, scale: 2 }], ["small windows", { max: 24, scale: 1.4 }], ["loose", { decode: { keep_bias: 0, min_span_prob: 0.1, min_punct_edit_prob: 0.3, min_nonseam_punct_edit_prob: 0.3, min_case_edit_prob: 0.3, delete_openers: true }, scale: 1.6 }], ["no numbers", { decode: { use_itn: false }, scale: 0.8 }], ["names", { odd: "names" }], ["width", { odd: "width" }], ["nan", { odd: "nan" }], ["broken", { odd: "broken" }]]) for (const s of o.odd ? [1] : [1, 2, 3]) {
  rmSync(dir, { recursive: true, force: true }); real ? cpSync(real, dir, { recursive: true }) : write(dir, s * 7 + int(1000), o);
  const w = new Worker(), [a, b] = await Promise.all([loadCleanupTagger(dir, "file://" + APP + "dist/bin.mjs").catch((e) => e), w.ask({ op: "load", library, folder: dir })]);
  if (a instanceof Error || b.error) { const same = a instanceof Error && !!b.error; same ? good++ : bad++; console.log(`${same ? "same" : "DIFF"} ${name}: ${a.message ?? "loaded"} | ${b.error ?? "loaded"}`); a.dispose?.(); w.p.kill(); continue; }
  let n = 0, changed = 0;
  for (let i = 0; i < count; i++) {
    const t = text(), asr = pick(["qwen3", "parakeet"]), terms = many(int(4), () => pick([pick(plain), "Claude Code", "foo bar", ""]));
    const [x, y] = await Promise.all([a.clean(t, { asr, terms, deadline: Date.now() + 20000 }), w.ask({ op: "clean", text: t, asr, terms, ms: 20000 })]);
    if ((x ?? null) === (y.text ?? null)) { n++; if (x !== t) changed++; } else if (bad++ < 5) console.log("DIFF", JSON.stringify(t).slice(0, 300), "\n ", JSON.stringify(x)?.slice(0, 300), "\n ", JSON.stringify(y).slice(0, 300));
  }
  good += n; console.log(`${name} ${s}: ${n} of ${count} the same, ${changed} of them changed`); await a.dispose(); w.p.stdin.end();
}
rmSync(dir, { recursive: true, force: true });
console.log(`${good} same, ${bad} different`); process.exitCode = bad ? 1 : 0;
