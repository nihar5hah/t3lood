// Every /api/voice path as sessions with few rights see it, without a sign-in, and by the wrong method. node harness/voice-scopes.mjs LAB
import { done, one, both, part, put, speech, wipe, O, B } from "./voice.mjs";
import { mkdirSync, openSync, ftruncateSync, closeSync, symlinkSync, statSync, writeFileSync, rmSync } from "node:fs";
const V = "/api/voice/", key = "synthesis/xai/", J = {};
const paths = [["GET", "synthesis/xai/models"], ["GET", "synthesis/zz/models"], ["GET", "cloud/keys"], ["GET", "cloud/openrouter/models"], ["GET", "status"], ["GET", "models"], ["GET", "models?benchmarks=1"], ["GET", "synthesis/local/models"], ["GET", "synthesis/audio?token=x"], ["GET", "nope"],
  ["POST", "synthesis/timings", { token: "x", after: 0 }], ["POST", "synthesis/math", { formulas: [], language: "en" }], ["POST", "synthesis/local/prepare", { model: "" }], ["POST", "synthesis/xai/stream", { text: "", model: "", voice: "", speed: 1, language: "en" }], ["POST", "synthesis/local/models/download", { modelId: "zz" }], ["POST", "synthesis/local/models/cancel", { modelId: "zz" }], ["POST", "synthesis/local/models/remove", { modelId: "zz" }], ["POST", "synthesis/local/models/link", { path: "/nope" }],
  ["POST", "models/link", { path: "/nope" }], ["POST", "models/prepare"], ["POST", "models/unload"], ["POST", "models/download", { modelId: "zz" }], ["POST", "models/select", { modelId: "zz" }], ["POST", "models/cancel", { modelId: "zz" }], ["POST", "models/remove", { modelId: "zz" }], ["POST", "acceleration", { acceleration: "auto" }], ["POST", "model-unload-timeout", { timeout: "min_15" }], ["POST", "cloud/xai/key", { key: null }], ["POST", "cloud/openrouter/sign-in/status", { state: "x" }], ["POST", "cloud/openrouter/sign-in/code", { state: "x", code: "y" }],
  ["POST", "transcribe", new Uint8Array(8)], ["POST", "cloud/xai/transcribe", new Uint8Array(8)], ["POST", "post-process", { transcript: "", draft: { text: "", selection: { start: 0, end: 0 } }, options: { speechCustomWords: [], speechPostProcessingPrompt: { mode: "default", customInstructions: "" } } }]];
const [oc, bc] = [O.cookie, B.cookie];
const narrow = async (s, cookie, scopes) => { s.cookie = cookie; const { json } = await one(s, "POST", "/api/auth/pairing-token", { scopes }); const r = await fetch(s.base + "/api/auth/browser-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: json.credential }) }); if (!r.ok) throw new Error(await r.text()); return r.headers.get("set-cookie").split(";")[0]; };
// A model that is linked from elsewhere shows where only to who may read files.
wipe(); const m = part("HEARING")[0], v = part("SPEAKING").at(-1);
for (const d of speech) for (const [f, x] of [[m, "far-hear"], [v.file, "far-speak"]]) { put(f); const file = `${d}/models/${f.filename.split("/").pop()}`, away = `/tmp/t3b-voice/${x}`; mkdirSync("/tmp/t3b-voice", { recursive: true }); const h = openSync(away, "w"); ftruncateSync(h, f.size); closeSync(h); rmSync(file); symlinkSync(away, file); }
for (const d of speech) for (const f of [m, v.file]) { const file = `${d}/models/${f.filename.split("/").pop()}`, s = statSync(file, { bigint: true }); writeFileSync(file + ".verified", `${f.sha256}:${s.size}:${s.mtimeNs / 1000000n}:${s.dev}:${s.ino}`); }
for (const scopes of [null, [], ["orchestration:read"], ["orchestration:operate"], ["settings:write"], ["settings:write", "filesystem:read"], ["orchestration:operate", "filesystem:read"], ["orchestration:operate", "settings:write", "filesystem:read"]]) {
  if (scopes === null) O.cookie = B.cookie = "";
  else if (scopes.length) { O.cookie = await narrow(O, oc, scopes); B.cookie = await narrow(B, bc, scopes); } else { O.cookie = oc; B.cookie = bc; }
  const who = scopes === null ? "nobody" : scopes.length ? scopes.join("+") : "all";
  for (const [method, p, body] of paths) {
    await both(`${who} ${method} ${p}`, method, V + p, body);
    if (scopes === null || !scopes.length) { await both(`${who} other method ${p}`, method === "GET" ? "POST" : "GET", V + p, method === "GET" ? {} : undefined); await both(`${who} PUT ${p}`, "PUT", V + p, {}); await both(`${who} trailing ${p}`, method, V + p + "/", body); if (method === "POST") { await both(`${who} empty ${p}`, method, V + p); await both(`${who} text ${p}`, method, V + p, body, { headers: { "content-type": "text/plain" } }); await both(`${who} broken ${p}`, method, V + p, "{"); } }
  }
}
O.cookie = oc; B.cookie = bc; wipe(); for (const x of ["far-hear", "far-speak"]) rmSync("/tmp/t3b-voice/" + x, { force: true }); done();
