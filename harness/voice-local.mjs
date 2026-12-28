// Speech made on this machine, with a stand-in for the native library (harness/voice/audiocpp.c): the sound to the byte, its
// timings, what the library was asked, and every failure.
//   harness/voice/build.sh LAB; harness/lab.sh LAB orig|blood PORT; node harness/voice-local.mjs LAB [NAME-FILTER]
import { both, done, one, part, poll, put, read, speech, wipe, O, B } from "./voice.mjs";
import { labs } from "./t3.mjs";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const lab = process.argv[2] ?? "voice", only = process.argv[3], V = "/api/voice/", L = "synthesis/local/";
const post = (n, p, b, o) => both(n, "POST", V + p, b, o), get = (n, p, o) => both(n, "GET", V + p, undefined, o);
const mode = (m) => writeFileSync(`${labs}/${lab}/native/say`, m), pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SPEAK = part("SPEAKING"), TIMER = part("TIMING"), R = part("RUNTIMES")[`${process.platform}-${process.arch}`], homes = speech.map((d) => `${d}/runtime/audio-cpp-${R.revision}-${process.platform}-${process.arch}`);
const whole = (m) => [m.file, ...m.voices.flatMap((v) => [v.file, v.clip?.file]), m.espeakData].filter(Boolean);
// The library is loaded for good by a process, so each server gets a copy that writes its own log.
const library = () => { for (const h of homes) { mkdirSync(h + "/libs", { recursive: true }); copyFileSync(`${labs}/${lab}/native/libaudiocpp.${process.platform === "darwin" ? "dylib" : "so"}`, `${h}/${R.library}`); writeFileSync(h + "/.t3-complete", R.revision); } };
let same = 0, differ = 0;
const logs = (name) => {
  const [a, b] = homes.map((h) => { const f = h + "/libs/log", t = existsSync(f) ? readFileSync(f, "utf8").trimEnd().split("\n") : []; rmSync(f, { force: true }); return ["say", "time"].map((k) => t.filter((l) => l.startsWith(k))).flat(); });
  if (JSON.stringify(a) === JSON.stringify(b)) return void (same++, process.env.SHOW && console.log(a.join("\n"))); differ++; let i = 0; while (a[i] === b[i]) i++; console.log(`DIFF calls ${name} at ${i} of ${a.length}/${b.length}\n  orig  ${a[i]?.slice(0, 400)}\n  blood ${b[i]?.slice(0, 400)}`);
};
const say = async (name, req, at) => { if (only && !name.includes(only)) return; await read(name, "local", req, at); await pause(150); logs(name); };
const drop = () => Promise.all([O, B].map((s) => one(s, "POST", V + "synthesis/local/prepare", { model: "supertonic-3" }))); // another model takes the place of the loaded one
const find = (id) => SPEAK.find((m) => m.id === id), kokoro = SPEAK[0], T = "Hello there, world 😀 again. It is 25 °C in Łódź — isn't it?\nA new line; with 東京 and Straße.";
const long = "The quick brown fox jumps over the lazy dog. It was a fine day, wasn't it? ".repeat(6);

