// Dictation with the real models, both servers side by side. They are fetched from huggingface.co, so this lab may reach it:
//   LAB_SB='(allow network-outbound (remote ip "*:*"))' LAB_ENV="T3_LAB_OPEN=huggingface.co,*.hf.co,github.com,release-assets.githubusercontent.com" harness/lab.sh LAB orig|blood PORT
//   node harness/voice-real.mjs LAB fetch MODEL...   downloads through both, with cancel, resume, broken file and removal
//   node harness/voice-real.mjs LAB get MODEL...     downloads once, by Blood, and links the file on the original
//   node harness/voice-real.mjs LAB broken MODEL     damaged files, on the disk and half fetched (the model must be here on both)
//   node harness/voice-real.mjs LAB edge DIR MODEL   odd sound, two at once, clients that leave; DIR has short.wav and long.wav
//   node harness/voice-real.mjs LAB devices DIR MODEL   processor and graphics card, and when the model is put away
//   node harness/voice-real.mjs LAB stop DIR MODEL [live]   SIGTERM while both write; start them again afterwards
//   node harness/voice-real.mjs LAB part MODEL       SIGTERM while both download; start them again afterwards
//   node harness/voice-real.mjs LAB hear DIR MODEL.. writes down every DIR/*.wav (16 kHz, 16 bit, mono; made with `say -o`), whole and live
import { one, speech, O, B } from "./voice.mjs"; import { labs } from "./t3.mjs";
import http from "node:http"; import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto";
import { existsSync, openSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync, closeSync } from "node:fs";
const [, , lab, what, ...rest] = process.argv, V = "/api/voice/", pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = (s, p, b) => one(s, "POST", V + p, b), get = (s, p) => one(s, "GET", V + p), sides = [["orig", O, speech[0]], ["blood", B, speech[1]]];
// Node's own fetch gives up after five minutes without an answer, a download takes longer.
const slowly = (s, p, b) => new Promise((ok) => { const r = http.request(s.base + V + p, { method: "POST", agent: false, headers: { cookie: s.cookie, "content-type": b instanceof Uint8Array ? "application/octet-stream" : "application/json" } }, (a) => { const d = []; a.on("data", (x) => d.push(x)); a.on("end", () => ok({ status: a.statusCode, json: JSON.parse(Buffer.concat(d).toString() || "null") })); }); r.on("error", (e) => ok({ status: e.code })); r.end(b instanceof Uint8Array ? b : JSON.stringify(b)); });
const all = (await get(B, "models")).json.models, find = (n) => all.find((m) => m.id.includes(n)) ?? (() => { throw new Error("no model " + n); })();
const file = (dir, m) => { const f = readdirSync(dir + "/models").filter((x) => x.endsWith(".gguf")).map((x) => `${dir}/models/${x}`); return f.find((x) => statSync(x).size === m.size); };
let bad = 0;
export const told = (name, x, y) => { const same = JSON.stringify(x) === JSON.stringify(y); if (!same) bad++; console.log(`${same ? "same" : "DIFF"} ${name} ${JSON.stringify(x)}${same ? "" : "\n     " + " ".repeat(name.length) + JSON.stringify(y)}`); };
const state = async (s, m) => (await get(s, "models")).json.models.find((x) => x.id === m.id);
// Asks for a model and watches how far it is; `stop` cancels once that many bytes are there.
const fetchOne = async (s, m, stop = Infinity) => {
  const t = Date.now(), seen = []; let over; const done = slowly(s, "models/download", { modelId: m.id }).then((r) => (over = r));
  while (!over) { const x = await state(s, m); if (x.state !== "installed" && x.state !== "downloadable") seen.push([x.state, x.downloaded]); if ((x.downloaded ?? 0) >= stop) { stop = Infinity; await post(s, "models/cancel", { modelId: m.id }); } await pause(40); }
  await done; const n = seen.map((x) => x[1]);
  return { status: over.status, cancelled: over.json?.cancelled, reason: over.json?.reason, detail: over.json?.detail, state: (await state(s, m)).state, first: n.find((x) => x > 0) ?? 0, steps: new Set(n).size, rising: n.every((x, i) => !i || x >= n[i - 1]), last: n.at(-1), verifying: seen.some((x) => x[0] === "verifying"), ms: Date.now() - t };
};
const short = ({ ms, steps, first, last, verifying, ...r }) => r, line = (n, r) => console.log(`  ${n.padEnd(5)} ${JSON.stringify(r)}`);
if (what === "fetch") for (const n of rest) {
  const m = find(n), run = async (name, f) => { const out = []; for (const [w, s, d] of sides) { const r = await f(s, d); line(w, r); out.push(short(r)); } told(`${n} ${name}`, ...out); };
  const parts = (d) => readdirSync(d + "/models").filter((x) => x.includes(".part")).map((x) => statSync(`${d}/models/${x}`).size);
  await run("cancelled", async (s, d) => { const r = await fetchOne(s, m, m.size * 0.2); await pause(300); return { ...r, kept: parts(d).length }; });
  await run("goes on", async (s, d) => { const had = parts(d)[0]; const r = await fetchOne(s, m); return { ...r, resumed: r.first >= had }; });
  await run("again", (s) => fetchOne(s, m));
  const sha = (d) => createHash("sha256").update(readFileSync(file(d, m))).digest("hex"); told(`${n} sum`, sha(speech[0]), sha(speech[1]));
  await run("removed", async (s, d) => ({ status: (await post(s, "models/remove", { modelId: m.id })).status, state: (await state(s, m)).state, left: readdirSync(d + "/models").filter((x) => !x.includes("silero")).length }));
}
if (what === "get") for (const n of rest) {
  const m = find(n), r = await fetchOne(B, m); line("blood", r); const f = file(speech[1], m); if (!f) { console.log("not here", n); bad++; continue; }
  const l = await post(O, "models/link", { path: f }); console.log("  orig ", l.status, (await state(O, m)).state);
}

