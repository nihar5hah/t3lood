// Compares /api/voice answers of a lab's two servers. node harness/voice-cloud.mjs LAB [NAME-FILTER], and so on
import { session, labs } from "./t3.mjs";
import { closeSync, ftruncateSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
const lab = process.argv[2] ?? "voice", only = process.argv[3], O = await session(lab, "orig"), B = await session(lab, "blood");
const clean = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === "traceId" ? "T" : k === "state" && typeof x === "string" && x.length > 20 ? "S" : k === "token" ? "K" : k === "authorizationUrl" ? x.replace(/(state|code_challenge)=[^&]*/g, "$1=*").replace(/%3F?state%3D[\w-]+/g, "*").replace(/1486[23]/g, "PORT") : x)));
export async function one(s, method, path, body, headers = {}) {
  const raw = body instanceof Uint8Array, r = await fetch(s.base + path, { method, headers: { cookie: s.cookie, ...(body === undefined ? {} : { "content-type": raw ? "application/octet-stream" : "application/json" }), ...headers }, body: body === undefined ? undefined : raw || typeof body === "string" ? body : JSON.stringify(body), signal: AbortSignal.timeout(40000) });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), json };
}
// Made-up model files that both servers take for checked ones: full size, no content.
export const speech = ["orig", "blood"].map((x) => `${labs}/${lab}/${x}/userdata/speech`);
export const put = (m) => { for (const d of speech) { mkdirSync(d + "/models", { recursive: true }); const f = `${d}/models/${m.filename.split("/").pop()}`, h = openSync(f, "w"); ftruncateSync(h, m.size); closeSync(h); const s = statSync(f, { bigint: true }); writeFileSync(f + ".verified", `${m.sha256}:${s.size}:${s.mtimeNs / 1000000n}:${s.dev}:${s.ino}`); } };
export const wipe = () => { for (const d of speech) rmSync(d, { recursive: true, force: true }); };
export const part = (n) => JSON.parse(readFileSync(new URL("../src/voice_catalog.blood", import.meta.url), "utf8").match(new RegExp(`${n}: str = r#"(.*)"#`))[1]);
let good = 0, bad = 0;
export async function both(name, method, path, body, opt = {}) {
  if (only && !name.includes(only)) return [];
  const [a, b] = await Promise.all([one(O, method, path, body, opt.headers), one(B, method, path, body, opt.headers)]);
  const x = clean(a), y = clean(b);
  if (isDeepStrictEqual(x, y) && JSON.stringify(x) === JSON.stringify(y)) good++; else { bad++; const [s, t] = [JSON.stringify(x), JSON.stringify(y)]; let i = 0; while (i < s.length && s[i] === t[i]) i++; console.log(`DIFF ${name}\n  orig  ${s.slice(Math.max(0, i - 80), i + 200)}\n  blood ${t.slice(Math.max(0, i - 80), i + 200)}`); }
  return [a, b];
}
// Readings: the sound and its timings must be the same to the byte.
export const poll = async (s, token, levels) => { const words = [], lv = []; let r; do { r = (await one(s, "POST", "/api/voice/synthesis/timings", { token, after: words.length, ...(levels ? { levelsAfter: lv.length } : {}) })).json; words.push(...r.words); lv.push(...(r.levels ?? [])); } while (!r.done); return { words, lv, seconds: r.durationSeconds, keys: Object.keys(r) }; };
export const read = async (name, provider, req, at) => {
  if (only && !name.includes(only)) return;
  const got = await Promise.all([O, B].map(async (s) => {
    const r = await one(s, "POST", `/api/voice/synthesis/${provider}/stream`, { model: "", voice: "", speed: 1, language: "en", ...req });
    if (r.status !== 200) return { r };
    const hear = (q) => fetch(`${s.base}/api/voice/synthesis/audio?token=${r.json.token}${q}`).then(async (x) => ({ status: x.status, type: x.headers.get("content-type"), cache: x.headers.get("cache-control"), body: Buffer.from(await x.arrayBuffer()).toString("base64") })).catch(() => ({ body: "cut" }));
    const [a, t] = await Promise.all([hear(""), poll(s, r.json.token, true)]), again = await hear(`&at=${at ?? 0.5}`);
    const late = await one(s, "POST", "/api/voice/synthesis/timings", { token: r.json.token, after: 2 });
    return { a, t, again, late };
  }));
  // How the sound was cut on its way decides where the windows of loudness begin, so only their number is compared.
  const [x, y] = got; if (provider !== "local") for (const g of got) if (g.t) g.t.lv = g.t.lv.length >> 3;
  const same = isDeepStrictEqual(x, y); same ? good++ : bad++;
  console.log(`${same ? "same" : "DIFF"} ${name}: ${x.a?.body.length} ${y.a?.body.length} bytes, ${x.t?.words.length} ${y.t?.words.length} words, ${x.t?.lv.length ?? x.t?.lv} ${y.t?.lv.length ?? y.t?.lv} levels, ${x.t?.seconds} ${y.t?.seconds} s`);
  if (!same) for (const k of ["r", "a", "t", "again", "late"]) if (!isDeepStrictEqual(x[k], y[k])) { const [p, q] = [JSON.stringify(x[k]) ?? "none", JSON.stringify(y[k]) ?? "none"]; let i = 0; while (p[i] === q[i] && i < p.length) i++; console.log(`  ${k} at ${i}: ${p.slice(Math.max(0, i - 60), i + 120)}\n  ${k} at ${i}: ${q.slice(Math.max(0, i - 60), i + 120)}`); }
};
export const done = () => { console.log(`${good} same, ${bad} different`); process.exit(bad ? 1 : 0); };
export { O, B };
