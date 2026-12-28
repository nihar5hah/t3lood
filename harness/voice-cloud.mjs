// Cloud speech: keys, catalogs, transcription, readings and OpenRouter sign-in. node harness/voice-cloud.mjs LAB [NAME-FILTER]
import { both, done, one, read, O, B } from "./voice.mjs";
import { isDeepStrictEqual } from "node:util";
const only = process.argv[3], V = "/api/voice/";
const post = (n, p, b, o) => both(n, "POST", V + p, b, o), get = (n, p, o) => both(n, "GET", V + p, undefined, o);
const all = ["openai", "xai", "openrouter", "elevenlabs"];
const key = (p, k) => Promise.all([O, B].map((s) => one(s, "POST", `${V}cloud/${p}/key`, { key: k })));
export const recording = (options, pcm, wide = true, extra = {}) => { const o = Buffer.from(JSON.stringify({ speechLanguage: "auto", speechTranslateToEnglish: false, speechCustomWords: [], speechRemoveFillerWords: true, ...options, ...extra })), h = Buffer.alloc(4); h.writeUInt32LE((o.length + (wide ? 0 : 0x80000000)) >>> 0); return new Uint8Array(Buffer.concat([h, o, pcm])); };
export const tone = (n, wide = true) => { const b = Buffer.alloc(n * (wide ? 4 : 2)); for (let i = 0; i < n; i++) { const x = Math.sin(i / 9) * 0.7; wide ? b.writeFloatLE(x, i * 4) : b.writeInt16LE(Math.round(x * 32767), i * 2); } return b; };
for (const p of all) await key(p, null);
await get("keys none", "cloud/keys");
await get("keys warm bad", "cloud/keys?warm=zz"); await get("keys warm", "cloud/keys?warm=openrouter");
for (const p of ["xai", "openrouter", "elevenlabs", "openai", "zz"]) await get("catalog none " + p, `synthesis/${p}/models`);
for (const p of [...all, "nope"]) await post("transcribe no key " + p, `cloud/${p}/transcribe`, recording({}, tone(800)));
for (const p of ["xai", "openrouter", "elevenlabs", "openai"]) await post("read no key " + p, `synthesis/${p}/stream`, { text: "hi", model: "", voice: "", speed: 1, language: "en" });
for (const [n, k] of Object.entries({ url: "https://x", ref: { provider: "one", reference: "op://a/b/c" }, space: "a b", empty: "", spaces: "   ", number: 4, long: "x".repeat(4097), pad: "  key-good ", missing: undefined, badref: { provider: "one" } })) await post("key " + n, "cloud/xai/key", { key: k });
await get("keys one", "cloud/keys"); await get("catalog pad", "synthesis/xai/models");
await post("key bad provider", "cloud/zz/key", { key: "k" }); await post("key not json", "cloud/xai/key", "{"); await post("key type", "cloud/xai/key", new Uint8Array([1]));
for (const k of ["key-401", "key-402", "key-403", "key-404", "key-429", "key-500", "key-html", "key-good"]) {
  for (const p of all) await key(p, k);
  for (const p of ["xai", "openrouter", "elevenlabs"]) {
    await get(`catalog ${k} ${p}`, `synthesis/${p}/models`);
    await post(`read ${k} ${p}`, `synthesis/${p}/stream`, { text: "hi", model: p === "openrouter" ? "a/first" : "", voice: "", speed: 1, language: "en" });
  }
  for (const p of all) await post(`transcribe ${k} ${p}`, `cloud/${p}/transcribe${p === "openrouter" ? "?model=x/y-z" : ""}`, recording({}, tone(1600)));
}
await get("models", "cloud/openrouter/models");
const words = [{ term: "T3 Code", aliases: ["tea three code"] }, { term: "a<b", aliases: [] }, { term: "one two three four five six", aliases: [] }];
for (const p of all) for (const [n, o] of Object.entries({ plain: {}, english: { speechLanguage: "en" }, odd: { speechLanguage: "xx" }, words: { speechCustomWords: words, speechHints: ["hint", "T3 Code"] }, keep: { speechRemoveFillerWords: false }, cue: { speechCorrectionWord: "uh" }, silence: { speechSilenceFiltering: false, speechLanguage: "de" } }))
  for (const wide of [true, false]) await post(`transcribe ${n} ${p} ${wide}`, `cloud/${p}/transcribe${p === "openrouter" ? "?model=openai/whisper-large-v3-turbo" : ""}`, recording(o, tone(1601, wide), wide));
