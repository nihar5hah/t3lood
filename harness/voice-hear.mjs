// Dictation with a stand-in for the native library (harness/voice/transcribe.c): whole recordings and, over /ws/voice, live ones.
//   harness/voice/build.sh LAB; LAB_ENV=TRANSCRIBE_LIBRARY=$L/native/libtranscribe.dylib harness/lab.sh LAB orig|blood PORT; node harness/voice-hear.mjs LAB [NAME-FILTER]
import { both, done, one, part, put, wipe, O, B } from "./voice.mjs";
import { labs } from "./t3.mjs";
import http from "node:http";
import { writeFileSync } from "node:fs";
const lab = process.argv[2] ?? "voice", only = process.argv[3], V = "/api/voice/";
const post = (n, p, b, o) => both(n, "POST", V + p, b, o), get = (n, p, o) => both(n, "GET", V + p, undefined, o);
const HEAR = part("HEARING"), VAD = part("SILENCE");
export const mode = (m) => writeFileSync(`${labs}/${lab}/native/mode`, m);
const say = (pcm, o = {}, wide = true) => { const t = Buffer.from(JSON.stringify({ speechLanguage: "auto", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, ...o })), h = Buffer.alloc(4); h.writeUInt32LE((t.length + (wide ? 0 : 0x80000000)) >>> 0); return new Uint8Array(Buffer.concat([h, t, wide ? Buffer.from(pcm.buffer) : narrow(pcm)])); };
const narrow = (x) => { const b = Buffer.alloc(x.length * 2); x.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), i * 2)); return b; };
// Bursts of sound and pauses: [seconds of sound, seconds of silence, ...].
const sound = (...parts) => { const out = new Float32Array(Math.round(parts.reduce((a, b) => a + b, 0) * 16000)); let i = 0; parts.forEach((s, k) => { const n = Math.round(s * 16000); for (let j = 0; j < n && i < out.length; j++, i++) out[i] = k % 2 ? 0 : 0.4 * Math.sin(i / 7) * (0.6 + 0.4 * Math.sin(i / 1000)); }); return out; };
const fast = HEAR.find((m) => m.id.includes("parakeet-unified")), many = HEAR.find((m) => m.supportsTranslation && m.languages.length > 3), plain = HEAR.reduce((a, b) => (a.size < b.size ? a : b));
const words = [{ term: "T3 Code", aliases: ["tea three code"] }, { term: "Zed", aliases: [] }];
wipe(); for (const m of [fast, many, plain, VAD]) put(m);
const pick = (m) => Promise.all([O, B].map(async (s) => { const r = await one(s, "POST", V + "models/select", { modelId: m.id }); if (r.status !== 200) throw new Error("select " + JSON.stringify(r)); }));
const unload = () => Promise.all([O, B].map((s) => one(s, "POST", V + "models/unload")));
await Promise.all([O, B].map((s) => one(s, "POST", V + "acceleration", { acceleration: "auto" })));
const samples = { second: sound(1), pauses: sound(1.2, 1.5, 0.8, 0.9, 2), quiet: sound(0, 2), long: sound(20, 1, 18, 2, 12), tiny: sound(0.05), odd: sound(1.234, 0.4567) };
for (const [n, m, md] of [["plain", plain, "max=30000"], ["long form", many, "long translate"], ["vocab", fast, "stream vocab"], ["cpu", plain, "cpuonly max=20000"], ["halves", plain, "toolong=30000"]]) {
  mode(md); await pick(m); await unload();
  for (const [k, x] of Object.entries(samples)) await post(`write ${n} ${k}`, "transcribe", say(x));
  await post(`write ${n} narrow`, "transcribe", say(samples.pauses, {}, false));
  for (const [k, o] of Object.entries({ words: { speechCustomWords: words, speechHints: ["hinted", "T3 Code"] }, keep: { speechRemoveFillerWords: false }, loud: { speechSilenceFiltering: false }, german: { speechLanguage: "de" }, "pt-BR": { speechLanguage: "pt" }, chinese: { speechLanguage: "zh-Hans" }, odd: { speechLanguage: "xx" }, english: { speechLanguage: "en", speechTranslateToEnglish: true }, translate: { speechTranslateToEnglish: true, speechCustomWords: words, speechLanguage: "de" }, cue: { speechCorrectionWord: "tea" } })) await post(`write ${n} ${k}`, "transcribe", say(samples.pauses, o));
  await get(`status ${n}`, "status");
}
for (const [n, md] of Object.entries({ "no gpu load": "noload-gpu", "no load": "noload", "no gpu run": "norun-gpu", "no run": "norun", "no silence model": "novadload", "odd silence model": "oddvad", "silence fails": "novad=20000" })) {
  mode(md); await pick(plain); await unload(); await post("prepare " + n, "models/prepare"); await get("status prepared " + n, "status"); await post("write " + n, "transcribe", say(samples.pauses)); await get("status " + n, "status"); await post("again " + n, "transcribe", say(samples.second));
  await Promise.all([O, B].map((s) => one(s, "POST", V + "acceleration", { acceleration: "cpu" }))); await post("write cpu " + n, "transcribe", say(samples.second)); await get("status cpu " + n, "status"); await Promise.all([O, B].map((s) => one(s, "POST", V + "acceleration", { acceleration: "auto" })));
}
await post("gpu gone", "acceleration", { acceleration: 'gpu:["metal","nope"]' }); await post("write gpu gone", "transcribe", say(samples.second));
await post("gpu named", "acceleration", { acceleration: 'gpu:["metal","MTL0"]' }); await post("write gpu named", "transcribe", say(samples.second)); await get("status gpu named", "status"); await post("gpu auto", "acceleration", { acceleration: "auto" });
// When a loaded model goes, and what happens meanwhile.
const patient = (timeout) => Promise.all([O, B].map((s) => one(s, "POST", V + "model-unload-timeout", { timeout })));
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
mode("max=30000"); await pick(plain); await unload();
await post("patience now", "model-unload-timeout", { timeout: "immediately" }); await post("patience prepare", "models/prepare"); await pause(1500); await get("patience prepared", "status"); await post("patience write", "transcribe", say(samples.second)); await pause(2500); await get("patience over", "status");
await post("patience never", "model-unload-timeout", { timeout: "never" }); await post("patience write again", "transcribe", say(samples.second)); await pause(1500); await get("patience kept", "status"); await post("patience now loaded", "model-unload-timeout", { timeout: "immediately" }); await pause(2500); await get("patience gone", "status"); // "immediately" counts though another choice follows at once.
await post("patience prepare again", "models/prepare"); await post("patience write third", "transcribe", say(samples.second)); await post("patience brief", "model-unload-timeout", { timeout: "immediately" }); await post("patience long", "model-unload-timeout", { timeout: "min_15" }); await get("patience was brief", "status");
await patient("min_15");
mode("slowload=1500"); await unload();
for (const [n, p, b] of [["prepare", "models/prepare"], ["write", "transcribe", say(samples.second)], ["unload", "models/unload"], ["select", "models/select", { modelId: many.id }], ["remove", "models/remove", { modelId: many.id }], ["cpu", "acceleration", { acceleration: "cpu" }]]) {
  const first = post(`load meanwhile ${n} first`, "models/prepare"); await pause(400); await get(`load meanwhile ${n} status`, "status"); await post(`load meanwhile ${n}`, p, b); await first; await get(`load meanwhile ${n} after`, "status"); await one(O, "POST", V + "acceleration", { acceleration: "auto" }); await one(B, "POST", V + "acceleration", { acceleration: "auto" }); await pick(plain); await unload();
}
put(many); mode("slowrun=1200"); { const first = post("write meanwhile", "transcribe", say(samples.second)); await pause(500); await get("write meanwhile status", "status"); await post("write meanwhile second", "transcribe", say(samples.second)); await post("write meanwhile prepare", "models/prepare"); await post("write meanwhile unload", "models/unload"); await post("write meanwhile download", "models/download", { modelId: many.id }); await first; }
// Live: every step is a text frame, a binary frame or a function; the answers, in order, and how the socket ended must be the same.
export const talk = async (s, steps, { path = "/ws/voice", headers = { cookie: s.cookie }, wait = 40000, rush = false } = {}) => {
  const ws = new WebSocket(s.base.replace("http", "ws") + path, { headers }), got = []; ws.binaryType = "arraybuffer"; let wake = () => {};
  const over = new Promise((ok) => { ws.onclose = (e) => { got.push(["close", e.code, e.reason]); wake(); ok(); }; }); ws.onmessage = (e) => { got.push(JSON.parse(e.data)); wake(); }; ws.onerror = () => {};
  if (!(await new Promise((ok) => { ws.onopen = () => ok(true); ws.addEventListener("close", () => ok(false)); }))) return got;
  for (const step of steps) { if (typeof step === "function") { if (await step(ws, got) === false) break; continue; } if (ws.readyState !== 1) break; const n = got.length; ws.send(step); if (!rush) while (got.length === n) await new Promise((ok) => { wake = ok; }); }
  await Promise.race([over, new Promise((ok) => setTimeout(ok, wait))]); if (ws.readyState !== 3) { got.push("still open"); ws.close(); await over; }
  return got;
};
let same = 0, differ = 0;
export const live = async (name, steps, opt) => {
  if (only && !name.includes(only)) return; const [a, b] = await Promise.all([O, B].map((s) => talk(s, steps, opt))), [x, y] = [a, b].map((v) => v.map((e) => JSON.stringify(e)));
  if (JSON.stringify(x) === JSON.stringify(y)) return void same++; differ++; let i = 0; while (x[i] === y[i]) i++; console.log(`DIFF ${name} at ${i} of ${x.length}/${y.length}\n  orig  ${x[i]?.slice(0, 500)} … ${x.at(-1)?.slice(0, 200)}\n  blood ${y[i]?.slice(0, 500)} … ${y.at(-1)?.slice(0, 200)}`);
};
const start = (o = {}, more = {}) => JSON.stringify({ type: "start", options: { speechLanguage: "auto", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, ...o }, ...more }), finish = '{"type":"finish"}';
const chunks = (x, n = 1600, wide = true) => { const out = []; for (let i = 0; i < x.length; i += n) out.push(wide ? x.slice(i, i + n) : narrow(x.slice(i, i + n))); return out; };
for (const [n, m, md] of [["stream", fast, "stream"], ["stream vocab", fast, "stream vocab"], ["stream ext", fast, "stream discrete"], ["pieces", plain, "max=8000"], ["pieces long", many, "long translate"], ["pieces vocab", plain, "vocab"], ["stream cpu", fast, "stream vocab cpuonly"]]) {
  mode(md); await pick(m); await unload();
  for (const k of ["second", "pauses", "quiet", "long", "tiny", "odd"]) for (const size of k === "long" ? [16000] : [1600, 777]) await live(`live ${n} ${k} ${size}`, [start(), ...chunks(samples[k], size), finish]);
  await live(`live ${n} narrow`, [start({}, { audioEncoding: "pcm16" }), ...chunks(samples.pauses, 1600, false), finish]);
  await live(`live ${n} no text`, [start({ speechCustomWords: words }, { partialText: false }), ...chunks(samples.pauses), finish]);
  await live(`live ${n} rush`, [start(), ...chunks(samples.pauses), finish], { rush: true });
  await live(`live ${n} at once`, [start(), finish]);
  for (const [k, o] of Object.entries({ words: { speechCustomWords: words, speechHints: ["hinted", "T3 Code"] }, hints: { speechHints: ["hinted"] }, keep: { speechRemoveFillerWords: false }, loud: { speechSilenceFiltering: false }, "loud words": { speechSilenceFiltering: false, speechCustomWords: words }, german: { speechLanguage: "de" }, translate: { speechTranslateToEnglish: true, speechCustomWords: words, speechLanguage: "de" }, cue: { speechCorrectionWord: "tea" } })) await live(`live ${n} ${k}`, [start(o), ...chunks(samples.pauses, 4000), finish]);
}
for (const [n, m, md] of [["no gpu load", fast, "stream noload-gpu"], ["no load", fast, "stream noload"], ["no gpu begin", fast, "stream vocab nobegin-gpu"], ["no begin", fast, "stream nobegin"], ["gpu feed", fast, "stream vocab nofeed-gpu=20000"], ["feed", fast, "stream vocab nofeed=20000"], ["gpu end", fast, "stream nofinalize-gpu"], ["end", fast, "stream nofinalize"], ["gpu run", plain, "norun-gpu"], ["run", plain, "norun"], ["run after", fast, "stream vocab norun"], ["silence", fast, "stream novad=30000"], ["silence pieces", plain, "novad=30000"], ["silence load", plain, "novadload"]]) {
  mode(md); await pick(m); await unload();
  await live(`live fails ${n}`, [start({ speechCustomWords: words }), ...chunks(samples.pauses, 4000), finish]); await new Promise((ok) => setTimeout(ok, 300)); await live(`live fails plain ${n}`, [start(), ...chunks(samples.pauses, 4000), finish]); await new Promise((ok) => setTimeout(ok, 300)); await get(`status live fails ${n}`, "status");
}
mode("stream"); await pick(fast); await unload();
const bit = new Float32Array(1600).fill(0.1), S = start();
for (const [n, steps] of Object.entries({ "no start": [bit], "finish first": [finish], twice: [S, S], "not json": ["{"], "odd type": ['{"type":"stop"}'], "no options": ['{"type":"start"}'], "bad options": [start({ speechLanguage: "e" })], "bad encoding": [start({}, { audioEncoding: "mp3" })], "null encoding": [start({}, { audioEncoding: null })], "null partial": [start({}, { partialText: null })], "huge text": ["x".repeat(300001)], "large text": ["x".repeat(299999)], "huge sound": [new Float32Array(16001)], "huge sound started": [S, new Float32Array(16001)], "most sound": [S, new Float32Array(16000), finish], "loud sound": [S, new Float32Array([2, 0])], "odd sound": [S, new Uint8Array(7)], "no sound": [S, new Uint8Array(0)], "finish with more": [S, bit, '{"type":"finish","x":1}'], "after finish": [S, finish, bit] })) await live("live bad " + n, steps);
const knock = (s, path, headers) => new Promise((ok) => { const r = http.request(s.base + path, { headers, agent: false }, (a) => { let t = ""; a.on("data", (d) => (t += d)); a.on("end", () => ok([a.statusCode, a.headers["content-type"], t.replace(/"traceId":"[^"]*"/, "")])); }); r.on("upgrade", (a, k) => { k.destroy(); ok([a.statusCode]); }); r.on("error", (e) => ok(["error", e.code])); r.end(); });
const up = { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" };
for (const [n, h, q, who] of [["no sign-in", up, "", 0], ["bad ticket", up, "?wsTicket=x", 0], ["bad ticket and cookie", up, "?wsTicket=x", 1], ["signed in", up, "", 1], ["plain", {}, "", 1], ["plain no sign-in", {}, "", 0], ["no key", { connection: "Upgrade", upgrade: "websocket" }, "", 1]]) { const [a, b] = await Promise.all([O, B].map((s) => knock(s, "/ws/voice" + q, { ...h, ...(who ? { cookie: s.cookie } : {}) }))); console.log(`${JSON.stringify(a) === JSON.stringify(b) ? "same" : "DIFF"} knock ${n} ${JSON.stringify(a)} ${JSON.stringify(b)}`); }
// While one speaks the model is taken; leaving early frees it.
const busy = async () => { for (const p of ["models/prepare", "models/unload"]) await post("live busy " + p, p); await post("live busy transcribe", "transcribe", say(samples.second)); await post("live busy select", "models/select", { modelId: plain.id }); await post("live busy remove", "models/remove", { modelId: fast.id }); await get("live busy status", "status"); await live("live busy second", [S, bit]); };
{ const two = [O, B].map((s) => { let go; const held = new Promise((ok) => { go = ok; }), ready = new Promise((ok) => talk(s, [S, bit, () => ok(), () => held, (ws) => { ws.close(); return false; }]).then((g) => (s.end = g))); return { go, ready }; }); await Promise.all(two.map((t) => t.ready)); await busy(); two.forEach((t) => t.go()); await new Promise((ok) => setTimeout(ok, 1500)); console.log(`${JSON.stringify(O.end) === JSON.stringify(B.end) ? "same" : "DIFF"} left early ${JSON.stringify(O.end).slice(-60)} ${JSON.stringify(B.end).slice(-60)}`); await get("live left status", "status"); await live("live after leaving", [S, bit, finish]); }
if (!only || "live idle".includes(only)) { await live("live idle", [S, bit]); await live("live idle before", []); await get("live idle status", "status"); }
wipe(); await live("live nothing here", [S]);
console.log(`live: ${same} same, ${differ} different`);
export { samples, words, fast, many, plain, pick, unload, wipe, sound, narrow };
if (process.argv[1].endsWith("voice-hear.mjs")) { wipe(); done(); }
