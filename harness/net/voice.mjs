// Made-up speech services: OpenAI, xAI, OpenRouter, ElevenLabs and Hugging Face. The API key decides the outcome:
//   key-good works; key-401/key-402/key-403/key-404/key-429/key-500 answer that status; key-html answers with text that is not JSON; key-stall sends half.
// GET /_seen/requests on openrouter.ai is not a thing: what was asked is in net.SIDE.jsonl.
const tone = (rate, seconds, hz = 220) => { const n = Math.floor(rate * seconds), b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 9000 * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * i) / rate))), i * 2); return b; };
// Silent MP3 frames, MPEG-1 layer III, 44.1 kHz, 64 kb/s, mono.
const frames = (n) => { const f = Buffer.alloc(208); f[0] = 0xff; f[1] = 0xfb; f[2] = 0x50; f[3] = 0xc4; return Buffer.concat(Array.from({ length: n }, () => f)); };
const voices = ["alloy", "nova"];
// Model files are zeros, so none ever passes its check. POST /_mode {mode, size: {filename: bytes}} on huggingface.co decides how they come:
//   404, 500, short (11 bytes), whole, cut (ends half way, then goes on from there), badrange, moved (302 to another host), slow, reset, stuck.
function model(q, state) {
  if (q.path === "/_mode") { Object.assign(state, q.json(), { asked: {} }); return { body: {} }; }
  const size = state.size?.[q.path.split("/").pop()] ?? 1241056, from = Number(/bytes=(\d+)-/.exec(q.headers.range ?? "")?.[1] ?? 0), mode = state.mode ?? "short", file = q.path.split("/").pop(), n = ((state.asked ??= {})[file] ??= 0); state.asked[file]++;
  const head = { "content-type": "application/octet-stream", "content-length": size - from, ...(from ? { "content-range": `bytes ${mode === "badrange" ? from + 1 : from}-${size - 1}/${size}` } : {}) }, status = from ? 206 : 200;
  if (/^\d+$/.test(mode)) return { status: Number(mode), body: "no" };
  if (mode === "short") return { headers: head && { "content-type": "application/octet-stream" }, body: Buffer.from("not a model") };
  if (mode === "moved" && q.host !== "cdn.huggingface.co") return { status: 302, headers: { location: `https://cdn.huggingface.co${q.path}?signed=1` }, body: "" };
  if (mode === "reset") return { stream: (s) => s.destroy() };
  if (mode === "stuck") return { stream: (s) => { s.writeHead(status, head); s.write(Buffer.alloc(1000)); } };
  if ((mode === "cut" || mode === "badrange") && n === 0) return { stream: (s) => { s.writeHead(status, head); s.write(Buffer.alloc(size >> 1), () => setTimeout(() => s.destroy(), 200)); } };
  if (mode === "slow") return { stream: (s) => { s.writeHead(status, head); let left = size - from; const t = setInterval(() => { const k = Math.min(left, Math.ceil(size / 20)); s.write(Buffer.alloc(k)); if ((left -= k) <= 0) { clearInterval(t); s.end(); } }, 100); s.on("close", () => clearInterval(t)); } };
  return { status, headers: head, body: Buffer.alloc(size - from) };
}
export default {
  hosts: ["api.openai.com", "api.x.ai", "openrouter.ai", "api.elevenlabs.io", "huggingface.co", "cdn.huggingface.co", "github.com"],
  handle(q, state) {
    const key = q.headers["xi-api-key"] ?? (q.headers.authorization ?? "").replace(/^Bearer /, "");
    const status = /^key-(\d+)$/.exec(key)?.[1];
    const open = q.host === "openrouter.ai" && (q.path === "/api/v1/models" || q.path === "/api/v1/auth/keys");
    if (/huggingface\.co$/.test(q.host) || (q.host === "github.com" && /\/audio\.cpp\/|\/hex\//.test(q.path))) return model(q, state);
    if (!open && status) return { status: Number(status), body: { error: { message: "refused " + status } } };
    if (!open && key === "key-html") return { body: "<html>busy</html>" };
    if (!open && key !== "key-good" && key !== "sk-or-lab") return { status: 401, body: { error: { message: "bad key" } } };
    if (/\/(transcriptions|stt|speech-to-text)$/.test(q.path)) return { body: { text: `  um hello from ${q.host}, uh, tea three code  `, extra: 1 } };
    // A piece whose text says so fails, breaks off half way or never comes, so a long reading goes wrong after it began.
    const goes = /^\/v1\/(tts$|text-to-speech\/)/.test(q.path) && /GOES-(WRONG|OFF|QUIET)/.exec(q.json().text)?.[1];
    if (goes === "WRONG") return { status: 500, body: "" };
    if (goes) return { stream: (r) => { r.writeHead(200, { "content-type": "audio/pcm", "content-length": 96000 }); r.write(tone(24000, 1)); if (goes === "OFF") setTimeout(() => r.destroy(), 200); } };
    if (q.path === "/v1/tts/voices") return { body: { voices: [{ voice_id: "eve", name: "Eve" }, { voice_id: "ara" }] } };
    // Two seconds of sound at once, then the rest much later: what is there must be heard before the end.
    if (q.path === "/v1/tts" && q.json().text.startsWith("Slowly")) return { stream: (r) => { r.writeHead(200, { "content-type": "audio/pcm" }); r.write(tone(24000, 2)); setTimeout(() => r.end(tone(24000, 1)), 2500); } };
    if (q.path === "/v1/tts") return { headers: { "content-type": "audio/pcm" }, body: tone(24000, Math.max(0.2, q.json().text.length / 15)) };
    if (q.path === "/api/v1/auth/keys") {
      const { code } = q.json();
      return code === "good-code" ? { body: { key: "sk-or-lab", user_id: "u" } } : code === "weird" ? { body: { nokey: 1 } } : code === "down" ? { status: 503, body: "" } : { status: 403, body: { error: { code: 403 } } };
    }
    if (q.path === "/api/v1/models" && q.query.get("output_modalities") === "transcription") return { body: { data: [{ id: "openai/whisper-large-v3-turbo", name: " Whisper Turbo " }, { id: "openrouter/auto" }, { id: "x/y-z" }, { id: "bad id", name: "no" }] } };
    if (q.path === "/api/v1/models") return { body: { data: [{ id: "a/first", name: "First", supported_voices: ["v1", "v2"] }, { id: "qwen/qwen-audio-3.0-tts-flash", supported_voices: voices }, { id: "b/none", name: "", supported_voices: null }] } };
    if (q.path === "/api/v1/audio/speech") {
      const { input, model } = q.json();
      if (model === "b/none") return { headers: { "content-type": "audio/mpeg" }, body: frames(40) };
      if (model === "x/stereo") return { headers: { "content-type": "audio/L16; rate=48000; channels=2" }, body: tone(48000, 1) };
      if (model === "x/odd") return { headers: { "content-type": "audio/pcm;rate=11111" }, body: tone(11111, 1) };
      return { headers: { "content-type": "audio/pcm;rate=16000" }, body: tone(16000, Math.max(0.2, input.length / 15)) };
    }
    if (q.path === "/v1/models") return { body: [{ model_id: "eleven_multilingual_v2", name: "Multilingual v2", can_do_text_to_speech: true }, { model_id: "scribe", can_do_text_to_speech: false }, { model_id: "eleven_v4" }] };
    if (q.path === "/v2/voices") return { body: { voices: [{ voice_id: "JBFq", name: "George" }, { voice_id: "XYZ", name: "Zed" }] } };
    if (/^\/v1\/text-to-speech\//.test(q.path)) {
      const text = q.json().text, chars = [...text], per = 0.06, lines = [];
      for (let i = 0; i < chars.length; i += 25) {
        const c = chars.slice(i, i + 25);
        lines.push(JSON.stringify({ audio_base64: frames(Math.ceil((c.length * per * 44100) / 1152)).toString("base64"), alignment: { characters: c, character_start_times_seconds: c.map((_, k) => +((i + k) * per).toFixed(3)), character_end_times_seconds: c.map((_, k) => +((i + k + 1) * per).toFixed(3)) }, normalized_alignment: null }));
      }
      lines.push(JSON.stringify({ audio_base64: null, alignment: null }));
      return { body: lines.join("\n") + "\n" };
    }
  },
};
