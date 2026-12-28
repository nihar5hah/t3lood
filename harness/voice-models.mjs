// Dictation and read-aloud models: lists, downloads that fail in every way, choosing, removing. node harness/voice-models.mjs LAB [NAME-FILTER]
// Model files are sparse files of the right size, never real ones. Downloads answer from harness/net/voice.mjs.
import { both, done, one, O, B } from "./voice.mjs";
import { labs } from "./t3.mjs";
import { mkdirSync, openSync, ftruncateSync, closeSync, writeFileSync, rmSync, existsSync, statSync, readdirSync, readFileSync, chmodSync, symlinkSync, truncateSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
const lab = process.argv[2] ?? "voice", only = process.argv[3], V = "/api/voice/";
const post = (n, p, b, o) => both(n, "POST", V + p, b, o), get = (n, p, o) => both(n, "GET", V + p, undefined, o);
const text = readFileSync(new URL("../src/voice_catalog.blood", import.meta.url), "utf8"), part = (n) => JSON.parse(text.match(new RegExp(`${n}: str = r#"(.*)"#`))[1]);
const HEAR = part("HEARING"), SPEAK = part("SPEAKING"), RUN = part("RUNTIMES")[`${process.platform}-${process.arch}`], VAD = part("SILENCE");
const dirs = ["orig", "blood"].map((s) => `${labs}/${lab}/${s}/userdata/speech`), files = dirs.map((d) => d + "/models");
const sides = ["orig", "blood"], port = (s) => readFileSync(`${labs}/${lab}/net.${s}.port`, "utf8").trim();
const mode = (mode, size = {}) => Promise.all(sides.map((s) => fetch(`http://127.0.0.1:${port(s)}/_mode`, { method: "POST", headers: { "x-lab-host": "huggingface.co", "content-type": "application/json" }, body: JSON.stringify({ mode, size }) }).then((r) => { if (!r.ok) throw new Error("no fake site"); })));
const base = (f) => f.split("/").pop();
const put = (m, size = m.size, trusted = true) => { for (const d of files) { mkdirSync(d, { recursive: true }); const f = `${d}/${base(m.filename)}`, h = openSync(f, "w"); ftruncateSync(h, size); closeSync(h); const s = statSync(f, { bigint: true }); if (trusted) writeFileSync(f + ".verified", `${m.sha256}:${s.size}:${s.mtimeNs / 1000000n}:${s.dev}:${s.ino}`); } };
const wipe = () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); };
const left = (n) => { const [a, b] = files.map((d) => (existsSync(d) ? readdirSync(d).map((f) => f.replace(/[0-9a-f-]{36}/, "ID")).sort().join(" ") : "none")); if (a !== b) console.log(`FILES ${n}\n  orig  ${a}\n  blood ${b}`); };
const patch = (p) => Promise.all([O, B].map((s) => one(s, "POST", V + "model-unload-timeout", p)));
wipe();
const small = HEAR.reduce((a, b) => (a.size < b.size ? a : b)), other = HEAR.find((m) => m.id !== small.id && m.supportsTranslation), first = HEAR.find((m) => m.id.includes("parakeet-unified"));
const voice = SPEAK[0], vfile = voice.file;
await mode("short");
for (const a of ["auto", "cpu", "nope", "gpu:", "gpu:\n", "gpu:\u2028"]) await post("acceleration " + a, "acceleration", { acceleration: a });
await post("acceleration auto", "acceleration", { acceleration: "auto" });
for (const t of ["never", "immediately", "min_2", "min_5", "min_10", "min_15", "hour_1", "x", 4]) await post("timeout " + t, "model-unload-timeout", { timeout: t });
await patch({ timeout: "min_15" });
await get("status none", "status"); await get("models none", "models"); await get("models marks", "models?benchmarks=1"); await get("models marks 2", "models?benchmarks=2"); await get("local none", "synthesis/local/models");
for (const [w, p] of [["hear", "models/"], ["speak", "synthesis/local/models/"]]) {
  for (const op of ["download", "select", "cancel", "remove"]) if (w === "hear" || op !== "select") for (const [n, id] of Object.entries({ unknown: "zz", known: w === "hear" ? small.id : voice.id, empty: "", blank: "  ", long: "x".repeat(300), number: 4 })) if (op !== "download" || n !== "known") await post(`${w} ${op} ${n}`, p + op, { modelId: id });
  for (const [n, path] of Object.entries({ none: "/nope/at/all", relative: "x/y", empty: "", blank: "  ", home: "~/none", long: "/x".repeat(2050), folder: dirs[0].replace(/\/orig.*/, "/net.mjs") })) await post(`${w} link ${n}`, p + "link", { path });
}
await post("local prepare", "synthesis/local/prepare", { model: voice.id }); await post("local prepare unknown", "synthesis/local/prepare", { model: "zz" });
await post("prepare none", "models/prepare"); await post("unload none", "models/unload");
const say = (o = {}, pcm = Buffer.alloc(16000 * 4)) => { const t = Buffer.from(JSON.stringify({ speechLanguage: "auto", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, ...o })), h = Buffer.alloc(4); h.writeUInt32LE(t.length); return new Uint8Array(Buffer.concat([h, t, pcm])); };
await post("transcribe none", "transcribe", say()); await post("transcribe bad sound", "transcribe", say({}, Buffer.from(new Float32Array([2]).buffer))); await post("transcribe nothing", "transcribe", new Uint8Array(3)); await post("transcribe json", "transcribe", {});
const asked = () => sides.map((s) => { const f = `${labs}/${lab}/net.${s}.jsonl`; return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => /huggingface|github/.test(r.host) && r.path !== "/_mode") : []; });
const key = (r) => `${r.method} ${r.host}${r.path}${r.search ?? ""} ${r.headers?.range ?? "-"}`;
// What each download asked the outside for must be the same too.
const pull = async (name, p, id, how, size, tail = false) => {
  if (only && !name.includes(only)) return;
  await mode(how, size); const before = asked().map((l) => l.length);
  await post(name, p, { modelId: id });
  const [a, b] = asked().map((l, i) => l.slice(before[i]).map(key).sort()); if (JSON.stringify(a) !== JSON.stringify(b)) console.log(`ASKED ${name}\n  orig  ${a.join("\n        ")}\n  blood ${b.join("\n        ")}`);
  left(name);
};
const hs = { [base(small.filename)]: small.size, [base(VAD.filename)]: VAD.size }, vs = { [base(vfile.filename)]: vfile.size, [base(RUN.filename)]: 4000 };
for (const how of ["404", "500", "short", "whole", "cut", "badrange", "moved", "reset"]) await pull("hear pull " + how, "models/download", small.id, how, hs);
for (const how of ["404", "500", "short", "moved"]) await pull("speak pull " + how, "synthesis/local/models/download", voice.id, how, vs);
await get("models after", "models"); await get("local after", "synthesis/local/models"); await get("status after", "status");
// Slow downloads: progress, a second request, a different model, cancelling.
for (const [w, p, id, second, list] of [["hear", "models/", small.id, other.id, "models"], ["speak", "synthesis/local/models/", voice.id, SPEAK[1].id, "synthesis/local/models"]]) {
  if (only && !(w + " slow").includes(only)) continue;
  await mode("slow", w === "hear" ? hs : { ...vs, [base(RUN.filename)]: RUN.size });
  const main = post(w + " slow", p + "download", { modelId: id }); await sleep(700);
  const twin = post(w + " slow again", p + "download", { modelId: id }); await sleep(100);
  await post(w + " slow another", p + "download", { modelId: second });
  const see = async () => Promise.all([O, B].map(async (s) => { const v = (await one(s, "GET", V + list)).json; const m = v.models.find((x) => x.id === id); if (w === "speak") { const d = m.install; return { state: Object.keys(d).join() + " " + d.state, got: d.downloaded, total: d.size, part: !!d.downloaded && d.downloaded < d.size, others: v.models.filter((x) => x.install.downloaded !== undefined).length }; } return { state: m.state, got: m.downloaded, total: m.size, part: !!m.downloaded && m.downloaded < m.size, others: v.models.filter((x) => x.downloaded !== undefined).length }; }));
  const [a, b] = await see(); console.log(`${a.state === b.state && a.part === b.part && a.others === b.others && a.total === b.total ? "same" : "DIFF"} ${w} progress ${JSON.stringify(a)} ${JSON.stringify(b)}`);
  if (w === "hear") { await get("status while", "status"); await post("select while", p + "select", { modelId: id }); await post("select other while", p + "select", { modelId: second }); await post("prepare while", "models/prepare"); await post("unload while", "models/unload"); await post("transcribe while", "transcribe", say()); }
  await post(w + " remove while", p + "remove", { modelId: id }); await post(w + " remove other while", p + "remove", { modelId: second });
  await post(w + " cancel other", p + "cancel", { modelId: second }); const [c, d] = await see(); if (c.state !== d.state) console.log("DIFF cancel other", c, d);
  await post(w + " cancel", p + "cancel", { modelId: id }); await main; await twin; left(w + " cancel"); await get(w + " cancelled", list);
}
// Models that are here.
await mode("404");
put(small); put(other); put(VAD);
await get("models here", "models"); await get("status here", "status");
await post("hear here download", "models/download", { modelId: small.id }); await post("hear select", "models/select", { modelId: small.id }); await get("status selected", "status");
await post("hear select none", "models/select", { modelId: first.id });
await post("hear remove chosen", "models/remove", { modelId: small.id }); await get("status next", "status"); left("remove");
await post("hear remove again", "models/remove", { modelId: small.id }); await post("hear remove last", "models/remove", { modelId: other.id }); await get("status none again", "status"); left("remove last");
put(small, 100); await get("wrong size", "models"); put(small, small.size, false); await get("unverified", "models"); await post("unverified download", "models/download", { modelId: small.id }); left("unverified"); await get("unverified after", "models");
for (const s of small.superseded ?? other.superseded ?? []) { put({ ...small, sha256: s.sha256 }, s.size); await get("superseded " + s.size, "models"); }
// A file that is no model: loading it fails.
put(small); await post("hear select broken", "models/select", { modelId: small.id }); await post("prepare broken", "models/prepare"); await post("transcribe broken", "transcribe", say()); await get("status broken", "status"); await post("unload", "models/unload");
await post("cpu", "acceleration", { acceleration: "cpu" }); await post("prepare broken cpu", "models/prepare"); await post("transcribe broken cpu", "transcribe", say()); await post("auto", "acceleration", { acceleration: "auto" });
// Read-aloud models that are here, first without the library.
const whole = (m) => [m.file, ...m.voices.map((v) => v.file), ...m.voices.map((v) => v.clip?.file), m.espeakData].filter(Boolean);
for (const f of whole(voice)) put(f);
await get("local here", "synthesis/local/models");
for (const d of dirs) { const r = `${d}/runtime/audio-cpp-${RUN.revision}-${process.platform}-${process.arch}`; mkdirSync(r + "/libs", { recursive: true }); writeFileSync(r + "/.t3-complete", ""); writeFileSync(r + "/" + RUN.library, "no library"); }
await get("local ready", "synthesis/local/models"); await post("speak here download", "synthesis/local/models/download", { modelId: voice.id });
await post("local prepare broken", "synthesis/local/prepare", { model: voice.id });
await post("speak remove", "synthesis/local/models/remove", { modelId: voice.id }); left("speak remove"); await get("local removed", "synthesis/local/models");
// The library's archive, here already: it is unpacked, and goes with the last model.
for (const d of dirs) rmSync(d + "/runtime", { recursive: true, force: true });
const box = `${labs}/${lab}/box`; mkdirSync(box + "/libs", { recursive: true }); writeFileSync(box + "/" + RUN.library, "no library"); writeFileSync(box + "/README", "hello");
execFileSync("tar", ["-cf", box + "/a.tar", "-C", box, "libs", "README"]); const tar = readFileSync(box + "/a.tar"); rmSync(box, { recursive: true });
const nano = SPEAK.find((m) => m.id === "kale-tts-1-nano"), other2 = SPEAK.find((m) => m.id === "kale-tts-1-tiny");
const tree = (n) => { const [a, b] = dirs.map((d) => (existsSync(d + "/runtime") ? readdirSync(d + "/runtime", { recursive: true }).sort().join(" ").replace(/[0-9a-f-]{36}/g, "ID") : "none")); console.log(`${a === b ? "same" : "DIFF"} ${n}: ${a.slice(0, 200)}${a === b ? "" : " / " + b.slice(0, 200)}`); };
for (const good of [false, true]) {
  put(RUN); for (const d of files) { const f = `${d}/${RUN.filename}`; writeFileSync(f, good ? tar : "not an archive"); truncateSync(f, RUN.size); const s = statSync(f, { bigint: true }); writeFileSync(f + ".verified", `${RUN.sha256}:${s.size}:${s.mtimeNs / 1000000n}:${s.dev}:${s.ino}`); }
  for (const f of [...whole(nano), ...whole(other2)]) put(f);
  await post("speak unpack " + good, "synthesis/local/models/download", { modelId: nano.id }); left("speak unpack " + good); tree("unpack " + good); await get("local unpacked " + good, "synthesis/local/models");
}
await post("speak remove one", "synthesis/local/models/remove", { modelId: nano.id }); left("remove one"); tree("remove one");
await post("speak remove two", "synthesis/local/models/remove", { modelId: other2.id }); left("remove two"); tree("remove two"); await get("local gone", "synthesis/local/models");
await post("select back", "models/select", { modelId: first.id });
wipe(); done();
