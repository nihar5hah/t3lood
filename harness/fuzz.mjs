// Nonsense for a Blood lab from every side at once, to find what ends the server: a trap takes every running agent with it.
//   node harness/fuzz.mjs LAB PORT [SECONDS=600] [SEED=1] [PART...]
//   PART: rpc (every method, mutated from the original's own schemas)  http (routes, and bytes on the socket)
//         mcp (the agent tools)  agents (the stand-ins of agents.mjs, whose output is mutated on its way)
// T3_FUZZ_ONLY=REGEX keeps `rpc` to the methods that fit. A server that no longer answers is sampled to /tmp/t3b-LAB/hang-N.txt.
// The lab is made fresh, starts in a tighter sandbox than others (writes, programs and signals stay inside it, and no server of
// this machine but its own can be reached) and is down at the end. Prints each new way it died once, with what was sent last.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process"; import { randomUUID } from "node:crypto"; import http from "node:http"; import net from "node:net";
import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const self = fileURLToPath(import.meta.url), here = dirname(self);
let seed = Number(process.env.T3_FUZZ_SEED ?? 1) || 1;
const rnd = (n) => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % n; }, pick = (l) => l[rnd(l.length)];
const LETTERS = ["é", "日", "🙂", "\u212a", "\u0130", "ß", "\u0301", "\u200d", "\u2028", "\ufeff", "\u0000", "\n", "\r\n", "\t", " ", "\ud800", "\u001b[", "\u0007"];
const MARKS = ["", " ", "/", "..", "~", "-", "--", ":", ";", ",", ".", "\\", "\"", "'", "`", "```", "[", "]", "[[", "{", "}", "(", "<", ">", "</", "&#", "&#x110000;", "%", "%F0%9F", "@@ -9223372036854775807,1 +1 @@\n", "#", "|", "|-|", "*", "**", "_", "~~", "$", "${", "=", "!", "?", "data:", "://", "::"];
const NUMBERS = [0, -0, -1, 1, 0.5, -0.5, 255, 256, 65535, 65536, 2147483647, 4294967296, 9007199254740991, 9007199254740993, -9007199254740993, 9223372036854775807, 18446744073709551615, 1e300, -1e300, 1e-300];
const DATES = ["0000-01-01T00:00:00Z", "9999-12-31T23:59:59.999Z", "275760-09-13T00:00:00.000Z", "202é-01-01", "2026-02-30T25:61:61Z", "+275760-09-14", "1600-01-01"];
const text = () => { let s = ""; for (let n = rnd(6); n >= 0; n--) s += pick([() => pick(LETTERS), () => pick(MARKS), () => pick(["a", "Z9", "main", "text", "1", "2h"]), () => String(pick(NUMBERS)), () => pick(DATES)])(); return rnd(40) ? s : s.repeat(2000); };
const deep = (n) => { let v = pick([0, "é", null]); for (; n > 0; n--) v = rnd(2) ? [v] : { a: v }; return v; };
const junk = () => pick([() => null, () => true, () => false, () => pick(NUMBERS), () => pick(DATES), text, text, text, () => [], () => ({}), () => [text()], () => ({ [text()]: text() }), () => [null], () => deep(pick([3, 126, 127, 128, 129, 600]))])();
const spoiled = (s) => { const at = rnd(s.length + 1); return pick([() => s.slice(0, at), () => s.slice(at), () => s.slice(0, at) + pick(LETTERS) + s.slice(at), () => s.slice(0, at) + pick(MARKS) + s.slice(at), () => s + s, () => text(), () => pick(LETTERS) + s, () => s + pick(LETTERS)])(); };
/** `v` with one place in it changed. */
const mutate = (v) => {
  const at = []; const walk = (o) => { if (o && typeof o === "object") for (const k of Object.keys(o)) { at.push([o, k]); walk(o[k]); } }; const box = { v }; walk(box); const [o, k] = pick(at), x = o[k];
  if (typeof x === "string" && rnd(3)) o[k] = spoiled(x); else if (typeof x === "number" && rnd(3)) o[k] = pick([() => -x, () => x + 1, () => x * 1e9, () => x + 0.5, () => String(x), () => pick(NUMBERS)])();
  else if (rnd(4) === 0) { if (Array.isArray(o)) o.splice(k, 1); else delete o[k]; } else if (x && typeof x === "object" && rnd(3) === 0) { if (Array.isArray(x)) for (let n = rnd(4); n >= 0; n--) x.push(x[0] ?? junk()); else x[text()] = junk(); } else o[k] = junk();
  return box.v;
};
if (process.env.T3_FUZZ_RATE && process.argv[1] !== self) {
  // Loaded into a stand-in: some of what it writes is not what it meant.
  seed = (process.pid * 2654435761 ^ Date.now()) | 1; const rate = Number(process.env.T3_FUZZ_RATE);
  const bent = (chunk) => {
    if (typeof chunk !== "string" && !Buffer.isBuffer(chunk)) return chunk;
    return String(chunk).split("\n").map((l) => {
      const m = l.match(/^(data: ?)?([[{].*)$/); if (!m || rnd(1000) >= rate) return l;
      if (rnd(12) === 0) return spoiled(l).replace(/\n/g, "");
      try { let v = JSON.parse(m[2]); for (let n = rnd(3); n >= 0; n--) v = mutate(v); const s = (m[1] ?? "") + JSON.stringify(v); if (process.env.T3_FUZZ_LOG) appendFileSync(process.env.T3_FUZZ_LOG, s.slice(0, 3000) + "\n"); return s; } catch { return l; }
    }).join("\n");
  };
  const write = process.stdout.write.bind(process.stdout); process.stdout.write = (c, ...more) => write(bent(c), ...more);
  for (const f of ["write", "end"]) { const was = http.ServerResponse.prototype[f]; http.ServerResponse.prototype[f] = function (c, ...more) { return was.call(this, this.headersSent || !this.getHeader("content-length") ? bent(c) : c, ...more); }; }
} else await main();

async function main() {
  const [lab, port, seconds = "600", first = "1", ...parts] = process.argv.slice(2), all = parts.length ? parts : ["rpc", "http", "mcp", "agents"]; seed = Number(first) || 1;
  const { connect, labs } = await import("./t3.mjs"), { methods } = await import("./valid.mjs"), L = `${labs}/${lab}`, end = Date.now() + Number(seconds) * 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!/^\w*crash\w*$/.test(lab) && !process.env.T3_FUZZ_ANY) throw new Error("the lab is deleted first: name it *crash*, or set T3_FUZZ_ANY=1");
  const sh = (...a) => execFileSync(join(here, "lab.sh"), [lab, ...a], { encoding: "utf8", env: { ...process.env, LAB_SB: box() } });
  const box = () => {
    const taken = [...new Set(execFileSync("/usr/sbin/lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fn"], { encoding: "utf8" }).split("\n").filter((l) => l[0] === "n").map((l) => l.split(":").at(-1)))].filter((p) => p !== port && !readdirSync(existsSync(L) ? L : here).filter((f) => f.endsWith(".port")).some((f) => readFileSync(`${L}/${f}`, "utf8").trim() === p));
    return `(deny signal) (allow signal (target same-sandbox)) (deny file-write* (subpath "/Users")) (allow file-write* (subpath "${L}")) (deny process-exec (subpath "/Users") (subpath "/opt") (subpath "/usr/local") (subpath "/Applications") (subpath "/System/Applications") (literal "/usr/bin/open") (literal "/bin/launchctl") (literal "/usr/bin/security") (literal "/usr/bin/osascript") (literal "/usr/bin/xcrun")) (allow process-exec (subpath "${L}") (literal "${process.execPath}") (literal "${readFileSync(join(here, "lab.env"), "utf8").match(/^NODE=(.*)$/m)[1]}") (subpath "${join(here, "..")}") (subpath "/Applications/Xcode.app/Contents/Developer/usr")) ${["8080", "5173", ...taken].map((p) => `(deny network-outbound (remote ip "localhost:${p}"))`).join(" ")}`;
  };
  const log = () => (existsSync(`${L}/blood.log`) ? readFileSync(`${L}/blood.log`, "utf8") : ""), up = () => { try { process.kill(Number(readFileSync(`${L}/blood.pid`, "utf8")), 0); return true; } catch { return false; } };
  const start = async () => { sh("blood", port); for (let i = 0; i < 100; i++) { if ((await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`).catch(() => ({}))).ok) return; await sleep(200); } throw new Error("the lab does not start:\n" + log().slice(-2000)); };
  try { sh("down"); } catch {} rmSync(L, { recursive: true, force: true }); mkdirSync(`/tmp/t3b-${lab}`, { recursive: true });
  sh("remote"); execFileSync(process.execPath, [join(here, "agents.mjs"), lab, "setup"]);
  for (const f of readdirSync(`${L}/bin`)) { const p = `${L}/bin/${f}`, s = f === "node" || f.endsWith(".mjs") ? "" : readFileSync(p, "utf8"); if (all.includes("agents") && /fake-(claude|codex|acp|opencode|pi|muse)\.mjs/.test(s)) writeFileSync(p, s.replace(/^exec (\S+)/m, `T3_FUZZ_RATE=\${T3_FUZZ_RATE:-150} T3_FUZZ_LOG=${L}/bent.log exec $1 --import=${self}`)); }
  await start();

  let s, project, threads = [], sent = 0; const last = [], deaths = new Map(), counts = {}, note = (what, x) => { sent++; const kind = /^(tool|agent|socket)/.exec(what)?.[1] ?? (/ http/.test(what) ? "http" : "rpc"); counts[kind] = (counts[kind] ?? 0) + 1; last.push(`${what} ${(typeof x === "string" ? x : JSON.stringify(x) ?? "").slice(0, 700)}`); if (last.length > 60) last.shift(); };
  const setup = async () => {
    s = await connect(lab, "blood"); s.ws.onclose = s.ws.onerror = () => {}; project = undefined;
    await Promise.race([sleep(3000), new Promise((r) => s.stream("orchestration.subscribeShell", {}, (v) => { const x = v.snapshot ?? v; project ??= x.projects?.[0]?.id; threads = (x.threads ?? []).map((t) => t.id).concat(threads).slice(0, 40); r(); }))]);
    if (!project) { project = randomUUID(); await s.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: project, title: "proj", workspaceRoot: `${L}/proj` }); }
  };
  await setup();
  const within = (p, ms) => Promise.race([p, sleep(ms)]).catch(() => {});
  /** Looks after the server; true when it had to be started again. */
  const check = async () => { const no = [];
    for (let i = 0; i < 4 && up(); i++) { const r = await fetch(`http://127.0.0.1:${port}/api/auth/session`, { signal: AbortSignal.timeout(8000) }).catch((e) => ({ e: e.cause?.code ?? e.name })); if (r.e) { no.push(r.e); await sleep(500); } if (r.status) return s.ws.readyState === 1 ? false : (await setup(), false); }
    // What each thread was doing, before it is ended.
    if (up()) try { execFileSync("/usr/bin/sample", [readFileSync(`${L}/blood.pid`, "utf8").trim(), "1", "-file", `/tmp/t3b-${lab}/hang-${deaths.size}.txt`], { stdio: "ignore", timeout: 60000 }); } catch {}
    const why = up() ? `HANG ${no}` : log().match(/.*(?:blood trap|blood crash|panic|SIG[A-Z]+).*/g)?.at(-1) ?? "ended: " + log().slice(-300), key = why.replace(/\d{2,}/g, "N");
    if (!deaths.has(key)) { console.log(`\nDEAD ${why} (${Math.round((Date.now() - end) / 1000 + Number(seconds))} s)\n${log().slice(-2500)}\n--- sent last\n${last.join("\n")}`); try { console.log("--- agents last\n" + readFileSync(`${L}/bent.log`, "utf8").split("\n").slice(-12).join("\n")); } catch {} } deaths.set(key, (deaths.get(key) ?? 0) + 1);
    const pid = (() => { try { return Number(readFileSync(`${L}/blood.pid`, "utf8")); } catch { return 0; } })(); if (up() && pid) { try { process.kill(pid, 9); } catch {} await sleep(500); } rmSync(`${L}/blood.pid`, { force: true }); await start(); await setup(); return true;
  };

  // ---- what fits a schema, with the lab's own names where a field asks for one
  const own = (name) => { if (!rnd(4)) return undefined; if (/threadId$/i.test(name) && threads.length) return pick(threads); if (/projectId$/i.test(name)) return project; if (/^(cwd|root|workspaceRoot|repositoryRoot|worktreePath|projectRoot)$/i.test(name)) return `${L}/proj`; if (/path|file/i.test(name)) return pick(["README.md", "src/a.ts", "src", "", ".", "é.md"]); if (/instanceId/i.test(name)) return pick(["claudeAgent", "codex", "acp", "pi", "muse", "opencode"]); if (/^commandId$|messageId$/.test(name)) return randomUUID(); if (/url/i.test(name)) return pick(["https://github.com/acme/widgets/pull/1", "http://127.0.0.1:1/x", "git@github.com:acme/widgets.git"]); if (/repository$/i.test(name)) return "acme/widgets"; if (/number$/i.test(name)) return 1; if (/^(ref|branch|baseRef|refName)$/i.test(name)) return "main"; };
  const under = (a) => { while (a.encoding) a = a.encoding.at(-1).to; return a; }, make = (a, depth = 0, name = "") => {
    a = under(a); if (depth > 9) return null; const at = (t, n) => make(t, depth + 1, n);
    switch (a._tag) { case "String": return own(name) ?? (rnd(3) ? pick(["abc", "some text", "a/b.ts", "2026-01-02T03:04:05Z", "id-1", "10:30", "HEAD", "image/png"]) : text()); case "Number": return pick([0, 1, 2, 5, 60, 300, 100000, 2.5]); case "Boolean": return rnd(2) === 0; case "Null": case "Undefined": return null; case "Literal": return a.literal; case "TemplateLiteral": return "script.a.run"; case "Suspend": return make(a.thunk(), depth + 1, name);
      case "Arrays": return [...a.elements.map((t) => at(t, name)), ...Array.from({ length: a.rest.length ? rnd(3) : 0 }, () => at(a.rest[0], name))]; case "Union": return at(pick(a.types), name);
      case "Objects": { const o = {}; for (const p of a.propertySignatures) if (!p.type.context?.isOptional || rnd(3)) o[p.name] = at(p.type, String(p.name)); for (const i of a.indexSignatures) for (let n = rnd(3); n > 0; n--) o[pick(["codex", "a b", "K_1", "é", "claudeAgent"])] = at(i.type, name); return o; }
      default: return junk(); } };
  const fromJson = (j, name = "", depth = 0) => { if (!j || depth > 8) return null; const one = j.anyOf ?? j.oneOf; if (one) return fromJson(pick(one), name, depth + 1); if (j.const !== undefined) return j.const; if (j.enum) return pick(j.enum); switch ([j.type].flat()[0]) { case "string": return own(name) ?? text(); case "number": case "integer": return pick([0, 1, 5, 60, 1000, 2.5]); case "boolean": return rnd(2) === 0; case "array": return Array.from({ length: rnd(3) }, () => fromJson(j.items, name, depth + 1)); case "null": return null; default: { const o = {}; for (const [k, v] of Object.entries(j.properties ?? {})) if (j.required?.includes(k) || rnd(2)) o[k] = fromJson(v, k, depth + 1); return o; } } };
  const dist = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1] + "/ref/app/apps/server/dist", S = await import(`${dist}/${readdirSync(dist).find((f) => f.startsWith("Schema-") && f.endsWith(".mjs"))}`);
  const codec = Object.values(S).find((v) => typeof v === "function" && v.name === "toCodecJson") ?? Object.values(S).map((v) => v?.toCodecJson).find(Boolean), asts = [...methods].map(([tag, m]) => [tag, codec(m.payloadSchema).ast]).filter(([tag]) => new RegExp(process.env.T3_FUZZ_ONLY ?? "").test(tag));
  // What would only stop or replace the server, or keep it busy with nothing.
  const skip = /^server\.(updateServer|updateServerWithProgress|commitDesktopUpdate|updateProvider)$/;

  const run = {
    rpc: async () => { const jobs = []; for (let n = 0; n < 24; n++) { const [tag, a] = pick(asts); if (skip.test(tag)) continue; let v = make(a); for (let k = rnd(4); k > 0; k--) v = mutate(v); note(tag, v); const w = s.stream(tag, v); if (tag === "orchestration.launchThread" && v?.threadId) threads.unshift(v.threadId), threads.length = Math.min(threads.length, 40); jobs.push(within(w.done, 2500).then(() => { try { w.stop(); } catch {} })); } await Promise.all(jobs); },
    http: async () => {
      if (rnd(3) === 0) { const raw = pick(["GET /api/auth/session HTTP/1.1\r\nHost: a\r\n\r\n", `POST /api/projects/mutate HTTP/1.1\r\nHost: a\r\nCookie: ${s.cookie}\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}`, `POST /mcp HTTP/1.1\r\nHost: a\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nabcde\r\n0\r\n\r\n`, `GET /ws HTTP/1.1\r\nHost: a\r\nCookie: ${s.cookie}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Extensions: permessage-deflate; client_max_window_bits=15\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`]);
        note("socket", raw); const c = net.connect(Number(port), "127.0.0.1"); c.on("error", () => {}); const b = Buffer.from(raw); for (let n = rnd(3); n > 0; n--) b[rnd(b.length)] = rnd(256); c.write(b); await sleep(30); const f = Buffer.alloc(rnd(60)); for (let i = 0; i < f.length; i++) f[i] = rnd(256); if (f.length > 1 && rnd(2)) { f[0] = pick([0x81, 0x82, 0xc1, 0x01, 0x88, 0x89, 0x80]); f[1] = 0x80 | pick([0, 1, 5, 125, 126, 127]); } c.write(f); await sleep(40); c.destroy(); return; }
      const jobs = []; for (let n = 0; n < 16; n++) { const p = pick(ROUTES).replace(/:\w+/g, () => encodeURIComponent(own("threadId") ?? "x")).replace(/\*/, "a.png"), q = Array.from({ length: rnd(4) }, () => `${pick(["threadId", "cwd", "path", "url", "token", "id", "w", "width", "size", "name", "after", "afterSequence", "limit", "cursor", "code", "state", "client_id", "redirect_uri", "scope", "port", "kind", "tabId", "since", "before", "model", "range"])}=${rnd(3) ? encodeURIComponent(String(own("path") ?? text()).toWellFormed()) : pick(["%", "%F0%9F", "%zz", "+", "é"])}`).join("&");
        const url = `http://127.0.0.1:${port}${rnd(8) ? p : p + "/" + encodeURIComponent(text().toWellFormed()).slice(0, 4000)}${q ? "?" + q : ""}`, method = pick(["GET", "POST", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "PATCH"]), body = /GET|HEAD/.test(method) ? undefined : pick([() => JSON.stringify(junk()), () => JSON.stringify(mutate(make(pick(asts)[1]))), () => text(), () => new URLSearchParams({ grant_type: pick(["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:device_code"]), code: text(), client_id: text(), refresh_token: text() }).toString()])();
        const headers = { cookie: s.cookie, "content-type": pick(["application/json", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain", "audio/wav", "application/x-protobuf"]) }; if (rnd(4) === 0) headers[pick(["range", "authorization", "dpop", "origin", "content-encoding", "if-none-match", "accept-encoding", "last-event-id", "x-hub-signature-256", "accept"])] = pick(["bytes=9-1", "bytes=-0", "bytes=18446744073709551615-", "Bearer x.y.z", "DPoP ..", "gzip", "a.b", "a", "sha256=", "http://x", "*/*;q=9"]);
        note(`${method} ${url}`, body ?? ""); jobs.push(fetch(url, { method, headers, body: body?.toWellFormed(), signal: AbortSignal.timeout(2500), redirect: "manual" }).then((r) => r.arrayBuffer()).catch(() => {})); } await Promise.all(jobs); },
    mcp: async () => { if (!tools) { const { agent } = await import("./tool.mjs"); a = await agent(lab, "blood"); tools = (await a.rpc("tools/list", {})).tools ?? []; if (!tools.length) throw new Error("no tools"); }
      const jobs = []; for (let n = 0; n < 8; n++) { const t = pick(tools); let v = fromJson(t.inputSchema); for (let k = rnd(4); k > 0; k--) v = mutate(v); note(`tool ${t.name}`, v); jobs.push(within((rnd(12) ? a.tool(t.name, v) : a.rpc(pick(["tools/call", "resources/read", "completion/complete", "initialize", "events/poll", "events/subscribe", "ping", text()]), junk())).then((r) => { if (r?.status === 401) tools = undefined; }), 2500)); } await Promise.all(jobs); },
    agents: async () => { const name = pick(Object.keys(MODELS)), threadId = randomUUID(), words = pick(WORDS[name]); let t = pick([words, `${words} ${pick(WORDS[name])}`, `${words} ${text()}`]); note(`agent ${name}`, t);
      await within(s.call("orchestration.launchThread", { createdBy: "user", creationSource: "web", commandId: randomUUID(), threadId, projectId: project, title: "f", modelSelection: { instanceId: name, model: MODELS[name] }, runtimeMode: pick(["full-access", "approval-required", "auto"]), interactionMode: pick(["default", "plan"]), workspaceStrategy: { type: "root" }, initialMessage: { text: t.toWellFormed(), attachments: [] } }), 5000); threads.unshift(threadId); threads.length = Math.min(threads.length, 40);
      const w = s.stream("orchestration.subscribeThread", { threadId }, () => {}); await sleep(1500 + rnd(2500)); await within(s.call("orchestration.dispatchCommand", { type: "message.dispatch", createdBy: "user", creationSource: "web", commandId: randomUUID(), threadId, messageId: randomUUID(), text: pick(WORDS[name]), attachments: [], dispatchMode: { type: pick(["start_immediately", "queue_after_active", "steer_active"]) } }), 3000); await sleep(rnd(1500)); if (rnd(2)) await within(s.call("orchestration.forceStopThread", { threadId }), 3000); try { w.stop(); } catch {} },
  };
  let a, tools; const src = join(here, "../src"), ROUTES = [...new Set(readdirSync(src).filter((f) => f.endsWith(".blood")).flatMap((f) => readFileSync(join(src, f), "utf8").match(/"\/(?:api|oauth|mcp|hooks|\.well-known)[^"\s$?{\\]*/g) ?? []).map((x) => x.slice(1)))];
  const MODELS = { claudeAgent: "claude-sonnet-4-6", codex: "gpt-5.4", acp: "fake-large", two: "fake-large", pi: "openai/gpt-5", muse: "muse-spark-1.3", opencode: "openai/gpt-5", opencode2: "openai/gpt-5", fx: "fake-large", kiro: "fake-large", copilot: "fake-large", droid: "fake-large", agy: "fake-large", antigravity: "fake-large", claudeacp: "fake-large", devin: "fake-large", omp: "fake-large", ocacp: "fake-large" };
  const FILES = { claudeAgent: "fake-claude", codex: "fake-codex", pi: "fake-pi", muse: "fake-muse", opencode: "fake-opencode", opencode2: "fake-opencode2" }, WORDS = Object.fromEntries(Object.keys(MODELS).map((n) => [n, [...new Set((FILES[n] ? readFileSync(join(here, `${FILES[n]}.mjs`), "utf8") : readFileSync(join(here, "fake-acp.mjs"), "utf8") + readFileSync(join(here, "fake-acp-more.mjs"), "utf8")).match(/(?<=^\/\/.*|["'/|(\b])[a-z]{3,12}(?=["'/|)\\ ])|(?<=^\s*(?:async )?)[a-z]{3,12}(?=[(:])/gm) ?? [])]]));
  const lanes = all.flatMap((p) => (p === "agents" ? Array(6).fill(p) : [p])); let stop = false, busy = Promise.resolve(), broken = 0;
  const watch = (async () => { while (!stop) { await sleep(1000); const c = check(); busy = c; await c; } })();
  await Promise.all(lanes.map(async (p) => { while (Date.now() < end) { await busy.catch(() => {}); try { await run[p](); broken = 0; } catch (e) { if (process.env.V) console.log(p, e.message); if (++broken > 200) throw e; if (p === "mcp") tools = undefined; await sleep(1000); } } }));
  stop = true; await watch; await check(); sh("down"); for (let i = 0; i < 50 && up(); i++) await sleep(200);
  console.log(`\n${sent} things sent (${JSON.stringify(counts)}) in ${seconds} s, seed ${first}: ${deaths.size} ways to die${[...deaths].map(([k, n]) => `\n  ${n}x ${k}`).join("")}`); const idle = all.filter((p) => !counts[{ mcp: "tool", agents: "agent" }[p] ?? p]); if (idle.length) console.log(`NOTHING SENT BY ${idle}: V=1 says why`); process.exit(deaths.size || idle.length ? 1 : 0);
}