for (const [n, m] of Object.entries({ none: "", short: "?model=a", auto: "?model=openrouter/auto", unlisted: "?model=a/bc", nitro: "?model=a/b:nitro" })) await post("model " + n, "cloud/openrouter/transcribe" + m, recording({}, tone(800)));
for (const [n, b] of Object.entries({ nothing: new Uint8Array(0), three: new Uint8Array(3), "no sound": recording({}, Buffer.alloc(0)), "odd wide": recording({}, Buffer.alloc(7)), "odd narrow": recording({}, Buffer.alloc(7), false), "bad options": recording({ speechLanguage: 4 }, tone(8)), "short language": recording({ speechLanguage: "e" }, tone(8)), "range": recording({}, Buffer.from(new Float32Array([2, NaN, -3]).buffer)), "twice": recording({ speechCustomWords: [{ term: "a", aliases: ["A"] }] }, tone(8)), "many hints": recording({ speechHints: Array(9).fill("x") }, tone(8)) })) { await post("audio " + n, "cloud/openai/transcribe", b); }
await post("audio json", "cloud/openai/transcribe", { a: 1 });
// Readings: the sound and its timings must be the same to the byte.
const long = "The quick brown fox jumps over the lazy dog. It was a fine day, wasn't it? ".repeat(30);
for (const p of ["xai", "elevenlabs"]) { await read("read short " + p, p, { text: "Hello there, world 😀 again." }); await read("read long " + p, p, { text: long }); await read("read from " + p, p, { text: "Hello there, my dear world. And more.", from: 13 }); await read("read from far " + p, p, { text: "Hello there", from: 900 }, 100); }
for (const m of ["a/first", "b/none", "x/stereo", "x/odd", ""]) await read("read model " + m, "openrouter", { text: "Hello there, world.", model: m });
await read("read voice", "openrouter", { text: "Hello there, world.", model: "a/first", voice: "zed" });
if (!only || "read slowly".includes(only)) {
  const early = await Promise.all([O, B].map(async (s) => {
    const { json } = await one(s, "POST", `${V}synthesis/xai/stream`, { text: "Slowly now.", model: "", voice: "", speed: 1, language: "en" }), t = Date.now(), r = await fetch(`${s.base}${V}synthesis/audio?token=${json.token}`), b = r.body.getReader();
    const at = []; for (let n = 0; ; ) { const { done, value } = await b.read(); if (done) return { first: at[0] < 1500, half: at.find((x) => x < 1500) !== undefined, n, last: Date.now() - t > 2000 }; n += value.length; at.push(Date.now() - t); }
  }));
  console.log(`${isDeepStrictEqual(...early) ? "same" : "DIFF"} read slowly ${JSON.stringify(early)}`);
}
await read("read blank", "xai", { text: "  \n " });
const req = { text: "hi", model: "", voice: "", speed: 1, language: "en" };
for (const [n, o] of Object.entries({ "no text": { text: "" }, long: { text: "x".repeat(32001) }, fast: { speed: 1.6 }, slow: { speed: 0.69 }, language: { language: "e" }, from: { from: -1 }, half: { from: 1.5 }, model: { model: "x".repeat(161) }, "from null": { from: null } })) await post("read bad " + n, "synthesis/xai/stream", { ...req, ...o });
await get("audio none", "synthesis/audio"); await get("audio unknown", "synthesis/audio?token=x"); await post("timings unknown", "synthesis/timings", { token: "x", after: 3, levelsAfter: 1 }); await post("timings bad", "synthesis/timings", { token: "x", after: -1 });
// OpenRouter sign-in.
for (const [n, u] of Object.entries({ null: null, https: "https://a.example/api/voice/cloud/openrouter/callback", local: "http://localhost:3773/api/voice/cloud/openrouter/callback", query: "https://a.example/api/voice/cloud/openrouter/callback?x=1&y=ü#z", http: "http://a.example/api/voice/cloud/openrouter/callback", ip: "http://127.0.0.1/api/voice/cloud/openrouter/callback", path: "https://a.example/other", capitals: "https://a.example/API/voice/cloud/openrouter/callback", user: "https://u:p@a.example/api/voice/cloud/openrouter/callback", bad: "nope", long: "https://a.example/" + "x".repeat(2048), empty: "" })) await post("sign-in " + n, "cloud/openrouter/sign-in", { callbackUrl: u });
await post("sign-in missing", "cloud/openrouter/sign-in", {});
const start = () => Promise.all([O, B].map((s) => one(s, "POST", V + "cloud/openrouter/sign-in", { callbackUrl: null }).then((r) => r.json.state)));
const each = async (name, f) => { if (only && !name.includes(only)) return; const states = await start(); const [x, y] = await Promise.all([O, B].map((s, i) => f(s, states[i]))); console.log(isDeepStrictEqual(x, y) ? `same ${name}` : `DIFF ${name}\n  ${JSON.stringify(x)}\n  ${JSON.stringify(y)}`); };
const st = (s, state) => one(s, "POST", V + "cloud/openrouter/sign-in/status", { state });
for (const code of ["good-code", "  good-code ", "bad", "weird", "down"]) {
  await each("code " + code, async (s, state) => { await one(s, "POST", V + "cloud/openrouter/key", { key: null }); return [await st(s, state), await one(s, "POST", V + "cloud/openrouter/sign-in/code", { state, code }), await st(s, state), await one(s, "POST", V + "cloud/openrouter/sign-in/code", { state, code }), await st(s, state), await one(s, "GET", V + "cloud/keys")]; });
  await each("callback " + code, async (s, state) => { const r = await fetch(`${s.base}${V}cloud/openrouter/callback?state=${state}&code=${encodeURIComponent(code)}`); return [r.status, ["content-type", "cache-control", "referrer-policy", "x-content-type-options", "content-security-policy"].map((h) => r.headers.get(h)), await r.text(), await st(s, state)]; });
}
await each("flood", async (s, state) => { for (let i = 0; i < 15; i++) await one(s, "POST", V + "cloud/openrouter/sign-in", { callbackUrl: null }); const a = await st(s, state); await one(s, "POST", V + "cloud/openrouter/sign-in", { callbackUrl: null }); return [a, await st(s, state)]; });
// Three answers at once use the code once.
await each("code thrice", async (s, state) => (await Promise.all([1, 2, 3].map(() => one(s, "POST", V + "cloud/openrouter/sign-in/code", { state, code: "good-code" })))).map((r) => r.status).sort());
for (const q of ["", "?state=x", "?state=x&code=y"]) await get("callback" + q, "cloud/openrouter/callback" + q);
await post("status unknown", "cloud/openrouter/sign-in/status", { state: "x" }); await post("status long", "cloud/openrouter/sign-in/status", { state: "x".repeat(129) }); await post("code empty", "cloud/openrouter/sign-in/code", { state: "x", code: "  " }); await post("code long", "cloud/openrouter/sign-in/code", { state: "x", code: "y".repeat(4097) });
// Spoken maths.
const tex = ["E = mc^2", "\\frac{a}{b}", "\\int_0^1 x\\,dx", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "\\oops{", "x", "", "\\sum_{i=1}^n i^2", "a \\le b", "\\text{if } x"];
for (const language of ["en", "de", "fr-CA", "zz", "EN-us", "e", "es"]) await post("math " + language, "synthesis/math", { language, formulas: tex.flatMap((t) => [{ tex: t, display: true }, { tex: t, display: false }]) });
await post("math none", "synthesis/math", { language: "en", formulas: [] }); await post("math bad", "synthesis/math", { language: "en", formulas: [{ tex: 4 }] });
for (const p of all) await key(p, null);
done();
