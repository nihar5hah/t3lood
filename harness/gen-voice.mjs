// Writes src/voice_catalog.blood from the original's speech catalogs: node harness/gen-voice.mjs
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const R = readFileSync(new URL("./lab.env", import.meta.url), "utf8").match(/^W=(.*)$/m)[1] + "/ref/t3code/", S = R + "apps/server/src/speech/";
const read = (f) => readFileSync(f, "utf8"), body = (t) => stripTypeScriptTypes(t.replace(/^import[^;]*;$/gm, "").replace(/^export \{[^}]*\}[^;]*;$/gm, "").replace(/^export /gm, ""));
const catalog = JSON.parse(read(S + "catalog.json"));
const { SPEECH_MODELS } = new Function("catalog", body(read(S + "model.ts")) + "\nreturn { SPEECH_MODELS };")(catalog);
const { AUDIO_CPP_VERSION, AUDIO_CPP_ESPEAK_DATA, RUNTIMES } = new Function(body(read(R + "packages/audio-cpp/src/runtime.ts")) + "\nreturn { AUDIO_CPP_VERSION, AUDIO_CPP_ESPEAK_DATA, RUNTIMES };")();
const local = read(S + "LocalSpeechSynthesis.ts");
const piece = local.slice(local.indexOf("type LocalModel = {"), local.indexOf("const modelFiles ="));
const { LOCAL_SYNTHESIS_MODELS } = new Function("AUDIO_CPP_VERSION", "AUDIO_CPP_ESPEAK_DATA", "supertonicText", body(piece) + "\nreturn { LOCAL_SYNTHESIS_MODELS };")(AUDIO_CPP_VERSION, AUDIO_CPP_ESPEAK_DATA, true);
const aligner = new Function(body(local.slice(local.indexOf("const SPEECH_ALIGNER_FILE"), local.indexOf("/** Picks the language a model"))) + "\nreturn SPEECH_ALIGNER_FILE;")();
const silero = new Function(body(read(S + "silero.ts")) + "\nreturn SILERO_VAD;")();
const text = (v) => { const s = JSON.stringify(v); if (s.includes('"#')) throw new Error("raw string"); return `r#"${s}"#`; };
writeFileSync(new URL("../src/voice_catalog.blood", import.meta.url), `/// The speech models this server knows, with the files to fetch for them. Written by harness/gen-voice.mjs.
namespace t3.voice_catalog

/// Models that write down speech.
pub const HEARING: str = ${text(SPEECH_MODELS.map(({ license: _, benchmark: b, ...m }) => ({ ...m, ...(b && { benchmark: { accuracy: b.accuracy, secondsPer30s: b.secondsPer30s.accelerated, ...(b.secondsPer30s.cpu !== undefined ? { cpuSecondsPer30s: b.secondsPer30s.cpu } : {}) } }) })))}

/// Models that speak.
pub const SPEAKING: str = ${text(LOCAL_SYNTHESIS_MODELS)}

/// The library the speaking models run on, by platform.
pub const RUNTIMES: str = ${text(Object.fromEntries(Object.entries(RUNTIMES).map(([k, r]) => [k, { id: "pingdotgg/audio.cpp", revision: AUDIO_CPP_VERSION, ...r }])))}

/// The model that tells speech from silence, and the one that times words.
pub const SILENCE: str = ${text(silero)}
pub const TIMING: str = ${text(aligner)}
`);

// The text half of the cleanup tagger, one scope for its modules, without types, comments and indents.
const clean = ["text", "atoms", "bpe", "crf", "itnCode", "itn", "safety", "clock", "decode"].map((n) => {
  const t = body(read(`${S}cleanup/${n}.ts`)).replace(/^\s*(\/\/.*|\/\*\*[\s\S]*?\*\/)$/gm, "").replace(/^\s+/gm, "").replace(/ {2,}/g, " ");
  return n === "clock" ? t.replace(/\bamount\b(?= = |\()/g, "clockAmount") : t;
}).join("");
new Function(clean);
if (/"###|\0/.test(clean)) throw new Error("raw string");
writeFileSync(new URL("../src/voice_tagger_js.blood", import.meta.url), `/// How the cleanup tagger cuts text into words and tokens, and what it makes of the model's scores: the
/// original's own functions, which lean on JavaScript's Unicode tables. Written by harness/gen-voice.mjs.
namespace t3.voice_tagger_js

pub const TEXT: str = r###"${clean}"###
`);