// Sound as the web client sends it: 16-bit samples behind the options, or in pieces of 100 ms over the socket.
const options = (o) => ({ speechLanguage: "auto", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, speechSilenceFiltering: true, ...o });
const wav = (f) => { const b = readFileSync(f); return b.subarray(b.indexOf("data") + 8); };
const say = (pcm, o) => { const t = Buffer.from(JSON.stringify(options(o))), h = Buffer.alloc(4); h.writeUInt32LE((t.length + 0x80000000) >>> 0); return new Uint8Array(Buffer.concat([h, t, pcm])); };
const live = (s, pcm, o, gap = 0) => new Promise((ok) => { const ws = new WebSocket(s.base.replace("http", "ws") + "/ws/voice", { headers: { cookie: s.cookie } }), got = [], t = Date.now(); let at = 0, first;
  const next = () => { if (at < pcm.length) { ws.send(pcm.subarray(at, at + 3200)); at += 3200; } else if (at !== Infinity) { at = Infinity; ws.send('{"type":"finish"}'); } };
  ws.onopen = () => ws.send(JSON.stringify({ type: "start", options: options(o), audioEncoding: "pcm16" })); ws.onclose = (e) => ok({ got, end: [e.code, e.reason], ms: Date.now() - t, first });
  ws.onmessage = (e) => { const v = JSON.parse(e.data); if (v.type === "update" && v.text) first ??= Date.now() - t; got.push(v); if (v.type === "ready" || v.type === "update") gap ? setTimeout(next, gap) : next(); }; });
// The worker with the model: its memory in MB, 0 when there is none.
export const memory = (w) => { const top = readFileSync(`${labs}/${lab}/${w}.pid`, "utf8").trim(), rows = execFileSync("ps", ["-axo", "pid=,ppid=,command="], { maxBuffer: 1e8 }).toString().split("\n").map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean), kids = (p) => rows.filter((r) => r[2] === p).flatMap((r) => [r, ...kids(r[1])]);
  const k = kids(top).filter((r) => /__speech-worker hear|createSpeechAudio/.test(r[3])); return k.reduce((n, r) => { try { const t = execFileSync("footprint", ["-p", r[1]], { stdio: ["ignore", "pipe", "ignore"] }).toString().match(/Footprint: ([\d.]+) (KB|MB|GB)/); return n + Math.round(t[1] * { KB: 0.001, MB: 1, GB: 1024 }[t[2]]); } catch { return n; } }, 0); };
