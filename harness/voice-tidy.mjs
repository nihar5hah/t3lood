// Clean-up of a transcript through a language model: what the model is asked, and what becomes of its answer. node harness/voice-tidy.mjs LAB [NAME-FILTER]
import { both, done, one, O, B } from "./voice.mjs";
import { connect, labs } from "./t3.mjs";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const lab = process.argv[2] ?? "voice", only = process.argv[3], bin = `${labs}/${lab}/bin/codex`, native = `${labs}/${lab}/native/`;
const before = readFileSync(bin), node = before.toString().match(/exec (\S+)/)[1];
writeFileSync(bin, `#!/bin/sh\nVOICE_BIN=${bin} exec ${node} ${new URL("./voice/codex.mjs", import.meta.url).pathname} "$@"\n`); chmodSync(bin, 0o755);
let same = 0, differ = 0;
const base = { transcript: "um hello world", draft: { text: "", selection: { start: 0, end: 0 } }, options: { speechCustomWords: [], speechPostProcessingPrompt: { mode: "default", customInstructions: "" } } };
const tidy = async (name, req, answer = { answer: " Hello, world. " }) => {
  if (only && !name.includes(only)) return;
  writeFileSync(native + "tidy.json", JSON.stringify(answer)); const asked = [], got = [];
  for (const s of [O, B]) { rmSync(native + "tidy.log", { force: true }); got.push(await one(s, "POST", "/api/voice/post-process", typeof req === "string" ? req : { ...base, ...req })); asked.push(existsSync(native + "tidy.log") ? readFileSync(native + "tidy.log", "utf8") : ""); }
  const [x, y] = got.map((g, i) => JSON.stringify([g.status, g.type, g.json, asked[i]], (k, v) => (k === "traceId" ? "T" : v)));
  if (x === y) return void (same++, process.env.SHOW && console.log(name, x)); differ++; let i = 0; while (x[i] === y[i]) i++; console.log(`DIFF ${name}\n  orig  ${x.slice(Math.max(0, i - 150), i + 250)}\n  blood ${y.slice(Math.max(0, i - 150), i + 250)}`);
};
const opt = (o) => ({ options: { ...base.options, ...o } }), own = (customInstructions, mode = "custom") => opt({ speechPostProcessingPrompt: { mode, customInstructions } });
await tidy("plain", {}); await tidy("blank", { transcript: " \n " }); await tidy("empty", { transcript: "" });
await tidy("own", own("  Shout. ")); await tidy("own blank", own("  ")); await tidy("own not used", own("Shout.", "default"));
await tidy("cue", opt({ speechCorrectionWord: ' "no" wait ' })); await tidy("cue blank", opt({ speechCorrectionWord: "  " }));
for (const [n, text, start, end] of [["cursor", "Hello 😀 there", 8, 8], ["selection", "Hello 😀 there", 6, 9], ["split pair", "Hello 😀 there", 7, 7], ["beyond", "abc", 50, 90], ["backwards", "abcdef", 4, 2]]) await tidy("draft " + n, { draft: { text, selection: { start, end } } });
const words = [{ term: "T3 Code", aliases: ["tea three code", "t3 coat"] }];
await tidy("words", opt({ speechCustomWords: words }), { answer: "Open tea three code, the T3 coat." });
for (const [n, a] of Object.entries({ "says nothing": { answer: "  " }, "no file": {}, "not json": { answer: "{", raw: true }, "other json": { answer: '{"x":1}', raw: true }, "number": { answer: '{"transcription":4}', raw: true }, fails: { code: 1, error: "bad luck" }, "fails with answer": { code: 2, answer: "Hi" }, "not signed in": { code: 1, error: "Not logged in. Please run codex login" } })) await tidy(n, {}, a);
for (const [n, r] of Object.entries({ "no draft": { draft: undefined }, "no options": { options: undefined }, "bad mode": own("x", "zz"), "long words": own("x".repeat(10001)), "no transcript": { transcript: undefined }, long: { transcript: "x".repeat(100001) }, negative: { draft: { text: "", selection: { start: -1, end: 0 } } }, half: { draft: { text: "ab", selection: { start: 0.5, end: 1 } } }, "long cue": opt({ speechCorrectionWord: "x".repeat(51) }), "not json at all": "{" })) await tidy("bad " + n, r);
const set = async (patch) => { for (const w of ["orig", "blood"]) { const c = await connect(lab, w); await c.call("server.updateSettings", { patch }); c.close(); } };
await set({ speechPostProcessingModelSelection: { instanceId: "codex", model: "gpt-5.5" } }); await tidy("chosen model", {});
await set({ speechPostProcessingModelSelection: { instanceId: "nope", model: "gpt-5.5" } }); await tidy("chosen gone", {});
await set({ speechPostProcessingModelSelection: null }); await tidy("chosen none", {});
writeFileSync(bin, before); console.log(`${same} same, ${differ} different`); process.exit(differ ? 1 : 0);
