// Asks a lab's Blood server everything that only reads, with odd texts, and fails when it dies: node harness/crash.mjs LAB [SECONDS] [SEED] [all]
// "all" also changes things, all but what starts programs of this Mac, signs in, installs or ends a process.
// One slip in one request (a letter cut in half, a nest without end) would end the server for everybody.
import { connect, labs } from "./t3.mjs"; import { methods, wrong } from "./valid.mjs"; import { writeFileSync, mkdirSync } from "node:fs";
const [lab, seconds = "60", from = "1", all] = process.argv.slice(2), proj = `${labs}/${lab}/proj`;
let seed = Number(from); const rnd = (n) => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n); }, pick = (l) => l[rnd(l.length)];
const reads = [...methods.keys()].filter((m) => all ? !/openInEditor|signalProcess|LocalServer|update(Provider|Server)|commitDesktop|nstall|auth\.|signIn|connect|logout|prepareAcp|AcpRegistryUrl|prepareTriage|terminal\.(open|write)|pairLink|uploadFeedback|device\.easAccount/i.test(m) : /\.(get|list|search|read|browse|resolve|scan|summar|detail|comments|templates|candidates|linkedThreads|counts|about|options|filter|names|stack|preview$|checks$|activity|artifacts|diffFile|filesViewed|changeB|threadComments|routing|reviewer|label|lookup|starred|toolInfo|servers|observe|status|thread(History|Item)|layoutCommands|taskFolder|subscribe)|^subscribe/.test(m) && !/signal|resolvePull/.test(m));
const odd = ["é", "日本語", "👨‍👩‍👧", "🇮🇳", "\u0000", "\ud800", "ÿ".repeat(300), "a".repeat(5000), "İ", "ß", "\u0301", "%", "%zz", "$(", "`", "\\", "\"", "'", "*", "**", "[", "(", "(?i)", "\\p{L}", ".", "^", "$", "{", "{a,b}", "!", "-", "--", "\n", "\r\n", "\t", " ", "0", "-1", "1e999", "NaN", "null", "2026-12-23T00:00:00.000Z", "<b>", "&amp;", "> ".repeat(3000), "- ".repeat(3000), "[".repeat(3000), "https://example.invalid/é?q=%", "acme/widgets", "main", "HEAD~1", "src/a.ts", "ü/ß.txt", "type:ts", "*.ts", "a.b.c", "x".repeat(255)];
try { mkdirSync(`${proj}/ü`, { recursive: true }); writeFileSync(`${proj}/ü/ß.txt`, `ÄÖÜ ß İstanbul 日本語\n${"é".repeat(400)}\n${"> ".repeat(9000)}x\n\u{1F1EE}\u{1F1F3} end`); writeFileSync(`${proj}/ü/half.bin`, Buffer.from([0xc3, 0x28, 0xe6, 0x97, 10, 0xff, 0xfe, 65, 10])); writeFileSync(`${proj}/ü/deep.md`, `${"> ".repeat(9000)}é\n${"- ".repeat(9000)}\n${"[".repeat(9000)}\n${"*a ".repeat(5000)}`); } catch {} // An earlier run may have made folders of the files.
let ids = [], paths = [proj, `${proj}/ü`, "src/a.ts", "ü/ß.txt", "ü/half.bin", "ü/deep.md", "README.md", "src", ""];
const text = (name) => /cwd|root|workspace/i.test(name) && rnd(8) ? proj : /path/i.test(name) && rnd(4) ? pick(paths) : /id$|ids$/i.test(name) && rnd(4) && ids.length ? pick(ids) : rnd(3) ? pick(odd) : pick(odd) + pick(odd);
function value(ast, name = "", deep = 0) {
  if (!ast || deep > 8) return null; const t = ast._tag;
  if (rnd(60) === 0) return pick([null, 0, "", [], {}, "é", -1, 1e300, true]);
  if (ast.encoding && t !== "String" && t !== "Number") return value(ast.encoding[0].to, name, deep + 1);
  if (t === "String" || t === "TemplateLiteral") return text(name);
  if (t === "Number") return pick([0, 1, 2, 10, 100, 1000, -1, 1.5, 2 ** 31, 2 ** 53, 1e308]);
  if (t === "Boolean") return !!rnd(2); if (t === "Literal") return ast.literal; if (t === "Null") return null;
  if (t === "Union") return value(pick(ast.types), name, deep + 1); if (t === "Suspend") return value(ast.thunk(), name, deep + 1);
  if (t === "Arrays") return Array.from({ length: rnd(4) }, () => value(ast.rest?.[0] ?? ast.elements?.[0], name, deep + 1));
  if (t === "Objects") { const o = {}; for (const p of ast.propertySignatures) if (!p.type.context?.isOptional || rnd(2)) o[p.name] = value(p.type, String(p.name), deep + 1); return o; }
  if (t === "Declaration") return ast.typeParameters?.length ? value(ast.typeParameters[0], name, deep + 1) : text(name);
  return text(name);
}
let c = await connect(lab, "blood"); const shell = await new Promise((r) => { const s = c.stream("orchestration.subscribeShell", {}, (v) => { if (v.snapshot) { r(v.snapshot); s.stop(); } }); });
ids = [...shell.threads, ...shell.projects].map((x) => x.id); const until = Date.now() + seconds * 1000, count = {}; let sent = 0, last = [];
// The same over HTTP, signed in and not.
const doors = ["/", "/api/project-favicon?cwd=@", "/api/assets/@", "/api/assets/@/@", "/attachments/@", "/api/links/thread/@", "/api/hooks/@", "/api/device-hub/@?hostId=@", "/api/preview-stream/@", "/api/guest/@", "/api/voice/@", "/api/voice/speech?text=@", "/api/voice/post-process", "/api/voice/transcribe", "/oauth/authorize?client_id=@&redirect_uri=@&code_challenge=@&code_challenge_method=S256&response_type=code&scope=@&state=@", "/oauth/token", "/oauth/register", "/oauth/@", "/mcp", "/api/auth/browser-session", "/api/auth/pairing-token", "/api/auth/@", "/api/connect/@", "/api/t3-connect/health", "/api/t3-connect/@", "/api/observability/v1/traces", "/.well-known/@", "/ws/@", "/@"];
const knock = async () => { const path = pick(doors).replaceAll("@", () => { try { return encodeURIComponent(text("")).slice(0, 6000); } catch { return "%C3"; } }), post = rnd(2), keys = ["credential", "proof", "text", "grant_type", "code", "client_id", "client_name", "redirect_uris", "jsonrpc", "method", "params", "id", "relayUrl", "model", "provider", "scopes", "challenge"];
  const o = {}; for (let i = rnd(5); i > 0; i--) o[pick(keys)] = rnd(3) ? text("") : [text("")]; const body = rnd(3) ? JSON.stringify(o) : rnd(2) ? new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString() : text("");
  const r = await fetch(c.base + path, { method: post ? "POST" : "GET", redirect: "manual", signal: AbortSignal.timeout(3000), headers: { ...(rnd(2) ? { cookie: c.cookie } : {}), ...(post ? { "content-type": pick(["application/json", "application/x-www-form-urlencoded", "text/plain", "audio/wav"]) } : {}), ...(rnd(4) ? {} : { authorization: `Bearer ${encodeURIComponent(text("").toWellFormed()).slice(0, 500)}`, dpop: "a.b.c" }) }, body: post ? body : undefined }); await r.body?.cancel(); };
