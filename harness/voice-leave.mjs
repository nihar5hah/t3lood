// Clients that leave, services that fail in the middle of a long reading, and a Blood server that stops at work.
//   start both servers as for voice-hear.mjs; node harness/voice-leave.mjs LAB [stop]; with "stop" Blood is ended by SIGTERM: start it again after.
import { one, part, put, wipe, O, B } from "./voice.mjs";
import { labs } from "./t3.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const L = `${labs}/${process.argv[2] ?? "voice"}`, V = "/api/voice/", pause = (ms) => new Promise((ok) => setTimeout(ok, ms)), mode = (m) => writeFileSync(`${L}/native/mode`, m);
const options = { speechLanguage: "auto", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true }, second = Float32Array.from({ length: 16000 }, (_, i) => 0.4 * Math.sin(i / 7));
const say = () => { const o = Buffer.from(JSON.stringify(options)), h = Buffer.alloc(4); h.writeUInt32LE(o.length); return new Uint8Array(Buffer.concat([h, o, Buffer.from(second.buffer)])); };
const plain = part("HEARING").reduce((a, b) => (a.size < b.size ? a : b)), post = (s, p, b) => one(s, "POST", V + p, b);
let bad = 0;
const told = (name, x, y) => { const same = JSON.stringify(x) === JSON.stringify(y); if (!same) bad++; console.log(`${same ? "same" : "DIFF"} ${name} ${JSON.stringify(x)}${same ? "" : " " + JSON.stringify(y)}`); };
const each = async (name, f) => told(name, await f(O), await f(B));
wipe(); put(plain); put(part("SILENCE"));
for (const s of [O, B]) { await post(s, "acceleration", { acceleration: "auto" }); await post(s, "model-unload-timeout", { timeout: "min_15" }); await post(s, "models/select", { modelId: plain.id }); await post(s, "cloud/xai/key", { key: "key-good" }); await post(s, "cloud/elevenlabs/key", { key: "key-good" }); }
const live = async (s) => { const ws = new WebSocket(s.base.replace("http", "ws") + "/ws/voice", { headers: { cookie: s.cookie } }); await new Promise((ok) => (ws.onopen = ok)); ws.send(JSON.stringify({ type: "start", options })); await new Promise((ok) => (ws.onmessage = ok)); return ws; };
// The model is free again within three seconds, though what it was at would take fifteen.
const free = async (s) => { mode("max=30000"); const t = Date.now(); while ((await post(s, "transcribe", say())).status !== 200) { if (Date.now() - t > 14000) return "taken"; await pause(100); } return Date.now() - t < 3000 ? "free" : "late"; };
for (const slow of ["slowrun", "slowload"]) await each(`leaves during ${slow}`, async (s) => { mode(`max=30000 ${slow}=15000`); await post(s, "models/unload"); const c = new AbortController(), gone = fetch(s.base + V + "transcribe", { method: "POST", headers: { cookie: s.cookie, "content-type": "application/octet-stream" }, body: say(), signal: c.signal }).catch((e) => e.name); await pause(1500); c.abort(); return [await gone, await free(s)]; });
await each("socket closes at the end", async (s) => { mode("max=30000 slowrun=15000"); await post(s, "models/unload"); const ws = await live(s); ws.send(second); await pause(500); ws.send('{"type":"finish"}'); await pause(1000); ws.close(); return free(s); });
mode("max=30000");
// A piece that fails after the first was heard breaks the sound off; how much of the failing piece is still heard is not compared.
const hear = async (s, token) => { const r = await fetch(`${s.base}${V}synthesis/audio?token=${token}`); let n = 0; try { for await (const b of r.body) n += b.length; return [n > 380000, "whole"]; } catch { return [n > 380000, "cut"]; } };
// The original's first reading loads its encoder, and until then a second piece that fails is a refusal. So one goes ahead.
for (const s of [O, B]) await hear(s, (await post(s, "synthesis/xai/stream", { text: "Hello.", model: "", voice: "", speed: 1, language: "en" })).json.token);
for (const p of ["xai", "elevenlabs"]) for (const goes of ["WRONG", "OFF"]) await each(`${p} goes ${goes}`, async (s) => { const r = await post(s, `synthesis/${p}/stream`, { text: "The quick brown fox jumps over the lazy dog. ".repeat(25) + "It GOES-" + goes, model: "", voice: "", speed: 1, language: "en" }); return r.status === 200 ? [await hear(s, r.json.token), await hear(s, r.json.token)] : r.status; });
if (process.argv[3] === "stop") {
  mode("max=30000 slowrun=20000"); const write = post(B, "transcribe", say()).catch((e) => e.message), r = await post(B, "synthesis/xai/stream", { text: "Slowly now.", model: "", voice: "", speed: 1, language: "en" }), sound = hear(B, r.json.token); await pause(1000);
  const pid = Number(readFileSync(`${L}/blood.pid`, "utf8")), kids = () => execFileSync("ps", ["-axo", "pid,command"]).toString().split("\n").filter((x) => x.includes(new URL("../build/t3b", import.meta.url).pathname + " __speech-worker")).length, before = kids(), t = Date.now();
  process.kill(pid, "SIGTERM"); while (Date.now() - t < 20000) { try { process.kill(pid, 0); } catch { break; } await pause(50); }
  const took = Date.now() - t; await write; await pause(500); told("stops at work", [true, true, 0, "cut"], [before > 0, took < 5000, kids(), (await sound)[1]]); mode("max=30000");
}
else for (const s of [O, B]) for (const p of ["xai", "elevenlabs"]) await post(s, `cloud/${p}/key`, { key: null });
wipe(); console.log(bad ? `${bad} different` : "all the same"); process.exit(bad ? 1 : 0);
