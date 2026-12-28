// Runs the original's pure voice functions and ours (harness/voice_compare.blood) on made-up input and compares.
//   harness/voice-compare.sh && node harness/voice-text.mjs [COUNT] [SEED] [FUNCTION]
import { WORK } from "./where.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
const W = WORK, S = W + "/ref/t3code/apps/server/src/speech/";
// Packages these files import but whose values the compared functions never use are stood in for by a value that takes anything.
globalThis.__any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "any" : k === Symbol.iterator ? function* () {} : k === "prototype" ? {} : globalThis.__any), apply: () => globalThis.__any, construct: () => globalThis.__any });
registerHooks({
  resolve(s, c, next) {
    if (/^(effect|@t3tools|@effect|node-)/.test(s) && !/shared\/read-aloud|math$/.test(s)) return { url: "any:" + s + "?" + encodeURIComponent(c.parentURL ?? ""), shortCircuit: true };
    if (s === "@t3tools/shared/read-aloud") return next(W + "/ref/t3code/packages/shared/src/readAloud.ts", c);
    try { return next(s, c); } catch (e) { return { url: "any:" + s + "?" + encodeURIComponent(c.parentURL ?? ""), shortCircuit: true }; }
  },
  load(url, c, next) {
    if (!url.startsWith("any:")) return next(url, c);
    const [spec, parent] = [url.slice(4, url.lastIndexOf("?")), decodeURIComponent(url.slice(url.lastIndexOf("?") + 1))];
    const names = new Set();
    for (const m of readFileSync(new URL(parent), "utf8").matchAll(/(?:import|export)\s+(?:type\s+)?(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) if (m[2] === spec) for (const n of m[1].split(",")) { const x = n.trim().replace(/^type\s+.*/, "").split(/\s+as\s+/)[0]; if (x) names.add(x); }
    const text = readFileSync(new URL(parent), "utf8");
    for (const m of text.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*["']([^"']+)["']/g)) if (m[2] === spec) for (const n of text.matchAll(new RegExp(`\\b${m[1]}\\.(\\w+)`, "g"))) names.add(n[1]);
    return { format: "module", shortCircuit: true, source: `export default globalThis.__any;` + [...names].filter((n) => { try { return n !== "await" && !!new Function("\"use strict\"; let " + n); } catch { return false; } }).map((n) => `export const ${n} = globalThis.__any;`).join("") };
  },
});
const count = Number(process.argv[2] ?? 2000), only = process.argv[4];
let seed = Number(process.argv[3] ?? 1);
export const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
export const int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)], many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const words = await import(S + "customWords.ts"), fillers = await import(S + "fillerWords.ts"), native = await import(S + "nativeLanguage.ts"), align = await import(S + "wordAlignment.ts");
const audio = await import(S + "synthesisAudio.ts"), times = await import(S + "synthesisTimings.ts"), shared = await import(W + "/ref/t3code/packages/shared/src/speech.ts"), aloud = await import(W + "/ref/t3code/packages/shared/src/readAloud.ts");
const bits = ["um", "Uh,", "uhm.", "hmm", "äh", "euh", "ммм", "I", "the", "code", "Codex", "kodex", "t3", "T3", "three", "tea", "iOS", "ios", "Claude's", "cloud’s", "Claude", "clawed", "C#", "C", "日本語", "テスト", "東京um", "Straße", "STRASSE", "Ünïcode", "unicode", "e\u0301clair", "éclair", "R&D", "R and D", "sorry", "no wait", "Post-gres", "postgres", "post gres", "'quoted'", "it's", "ſ", "K", "x_y", "a.b", "foo,", "bar!", "(baz)", "👍", "\n", "\r\n", "\t", "\u00a0", "  ", "Ǆ", "ŉ", "ΑΣ", "İ", "42", "½"];
const text = () => many(int(14), () => pick(bits)).join(pick([" ", " ", "", "  "]));
const term = () => pick([() => pick(bits).trim() || "x", () => pick(bits) + " " + pick(bits), () => text().slice(0, 50) || "z", () => pick(["Kodex", "Postgres", "Claude Code", "T3 Code", "R&D", "C#", "iPhone", "O'Brien", "O’Brien's", "a|b", "x*", "(y)", "[z]", "it’s", "macOS", "éclair"])])();
const dictionary = () => many(int(4), () => ({ term: term(), aliases: many(int(3), term) }));
const b64 = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64");
const pcm16 = (n) => b64(new Uint8Array(Int16Array.from(many(n, () => pick([int(65536) - 32768, int(200) - 100, 0, 32767, -32768]))).buffer));
const mp3 = () => { const parts = []; if (int(4) === 0) parts.push(Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 50]), Buffer.alloc(50, pick([0, 0xff]))])); for (let i = int(20); i > 0; i--) { const h = Buffer.from([0xff, pick([0xfb, 0xfb, 0xf3, 0xe3, 0xfa, 0xeb, 0xfd]), (int(16) << 4) | (int(4) << 2) | (int(2) << 1), 0xc4]); parts.push(h, Buffer.alloc(pick([204, 413, 100, 140, 0, 1040, 382]), pick([0, 0xff, 7]))); } return new Uint8Array(Buffer.concat(parts)); };
const prose = () => many(1 + int(25), () => pick(["Hello", "world.", "Yes!", "“Quoted.”", "(aside)", "你好。", "你好！」", "wait,", "one;", "two:", "👍", "👨‍👩‍👧", "a", "ok?)", "e.g.", "3.14", "\n", "नमस्ते।", "؟", "،", "x".repeat(int(60)), "😀".repeat(int(20))])).join(pick([" ", " ", "", "  ", "\u00a0"]));
export const cases = {
  fillers: [() => [text(), pick(["auto", "en", "en-US", "de_DE", "fr", ""]), pick(["", "", "sorry", "no wait", " no  wait ", "C#"])], ([t, l, c]) => fillers.removeSpeechFillerWords(t, l || undefined, c || undefined)],
  correct: [() => [text(), many(int(4), term), dictionary()], ([t, w, d]) => words.makeSpeechTextCorrector(w, d)(t)],
  language: [() => [many(int(5), () => pick(["de-DE", "de", "en_US", "en", "zh-Hant", "pt-BR", "PT"])), pick(["auto", "de", "DE", "en-us", "zh", "pt", "xx", "pt-br"])], ([a, l]) => native.nativeSpeechLanguage(a, l) ?? ""],
  expected: [() => [many(int(5), term), many(int(5), () => ({ term: " " + term(), aliases: many(int(12), () => term() + "  " + term()) })), pick(["openai", "xai", "elevenlabs", ""])], ([h, w, s]) => words.speechRecognitionWords(h, words.normalizeSpeechCustomWords(w).map((x) => x.term), s === "openai" ? (t) => !/[<>\r\n]/.test(t) : s === "elevenlabs" ? (t) => t.length <= 50 && t.split(/\s+/).length <= 5 : undefined)],
  levels: [() => [pcm16(int(4000)), pick([8000, 16000, 24000, 44100, 11025]), rnd() * 100], ([b, r, f]) => times.speechLevels(new Int16Array(new Uint8Array(Buffer.from(b, "base64")).buffer), r, f)],
  wav: [() => [b64(new Uint8Array(Float32Array.from(many(int(300), () => pick([rnd() * 2 - 1, 1, -1, 0, 0.5, 1e-5, 1.5 / 32767, -2.5 / 32768]))).buffer))], ([b]) => b64(shared.encodeSpeechWav(new Float32Array(new Uint8Array(Buffer.from(b, "base64")).buffer)))],
  widen: [() => [pcm16(int(300))], ([b]) => b64(shared.speechPcm16ToFloat32(new Uint8Array(Buffer.from(b, "base64"))))],
  mono: [() => [pcm16(2 * int(300)), 2], ([b]) => { const v = new Int16Array(new Uint8Array(Buffer.from(b, "base64")).buffer); return b64(new Uint8Array(audio.pcm16Mono(Float32Array.from(v, (x) => x / 0x8000), 2).buffer)); }],
  frameAt: [() => [b64(mp3()), rnd() * 0.6], ([b, s]) => times.mp3FrameAt(new Uint8Array(Buffer.from(b, "base64")), s)],
  duration: [() => { const b = mp3(), out = []; for (let at = 0; at < b.length;) { const n = 1 + int(pick([9, 400, 3000])); out.push(b64(b.subarray(at, at + n))); at += n; } return [out]; }, ([c]) => { const d = times.mp3Duration(); for (const x of c) d.push(new Uint8Array(Buffer.from(x, "base64"))); return d.seconds; }],
  estimate: [() => [prose(), rnd() * 5, 2 + rnd() * 9], ([t, a, b]) => align.estimateWords(t, align.textWords(t), a, b)],
  aligned: [() => { const t = prose(), chars = [...t], out = []; let at = 0; for (let i = 0; i < chars.length;) { const c = chars.slice(i, i + 1 + int(20)); if (int(40) === 0) c[0] = "Q"; const s = [], e = []; for (const _ of c) { s.push(at); at += pick([0, 0.05, 0.0812345, 0.3]); e.push(at); } if (int(40) === 0) e.pop(); out.push({ characters: c, character_start_times_seconds: s, character_end_times_seconds: e }); i += c.length; } return [t, int(9) ? out : out.slice(1)]; }, ([t, v]) => { const w = times.alignedWords(t); return [...v.map((x) => w.push(x)), w.end()]; }],
  pieces: [() => [many(1 + int(6), prose).join(" "), pick([20, 40, 100, 1000])], ([t, l]) => aloud.splitReadAloudSpans(t, l)],
};
// What goes to and comes from the models that speak on this machine.
const { localSynthesisLanguage } = await import(S + "LocalSpeechSynthesis.ts"), { alignerSpelling } = await import(S + "SpeechAligner.ts");
const f32 = (x) => { const b = Buffer.from(x, "base64"); return new Float32Array(new Uint8Array(b).buffer); }, wave = (n, loud) => b64(new Uint8Array(Float32Array.from(many(n, (i) => pick([Math.sin(i / 9) * loud, Math.sin(i / 3) * loud, rnd() * loud, 0, int(400) === 0 ? pick([NaN, Infinity, -9]) : 0.1]))).buffer));
const riff = () => { const parts = [Buffer.from("RIFF....WAVE")]; for (let i = 1 + int(4); i > 0; i--) { const id = pick(["LIST", "fmt ", "fmt ", "data"]), n = id === "fmt " ? 16 : int(60), b = Buffer.alloc(8 + n + (n & 1)); b.write(id); b.writeUInt32LE(int(12) === 0 ? n + int(50) : n, 4); if (id === "fmt ") { b.writeUInt16LE(1, 8); b.writeUInt16LE(pick([1, 2, 0]), 10); b.writeUInt32LE(pick([24000, 16000]), 12); b.writeUInt16LE(pick([16, 16, 16, 24]), 22); } else for (let k = 8; k < b.length; k++) b[k] = int(256); parts.push(b); } return b64(Buffer.concat(parts)); };
const strange = ["ﬁn", "①", "e.g.,", "i.e., x", "☆", "→", "a_b", "[x]", "Mr. Smith went. He", "U.S.A. is", "ß", "Æsop", "Łódź", "naïve", "ŋ", "’tis", "don't", "Ωmega", "и", "한국어", "é", "ﷺ", "½", "x²", "¿Qué?", "«Oui»", "No... wait", "\u200d", "\u2028", "\u00a0", "\r", "\t", "1.5", "A.", "b!", "c?!", "。", "！", "؟", "…"];
const speech = () => many(int(22), () => int(3) ? pick(strange) : prose()).join(pick([" ", " ", ""]));
Object.assign(cases, {
  spans: [() => [speech()], ([t]) => audio.speechSentenceSpans(t)],
  clean: [() => [speech()], ([t]) => audio.supertonicText(t)],
  halves: [() => [pick([speech, () => pick(strange), () => "字".repeat(int(9)), () => "ab, cd"])()], ([t]) => audio.splitAtPunctuation(t)],
  spelled: [() => [many(int(6), () => pick([() => pick(strange), prose, () => pick(bits)])())], ([w]) => w.map((x) => alignerSpelling(x) ?? null)],
  tongue: [() => [pick(["auto", "en", "en-US", "EN-gb", "pt", "pt-BR", "zh-CN", "xx", "fr-CA"]), many(int(5), () => pick(["en-us", "EN", "pt-br", "zh", "fr-fr", "en-gb", "Chinese"]))], ([l, a]) => localSynthesisLanguage(l, a)],
  limit: [() => { const c = pick([1, 1, 2]); return [pick([8000, 16000, 22050, 24000, 44100, 48000]), c, many(int(5), () => wave(c * int(pick([20, 300, 2000])), pick([0.5, 0.95, 2, 6])))]; }, ([r, c, parts]) => { const l = audio.peakLimiter(r, c), out = parts.map((x) => l.limit(f32(x))); out.push(l.flush()); return out.map((x) => b64(new Uint8Array(audio.pcm16Mono(x, c).buffer))); }],
  clip: [() => [riff()], ([b]) => { try { const w = audio.wavAudio(new Uint8Array(Buffer.from(b, "base64"))); return [w.sampleRate, w.channels, b64(new Uint8Array(w.samples.buffer))]; } catch (e) { return e.message; } }],
});
// A recording as numbered samples; what is taken of it is told by its length and digest.
const { createSpeechAudio } = await import(S + "audio.ts"), { createHash } = await import("node:crypto");
cases.silence = [() => {
  const streaming = int(3) === 0, frames = pick([40, 300, 2600]), runs = [];
  for (let left = 1 + int(frames); left > 0;) { const n = Math.min(left, 1 + int(pick([4, 40, 200]))), loud = int(3) > 0; for (let i = 0; i < n; i++) runs.push(int(9) === 0 ? pick([0.3, 0.31, 0.5, 0.35, 0.34, 0.49]) : loud ? 0.6 + 0.4 * rnd() : 0.29 * rnd()); left -= n; }
  const steps = []; for (let at = 0; at < runs.length;) { const n = 1 + int(pick([3, 60, 900])); steps.push(runs.slice(at, at + n)); at += n; }
  return [int(2) === 0, streaming, int(3) === 0, pick([0, 0, 30000, 90000, 5000, 1]), steps, int(512)];
}, ([filterSilence, nativeStreaming, longForm, maxAudioMs, steps, extra]) => {
  const a = createSpeechAudio({ frameSamples: 512, filterSilence, nativeStreaming, longForm, maxAudioMs }), out = []; let at = 0, scored = 0;
  const take = (last) => { for (const c of a.take(last)) out.push(`${c.length}:${createHash("sha256").update(new Uint8Array(c.buffer, c.byteOffset, c.byteLength)).digest("hex").slice(0, 12)}`); out.push("-"); };
  const append = (n) => { const b = new Uint32Array(n); for (let i = 0; i < n; i++) b[i] = at + i; a.append(new Float32Array(b.buffer)); at += n; };
  for (const s of steps) { append(s.length * 512); a.score(scored, s); scored += s.length; take(false); }
  if (extra) { append(extra); a.score(scored, [0.2]); }
  take(true);
  return out;
}];
const more = process.env.MORE ? await import(pathToFileURL(process.env.MORE).href) : undefined;
let bad = 0;
for (const [name, [make, run]] of Object.entries({ ...cases, ...more?.cases })) {
  if (only && only !== name) continue;
  const inputs = many(count, make), wanted = inputs.map((i) => { try { return JSON.parse(JSON.stringify(run(i) ?? null)); } catch (e) { return { thrown: 1 }; } });
  const got = execFileSync("build/voice-compare", { input: inputs.map((i) => JSON.stringify([name, ...i])).join("\n") + "\n", maxBuffer: 1 << 30, timeout: 120000 }).toString().trimEnd().split("\n").map((l) => JSON.parse(l));
  const wrong = inputs.map((_, i) => i).filter((i) => !isDeepStrictEqual(got[i], wanted[i]));
  console.log(`${name}: ${count - wrong.length} of ${count} the same`);
  for (const i of wrong.slice(0, 2)) console.log("  in   ", JSON.stringify(inputs[i]).slice(0, 260), "\n  orig ", JSON.stringify(wanted[i]).slice(0, 260), "\n  blood", JSON.stringify(got[i]).slice(0, 260));
  bad += wrong.length;
}
process.exitCode = bad ? 1 : 0;