const alive = async () => { for (let i = 0; i < 5; i++) try { return (await fetch(`${c.base}/.well-known/t3/environment`, { signal: AbortSignal.timeout(8000) })).ok; } catch { await new Promise((r) => setTimeout(r, 500)); } return false; };
while (Date.now() < until) {
  if (c.ws.readyState !== 1) { if (!(await alive())) break; c = await connect(lab, "blood"); }
  last = Array.from({ length: 24 }, () => { const m = pick(reads); let p; for (let i = rnd(4) ? 40 : 1; i > 0; i--) { p = value(methods.get(m).payloadSchema.ast); if (!wrong(m, "payload", JSON.parse(JSON.stringify(p) ?? "null"))) break; } return [m, p]; });
  await Promise.all([1, 2, 3, 4].map(() => knock().catch(() => {}))); await Promise.all(last.map(async ([m, p]) => { const s = c.stream(m, p, () => {}); const x = await Promise.race([s.done, new Promise((r) => setTimeout(r, /subscribe|counts/.test(m) ? 300 : 3000))]); s.stop(); const k = (count[m] ??= [0, 0, 0]); k[x?._tag === "Success" ? 0 : x ? 1 : 2]++; sent++; }));
  if (!(await alive())) { console.log(`DEAD after ${sent}, seed ${from}; one of:\n${last.map((x) => JSON.stringify(x).slice(0, 400)).join("\n")}`); process.exit(1); }
}
if (!(await alive())) { console.log(`DEAD after ${sent}, seed ${from}; one of:\n${last.map((x) => JSON.stringify(x).slice(0, 400)).join("\n")}`); process.exit(1); }
console.log(Object.entries(count).map(([m, k]) => `${m} ${k.join("/")}`).join("\n")); console.log(`${sent} requests to ${reads.length} methods, still there`); process.exit(0);