wipe(); mode("");
await say("nothing here", { text: T }); await say("nothing here unknown", { text: T, model: "zz" }); await say("nothing here nano", { text: T, model: SPEAK.at(-1).id });
library(); await say("library only", { text: T }); await say("library only unknown", { text: T, model: "zz" });
put(kokoro.file); await say("no pronunciation", { text: T }); await post("prepare half", L + "prepare", { model: "" }); logs("prepare half");
const cloned = SPEAK.find((m) => m.voices[0].clip), filed = SPEAK.find((m) => m.voices[0].file); put(cloned.file); put(filed.file); await say("no clip", { text: T, model: cloned.id }); await say("no voice file", { text: T, model: filed.id });
// Every model as it is asked: its options, voices and language.
const clip = (() => { const n = 5000, b = Buffer.alloc(44 + 2 * n + 10); b.write("RIFF", 0); b.write("WAVE", 8); b.write("LIST", 12); b.writeUInt32LE(3, 16); b.write("fmt ", 24); b.writeUInt32LE(16, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(1, 34); b.writeUInt32LE(24000, 36); b.writeUInt16LE(16, 46); b.write("data", 48); b.writeUInt32LE(2 * n, 52); for (let i = 56; i + 1 < b.length; i += 2) b.writeInt16LE(((i * 7919) % 65536) - 32768, i); return b; })();
for (const m of SPEAK) for (const f of whole(m)) put(f);
const { statSync } = await import("node:fs");
// Clips are read by us, so they hold sound; a checked file's identity is written again after.
for (const m of SPEAK) for (const v of m.voices) if (v.clip) for (const d of speech) { const f = `${d}/models/${v.clip.file.filename}`; if (existsSync(f)) { const b = Buffer.alloc(v.clip.file.size); clip.copy(b); writeFileSync(f, b); const s = statSync(f, { bigint: true }); writeFileSync(f + ".verified", `${v.clip.file.sha256}:${s.size}:${s.mtimeNs / 1000000n}:${s.dev}:${s.ino}`); } }
for (const m of SPEAK) { await say(`model ${m.id}`, { text: "Hello there. Bye, now_@home!", model: m.id }); if (m.voices.length > 1) await say(`model ${m.id} voice`, { text: "Hello.", model: m.id, voice: m.voices.at(-1).id, language: "pt", speed: 1.25 }); }
for (const [n, r] of Object.entries({ plain: { text: T }, long: { text: long }, odd: { text: "  \n\n  Hi  \n ... \n\t…" }, blank: { text: "  \n " }, voice: { text: "Hi.", voice: "nope" }, us: { text: "Hi.", language: "en-US" }, br: { text: "Hi.", language: "pt" }, fr: { text: "Hi.", language: "FR" }, zh: { text: "你好。你好吗？很好！", language: "zh-CN" }, auto: { text: "Hi.", language: "auto" }, xx: { text: "Hi.", language: "xx-US" }, slow: { text: "Hi.", speed: 0.7 }, nul: { text: "a\0b" }, from: { text: long, from: 100 }, "from far": { text: "Hi", from: 90 }, "from the end": { text: "Hi there. You.", from: 13 } })) { await say(`say ${n}`, r); if (n !== "plain") await say(`say ${n} supertonic`, { ...r, model: "supertonic-3" }); }
for (const md of ["offline", "offline named", "named", "stereo", "stereo offline loud", "loud", "silent", "rate=44100", "rate=8000 loud", "rate=16000 stereo", "rate=12345", "nolang", "mute", "noload", "nogpu", "nogpu offline", "nosession", "norun", "norun offline", "nostart", "noread", "nooption", "breaks=1", "breaks=3", "breaks=9", "without=33", "without=8230", "without=128512", "without=33 offline", "most=20", "most=8", "most=1", "crash", "abi=1"]) {
  mode(md); await drop(); logs("drop"); if (/mute|noload|nogpu|nosession/.test(md)) { await post("prepare " + md, L + "prepare", { model: kokoro.id }); logs("prepare " + md); }
  await say(`mode ${md}`, { text: T }); await say(`mode ${md} again`, { text: "Yes!" }); await say(`mode ${md} clip`, { text: T, model: cloned.id });
}
mode(""); await say("after all", { text: T }); await post("prepare", L + "prepare", { model: cloned.id }); await post("prepare again", L + "prepare", { model: cloned.id }); logs("prepare"); await say("prepared", { text: "Yes.", model: cloned.id });
// One at a time: a second reading waits for the first; one nobody hears any more stops.
if (!only || "together".includes(only)) {
  mode("slow=150"); await Promise.all([read("together one", "local", { text: T }), pause(250).then(() => read("together two", "local", { text: "Second one here." }))]); logs("together"); mode("");
}
if (!only || "left".includes(only)) {
  mode("slow=300"); logs("before left");
  const waits = await Promise.all([O, B].map(async (s) => {
    const start = (text) => one(s, "POST", V + L + "stream", { text, model: "", voice: "", speed: 1, language: "en" }), { json } = await start(long), quit = new AbortController(), t = Date.now();
    const r = await fetch(`${s.base}${V}synthesis/audio?token=${json.token}`, { signal: quit.signal }); await r.body.getReader().read(); quit.abort(); await start("Next one."); return Math.round((Date.now() - t) / 1500);
  }));
  const asks = homes.map((h) => readFileSync(h + "/libs/log", "utf8").split("\n").filter((l) => l.startsWith("say ask")).length);
  console.log(`${Math.abs(waits[0] - waits[1]) < 2 && Math.abs(asks[0] - asks[1]) < 2 && asks[1] < 13 ? "same" : "DIFF"} left: next after ${waits.map((x) => x * 1.5)} s, ${asks} sentences asked`); mode(""); await pause(3000); for (const h of homes) rmSync(h + "/libs/log", { force: true });
}
put(TIMER);
for (const [n, r] of Object.entries({ plain: { text: T }, long: { text: long }, odd: { text: "  \n\n  Hi  \n ... \n\t…" }, zh: { text: "你好。你好吗？很好！", language: "zh-CN" }, auto: { text: "Hi 25 times, naïve Æsop.", language: "auto" }, from: { text: long, from: 100 }, "from far": { text: "Hi", from: 90 }, "from the end": { text: "Hi there. You.", from: 13 }, "from number": { text: "Hi there. 1 2 3.", from: 12 } })) await say(`timed ${n}`, r);
for (const p of ["xai"]) { await one(O, "POST", V + "cloud/xai/key", { key: "key-good" }); await one(B, "POST", V + "cloud/xai/key", { key: "key-good" }); await read("timed cloud", p, { text: "Hello there, world 😀 again." }); await read("timed cloud long", p, { text: long.repeat(4) }); await read("timed cloud from", p, { text: "Hello there, my dear world. And more.", from: 13 }); }
logs("timed cloud skipped"); await get("catalog", L + "models");
for (const md of ["noalign", "noalignload", "fewwords", "aligndie", "stereo loud", "breaks=3"]) { mode(md); await post("time off " + md, L + "prepare", { model: kokoro.id }); await say(`timed ${md}`, { text: T }); await say(`timed ${md} from`, { text: long, from: 100 }); }
mode(""); await say("timed after", { text: T });
// Taking away what is loaded.
await post("remove timing", L + "models/remove", { modelId: "word-timing" }); logs("remove timing"); await say("no longer timed", { text: "Yes." });
await post("remove", L + "models/remove", { modelId: kokoro.id }); logs("remove"); await say("removed", { text: "Yes." }); await get("catalog after", L + "models");
console.log(`calls: ${same} same, ${differ} different`);
wipe(); if (differ) process.exitCode = 1; done();
