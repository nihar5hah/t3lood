// English dictation with the cleanup tagger, through both servers: a made-up tagger in the lab's folder, the stand-in library says the text.
//   harness/voice/build.sh LAB; start both servers as for voice-hear.mjs; node harness/voice-clean.mjs LAB [TEXTS]
import { part, put, wipe, one, speech, O, B } from "./voice.mjs";
import { labs } from "./t3.mjs";
import { write, plain, classes } from "./voice/tagger.mjs";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
const lab = process.argv[2] ?? "voice", count = Number(process.argv[3] ?? 40), native = `${labs}/${lab}/native/`, V = "/api/voice/", pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const HEAR = part("HEARING"), fast = HEAR.find((m) => m.id.includes("parakeet-unified")), many = HEAR.find((m) => m.supportsTranslation && m.languages.length > 3);
const sound = () => Buffer.from(Float32Array.from({ length: 16000 }, (_, i) => 0.4 * Math.sin(i / 7)).buffer);
const say = (o) => { const t = Buffer.from(JSON.stringify({ speechLanguage: "en", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, ...o })), h = Buffer.alloc(4); h.writeUInt32LE(t.length); return new Uint8Array(Buffer.concat([h, t, sound()])); };
const hear = async (s, text, o) => (writeFileSync(native + "heard", text), (await one(s, "POST", V + "transcribe", say(o))).json.text);
const live = (s, o) => new Promise((ok) => { const ws = new WebSocket(s.base.replace("http", "ws") + "/ws/voice", { headers: { cookie: s.cookie } }); let text; ws.onopen = () => ws.send(JSON.stringify({ type: "start", options: { speechLanguage: "en", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, ...o } })); let step = 0; ws.onmessage = (e) => { const v = JSON.parse(e.data); if (v.type === "finished") text = v.text; else ws.send(step++ === 0 ? new Uint8Array(sound()) : '{"type":"finish"}'); }; ws.onclose = () => ok(text ?? "closed"); });
let good = 0, bad = 0;
const same = (name, a, b) => { JSON.stringify(a) === JSON.stringify(b) ? good++ : (bad++, console.log(`DIFF ${name}\n  orig  ${JSON.stringify(a)?.slice(0, 300)}\n  blood ${JSON.stringify(b)?.slice(0, 300)}`)); };
const each = async (f) => { const out = []; for (const s of [O, B]) out.push(await f(s)); return out; };
const pick = (m) => each((s) => one(s, "POST", V + "models/select", { modelId: m.id }));
const asked = () => ["orig", "blood"].map((w) => readFileSync(`${labs}/${lab}/net.${w}.jsonl`, "utf8").split("\n").filter((l) => l.includes("/hex/")).length);
writeFileSync(native + "mode", "max=30000"); wipe(); put(fast); put(many); await pick(many);
// Without a tagger: it is asked for once, what comes is refused, and the list of words does the work.
const fresh = process.argv[4] === "fresh", before = asked();
if (!fresh) {
same("not here", ...(await each((s) => hear(s, "um hello there, uh, world", {})))); await pause(4000); same("not here again", ...(await each((s) => hear(s, "um hello again", {})))); await pause(1000);
const after = asked(); console.log("downloads asked for", after.map((n, i) => n - before[i])); same("downloads", after[0] - before[0], after[1] - before[1]);
}
const bundle = (seed, o) => { for (const d of speech) { rmSync(d + "/cleanup", { recursive: true, force: true }); write(d + "/cleanup/tagger-3", seed, o); writeFileSync(d + "/cleanup/tagger-3/.pin", "e8e468e3e36b45a0c62f6aab136a49ecb0de451e43690f02bffe5303140c42ce"); } };
let s = 5; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), int = (n) => Math.floor(rnd() * n), any = (a) => a[int(a.length)];
const text = () => Array.from({ length: 1 + int(25) }, () => (int(3) ? any(plain) : any(classes[any(Object.keys(classes))].split(" ")))).join(" ");
// Both had a failed download, and try nothing for ten minutes after that: only fresh servers get further.
if (!fresh) { bundle(3, {}); console.log(`${good} same, ${bad} different; now restart both servers and run with "fresh"`); process.exit(bad ? 1 : 0); }
const settled = async (t, o = {}) => { for (const s of [O, B]) for (let i = 0; i < 8 && (await hear(s, "um hello there um like it", {})) === "hello there like it"; i++) await pause(400); return each((s) => hear(s, t, o)); };
const list = [["words", { speechCustomWords: [{ term: "it is", aliases: [] }, { term: "UTC", aliases: ["utc"] }], speechHints: ["um", "Claude"] }], ["cue", { speechCorrectionWord: " wait " }], ["cue words", { speechCorrectionWord: "no  wait" }], ["keep", { speechRemoveFillerWords: false }], ["german", { speechLanguage: "de" }], ["auto", { speechLanguage: "auto" }], ["translate", { speechLanguage: "de", speechTranslateToEnglish: true }], ["en-US", { speechLanguage: "en-US" }]];
let cleaned = 0;
for (const [m, seed, o] of [[many, 3, {}], [fast, 8, { prefix: false }], [fast, 12, { scale: 1.8, max: 40 }]]) {
  bundle(seed, o); await pick(m); await each((s) => one(s, "POST", V + "models/unload"));
  await settled("x");
  for (let i = 0; i < count; i++) { const t = text(), [a, b] = await each((s) => hear(s, t, {})); same("text " + t, a, b); if (a !== t) cleaned++; }
  for (const [n, q] of list) for (let i = 0; i < 6; i++) { const t = i ? text() : "um hello no wait there, wait uh one two three it is 1830 UTC"; same(`${n} ${t}`, ...(await each((s) => hear(s, t, q)))); }
  for (let i = 0; i < 6; i++) { writeFileSync(native + "heard", text()); same("live", ...(await each((s) => live(s, i % 2 ? { speechCorrectionWord: "wait" } : {})))); }
}
console.log(`${cleaned} of ${3 * count} texts were changed by the tagger or the list`);
// A bundle that is no good is not tried again for ten minutes, and the list does the work.
bundle(3, { odd: "broken" }); await each((s) => one(s, "POST", V + "models/unload")); for (let i = 0; i < 3; i++) { same("broken " + i, ...(await each((s) => hear(s, "um hello there", {})))); await pause(700); }
bundle(3, {}); same("after broken", ...(await each((s) => hear(s, "um hello there um like it", {})))); await pause(1500); same("after broken again", ...(await each((s) => hear(s, "um hello there um like it", {}))));
rmSync(native + "heard"); console.log(`${good} same, ${bad} different`); process.exit(bad ? 1 : 0);