if (what === "hear") { const [dir, ...models] = rest, sounds = readdirSync(dir).filter((f) => f.endsWith(".wav")).sort((a, b) => statSync(`${dir}/${a}`).size - statSync(`${dir}/${b}`).size); for (const n of models) {
  const m = find(n), each = async (f) => { const out = []; for (const [w, s] of sides) out.push(await f(s, w)); return out; };
  console.log(`== ${m.id}`); told("select", ...(await each(async (s) => { const r = await post(s, "models/select", { modelId: m.id }); await post(s, "models/unload"); return r.status; })));
  told("prepare", ...(await each(async (s) => { const t = Date.now(), r = await slowly(s, "models/prepare", new Uint8Array()); console.log("  load ms", Date.now() - t); return r.status; })));
  const st = await each(async (s) => (await get(s, "status")).json); told("status", ...st); console.log("  memory MB", ...(await each((s, w) => memory(w))));
  for (const f of sounds) for (const o of f.startsWith("german") ? [{}, { speechLanguage: "de" }, ...(m.supportsTranslation ? [{ speechLanguage: "de", speechTranslateToEnglish: true }] : [])] : f === "mid.wav" ? [{}, { speechCustomWords: [{ term: "log-in page", aliases: ["login page"] }, { term: "Zed", aliases: [] }], speechHints: ["settings"] }, { speechCorrectionWord: "no wait" }, { speechRemoveFillerWords: false }, { speechSilenceFiltering: false }] : [{}]) {
    const pcm = wav(`${dir}/${f}`), name = f.replace(".wav", "") + Object.values(o).map((x) => " " + JSON.stringify(x)).join(""), took = [];
    told(`whole ${name}`, ...(await each(async (s) => { const t = Date.now(), r = await slowly(s, "transcribe", say(pcm, o)); took.push(Date.now() - t); return [r.status, r.json?.text ?? r.json]; })));
    const l = await each((s) => live(s, pcm, o)), brief = (x) => [x.end, x.got.length, createHash("md5").update(JSON.stringify(x.got)).digest("hex").slice(0, 8), x.got.filter((v) => v.text && v.type === "update").length, x.got.at(-1)?.text];
    told(`live  ${name}`, ...l.map(brief)); if (JSON.stringify(l[0].got) !== JSON.stringify(l[1].got)) { const i = l[0].got.findIndex((v, i) => JSON.stringify(v) !== JSON.stringify(l[1].got[i])); console.log("   from", i, JSON.stringify(l[0].got[i]), JSON.stringify(l[1].got[i])); }
    console.log("  ms whole", ...took, "live", ...l.map((x) => x.ms), "first words", ...l.map((x) => x.first));
  }
  console.log("  memory MB", ...(await each((s, w) => memory(w)))); await each((s) => post(s, "models/unload")); await pause(500); told("memory after unload", ...(await each((s, w) => memory(w))));
} }
const pick = async (n) => { const m = find(n); for (const [, s] of sides) { await post(s, "models/select", { modelId: m.id }); await slowly(s, "models/prepare", new Uint8Array()); } return m; };
const both = async (name, f) => { const out = []; for (const [w, s, d] of sides) out.push(await f(s, w, d)); told(name, ...out); };
if (what === "broken") for (const n of rest) { const m = find(n), keep = readFileSync(file(speech[1], m)), hurt = Buffer.from(keep); hurt[m.size >> 1] ^= 255; const named = file(speech[1], m).split("/").pop();
  const tell = (j) => j?.reason ?? j, write = async (s) => { const r = await post(s, "models/select", { modelId: m.id }); return [r.status, r.json?.reason, (await get(s, "status")).json.modelId === m.id, tell(await hear1(s))]; }, hear1 = async (s) => (await slowly(s, "transcribe", say(Buffer.alloc(32000), {}))).json, at = (d) => `${d}/models/${named}`, left = (d) => readdirSync(d + "/models").filter((x) => x.startsWith(named)).sort();
  const get1 = (s) => fetchOne(s, m).then((r) => ({ status: r.status, detail: r.detail, state: r.state }));
  for (const [, s] of sides) await post(s, "models/select", { modelId: m.id });
  const fresh = async (s, d, end, bytes) => { await post(s, "models/unload"); await post(s, "models/remove", { modelId: m.id }); if (bytes) writeFileSync(at(d) + end, bytes); };
  await both("damaged half", async (s, w, d) => { await fresh(s, d, ".part", hurt.subarray(0, m.size - 300000)); return [await get1(s), left(d)]; });
  await both("damaged whole", async (s, w, d) => { await fresh(s, d, ".part", hurt); return [await get1(s), left(d)]; });
  await both("goes on from there", async (s, w, d) => { const had = m.size - 3000000; await fresh(s, d, ".part", keep.subarray(0, had)); const r = await fetchOne(s, m); return [r.status, r.state, r.first >= had, left(d)]; });
  await both("too long", async (s, w, d) => { await fresh(s, d, ".part", Buffer.concat([keep, Buffer.from("x")])); const r = await fetchOne(s, m, 1); return [r.status, r.cancelled, r.first < m.size]; });
  await both("damaged in place", async (s, w, d) => { await fresh(s, d, "", hurt); const a = (await state(s, m)).state, b = await write(s), c = (await state(s, m)).state; return [a, b, c, left(d)]; });
  await both("cut in place", async (s, w, d) => { await fresh(s, d, "", keep.subarray(0, 1000000)); const a = (await state(s, m)).state, b = await write(s); return [a, b]; });
  await both("whole part", async (s, w, d) => { await fresh(s, d, ".part", keep); return [await get1(s), left(d), await write(s)]; });
}
if (what === "edge") { const [dir, n] = rest, m = await pick(n), short = wav(`${dir}/short.wav`), long = wav(`${dir}/long.wav`), brief = (r) => [r.status, r.json?.text ?? r.json?.reason ?? r.json?._tag ?? r.json], raw = (s, b, type = "application/octet-stream") => one(s, "POST", V + "transcribe", b, { "content-type": type }).then(brief);
  const floats = (...x) => { const t = Buffer.from(JSON.stringify(options({}))), h = Buffer.alloc(4); h.writeUInt32LE(t.length); return new Uint8Array(Buffer.concat([h, t, Buffer.from(new Float32Array(x).buffer)])); };
  for (const [k, b] of Object.entries({ "no sound": say(Buffer.alloc(0)), "one sample": say(Buffer.alloc(2)), "50 ms": say(short.subarray(16000, 17600)), "100 samples": say(short.subarray(16000, 16200)), "half a sample": say(Buffer.alloc(3)), "whole wav file as sound": say(readFileSync(`${dir}/short.wav`)), "wav file as body": new Uint8Array(readFileSync(`${dir}/short.wav`)), "not a number": floats(NaN, 0, 0), "too loud": floats(0, 1.5), "bad language": say(short, { speechLanguage: "x" }), "unknown language": say(short, { speechLanguage: "xx" }), "nothing at all": new Uint8Array() })) await both(k, (s) => raw(s, b));
  await both("wrong type", (s) => raw(s, say(short), "audio/wav"));
  await both("words", (s) => raw(s, say(short, { speechCustomWords: [{ term: "Dark Mode", aliases: ["dark moat"] }], speechHints: ["settings"] })));
  await both("two at once", async (s) => { const a = slowly(s, "transcribe", say(long)); await pause(150); const st = (await get(s, "status")).json, b = await raw(s, say(short)), l = await live(s, short), u = await post(s, "models/unload"), d = await post(s, "models/remove", { modelId: m.id }); return [st.state, st.modelLoadState, b, l.got.at(-1), l.end, u.status, u.json?.reason, d.status, d.json?.reason, createHash("md5").update((await a).json.text).digest("hex")]; });
  const free = async (s) => { const t = Date.now(); let r; while ((r = await raw(s, say(short)))[0] !== 200) { if (Date.now() - t > 20000) return "taken"; await pause(50); } console.log("  free again after ms", Date.now() - t); return [Date.now() - t < 6000, r]; };
  await both("leaves in the middle", async (s) => { const c = new AbortController(), gone = fetch(s.base + V + "transcribe", { method: "POST", headers: { cookie: s.cookie, "content-type": "application/octet-stream" }, body: say(long), signal: c.signal }).catch((e) => e.name); await pause(200); c.abort(); return [await gone, await free(s)]; });
  await both("socket closes in the middle", async (s) => { const ws = new WebSocket(s.base.replace("http", "ws") + "/ws/voice", { headers: { cookie: s.cookie } }); await new Promise((ok) => (ws.onopen = ok)); ws.send(JSON.stringify({ type: "start", options: options({}), audioEncoding: "pcm16" })); await new Promise((ok) => (ws.onmessage = ok)); for (let i = 0; i < 40; i++) ws.send(long.subarray(i * 3200, i * 3200 + 3200)); await pause(100); ws.close(); return free(s); });
}
if (what === "devices") { const [dir, n] = rest, m = await pick(n), mid = wav(`${dir}/mid.wav`), text = async (s) => { const t = Date.now(), r = await slowly(s, "transcribe", say(mid)); return [r.json?.text ?? r.json, Date.now() - t]; };
  for (const acceleration of ["cpu", 'gpu:["metal","MTL0"]', "auto"]) { await both(`set ${acceleration}`, async (s) => { const r = await post(s, "acceleration", { acceleration }); return [r.status, r.json]; }); const took = []; await both(`writes on ${acceleration}`, async (s, w) => { const [a] = await text(s), [b, ms] = await text(s); took.push(ms, memory(w)); return [a, a === b, (await get(s, "status")).json.benchmarkTier]; }); console.log("  ms, MB", ...took); }
  await both("put away at once", async (s, w) => { await post(s, "model-unload-timeout", { timeout: "immediately" }); const [a] = await text(s); await pause(2500); return [a, (await get(s, "status")).json.modelLoadState, memory(w)]; });
  await both("loaded ahead stays", async (s, w) => { await slowly(s, "models/prepare", new Uint8Array()); await pause(2500); return [(await get(s, "status")).json.modelLoadState, memory(w) > 0]; });
  for (const [, s] of sides) await post(s, "model-unload-timeout", { timeout: "min_15" });
}
if (what === "stop") { const [dir, n, socket] = rest; await pick(n); const long = wav(`${dir}/long.wav`); await both("stops while it writes", async (s, w) => { const pid = Number(readFileSync(`${labs}/${lab}/${w}.pid`, "utf8")), a = socket ? live(s, long, {}, 100).then((l) => ({ status: l.end, json: l.got.at(-1)?.type })) : slowly(s, "transcribe", say(Buffer.concat([long, long, long]))); await pause(socket ? 1500 : 400); const before = memory(w) > 0, workers = execFileSync("ps", ["-axo", "pid=,ppid="]).toString().split("\n").map((l) => l.trim().split(/\s+/)).filter((r) => r[1] === String(pid)).map((r) => Number(r[0])), t = Date.now(); process.kill(pid, "SIGTERM"); const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } }; while (alive(pid) && Date.now() - t < 25000) await pause(20); console.log("  gone after ms", Date.now() - t); const r = await a; await pause(300); console.log("  the client saw", JSON.stringify(r).slice(0, 200)); return [before, alive(pid), workers.filter(alive).length, r.status, r.json]; }); }
// The model must not be here; what is there of it stays for the next start.
if (what === "part") { const m = find(rest[0]); await both("stops while it downloads", async (s, w) => { const a = slowly(s, "models/download", { modelId: m.id }); while (((await state(s, m)).downloaded ?? 0) < 1e6) await pause(30); process.kill(Number(readFileSync(`${labs}/${lab}/${w}.pid`, "utf8")), "SIGTERM"); const r = await a; await pause(1000); const d = sides.find((x) => x[0] === w)[2] + "/models"; return [r.status, r.json, readdirSync(d).some((x) => x.endsWith(".part") && statSync(`${d}/${x}`).size >= 1e6)]; }); }
if (["part", "fetch", "get", "hear", "broken", "edge", "stop", "devices"].includes(what)) { console.log(bad ? `${bad} different` : "all the same"); process.exit(bad ? 1 : 0); }
