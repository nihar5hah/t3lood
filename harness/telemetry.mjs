// Compares what both servers trace, export and say about it, against a collector of our own.
//   node harness/telemetry.mjs LAB PORT_ORIG PORT_BLOOD [json|protobuf]
// Restarts the lab's servers with their own environment file and leaves them stopped.
import { createServer } from "node:http";
import { gunzipSync, gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { connect, labs } from "./t3.mjs";
const [lab, po, pb, mode = "json"] = process.argv.slice(2), L = `${labs}/${lab}`, sh = new URL("lab.sh", import.meta.url).pathname;
const ports = { orig: po, blood: pb }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The protocol's fields, enough to read what either server sends.
const F = {
  traces: { 1: ["resourceSpans", "RS", 1] }, metrics: { 1: ["resourceMetrics", "RM", 1] }, logs: { 1: ["resourceLogs", "RL", 1] },
  RS: { 1: ["resource", "R"], 2: ["scopeSpans", "SS", 1] }, RM: { 1: ["resource", "R"], 2: ["scopeMetrics", "SM", 1] }, RL: { 1: ["resource", "R"], 2: ["scopeLogs", "SL", 1] },
  R: { 1: ["attributes", "KV", 1], 2: ["dropped", "v"] }, SS: { 1: ["scope", "S"], 2: ["spans", "Span", 1] }, SM: { 1: ["scope", "S"], 2: ["metrics", "M", 1] }, SL: { 1: ["scope", "S"], 2: ["logRecords", "L", 1] },
  S: { 1: ["name", "s"], 2: ["version", "s"] }, KV: { 1: ["key", "s"], 2: ["value", "A"] },
  A: { 1: ["stringValue", "s"], 2: ["boolValue", "b"], 3: ["intValue", "v"], 4: ["doubleValue", "d"], 5: ["arrayValue", "AV"] }, AV: { 1: ["values", "A", 1] },
  Span: { 1: ["traceId", "x"], 2: ["spanId", "x"], 4: ["parentSpanId", "x"], 5: ["name", "s"], 6: ["kind", "v"], 7: ["startTimeUnixNano", "f"], 8: ["endTimeUnixNano", "f"], 9: ["attributes", "KV", 1], 11: ["events", "E", 1], 13: ["links", "K", 1], 15: ["status", "St"], 16: ["flags", "g"] },
  E: { 1: ["timeUnixNano", "f"], 2: ["name", "s"], 3: ["attributes", "KV", 1] }, K: { 1: ["traceId", "x"], 2: ["spanId", "x"], 4: ["attributes", "KV", 1] }, St: { 2: ["message", "s"], 3: ["code", "v"] },
  M: { 1: ["name", "s"], 2: ["description", "s"], 3: ["unit", "s"], 5: ["gauge", "G"], 7: ["sum", "Sum"], 9: ["histogram", "H"] }, G: { 1: ["dataPoints", "N", 1] }, Sum: { 1: ["dataPoints", "N", 1], 2: ["aggregationTemporality", "v"], 3: ["isMonotonic", "b"] }, H: { 1: ["dataPoints", "P", 1], 2: ["aggregationTemporality", "v"] },
  N: { 2: ["startTimeUnixNano", "f"], 3: ["timeUnixNano", "f"], 4: ["asDouble", "d"], 6: ["asInt", "f"], 7: ["attributes", "KV", 1] },
  P: { 2: ["startTimeUnixNano", "f"], 3: ["timeUnixNano", "f"], 4: ["count", "f"], 5: ["sum", "d"], 6: ["bucketCounts", "F", 1], 7: ["explicitBounds", "D", 1], 9: ["attributes", "KV", 1], 11: ["min", "d"], 12: ["max", "d"] },
  L: { 1: ["timeUnixNano", "f"], 2: ["severityNumber", "v"], 3: ["severityText", "s"], 5: ["body", "A"], 6: ["attributes", "KV", 1], 9: ["traceId", "x"], 10: ["spanId", "x"], 11: ["observedTimeUnixNano", "f"] },
};
function decode(b, type) {
  const o = {}, t = F[type]; let i = 0;
  for (const [n, , many] of Object.values(t)) if (many) o[n] = [];
  const varint = () => { let r = 0n, s = 0n; for (;;) { const c = b[i++]; r |= BigInt(c & 127) << s; if (c < 128) return Number(r); s += 7n; } };
  while (i < b.length) {
    const tag = varint(), wire = tag & 7, f = t[tag >> 3]; let v;
    if (wire === 0) v = varint(); else if (wire === 1) { v = b.subarray(i, (i += 8)); } else if (wire === 5) { v = b.readUInt32LE(i); i += 4; } else if (wire === 2) { const n = varint(); v = b.subarray(i, (i += n)); } else throw new Error(`wire ${wire}`);
    if (!f) continue;
    const [name, kind, many] = f;
    if (kind === "s") v = v.toString(); else if (kind === "x") v = v.toString("hex"); else if (kind === "b") v = v === 1; else if (kind === "f") v = String(v.readBigUInt64LE()); else if (kind === "d") v = v.readDoubleLE();
    else if (kind === "F" || kind === "D") { const a = []; for (let j = 0; j < v.length; j += 8) a.push(kind === "F" ? String(v.readBigUInt64LE(j)) : v.readDoubleLE(j)); o[name].push(...a); continue; }
    else if (F[kind]) v = decode(v, kind);
    if (many) o[name].push(v); else o[name] = v;
  }
  return o;
}
const got = [];
const collector = createServer((req, res) => {
  const parts = []; req.on("data", (d) => parts.push(d)); req.on("end", () => {
    let body = Buffer.concat(parts); if (req.headers["content-encoding"] === "gzip") body = gunzipSync(body);
    const [, who, , signal] = req.url.split("/");
    const json = /json/.test(req.headers["content-type"] ?? "") ? JSON.parse(body) : decode(body, signal);
    got.push({ who, signal, url: req.url, headers: req.headers, json, n: body.length }); res.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});
await new Promise((r) => collector.listen(0, "127.0.0.1", r));
const at = `http://127.0.0.1:${collector.address().port}`;
const run = (...a) => { try { return execFileSync(sh, [lab, ...a], { encoding: "utf8", timeout: 60000 }); } catch (e) { return String(e); } };
const out = {};
try {
  for (const who of ["orig", "blood"]) {
    run("stop", who); await sleep(1500);
    writeFileSync(`${L}/env`, ["T3CODE_OTEL_SDK_DISABLED=false", `OTEL_EXPORTER_OTLP_ENDPOINT=${at}/${who}`, "OTEL_EXPORTER_OTLP_HEADERS=x-lab-key=a%20b,x-two=2", `OTEL_EXPORTER_OTLP_PROTOCOL=http/${mode}`, "T3CODE_OTLP_EXPORT_INTERVAL_MS=1000", "OTEL_RESOURCE_ATTRIBUTES=team=lab%2C1"].join("\n"));
    const file = `${L}/${who}/userdata/logs/server.trace.ndjson`, before = existsSync(file) ? readFileSync(file).length : 0;
    run(who, ports[who]);
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${ports[who]}/api/auth/session`)).ok) break; } catch {} await sleep(500); }
    const s = await connect(lab, who), config = (await s.call("server.getConfig")).value;
    await s.call("server.getSettings"); await s.call("projects.readFile", { cwd: "/nowhere", relativePath: "a" }); await s.call("projects.searchEntries", { cwd: `${L}/proj`, query: "a", limit: 5 });
    const st = s.stream("subscribeServerConfig", {}); await sleep(300); st.stop(); await st.done;
    const get = (p, init = {}) => fetch(s.base + p, { ...init, headers: { cookie: s.cookie, ...init.headers } }).then((r) => r.status);
    await get("/api/auth/session?code=secret&x=1", { headers: { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" } }); await get("/api/nothing"); await get("/api/assets/abc.def/file.png");
    const span = (name, more = {}) => ({ traceId: "1".repeat(32), spanId: "2".repeat(16), name, kind: 3, startTimeUnixNano: "1700000000000000000", endTimeUnixNano: "1700000000001500000", attributes: [{ key: "n", value: { intValue: 5 } }, { key: "long", value: { stringValue: "y".repeat(600) } }, { key: "url", value: { stringValue: "http://x/?wsTicket=abc&b=1" } }, { key: "list", value: { arrayValue: { values: [{ stringValue: "q" }, { boolValue: true }] } } }], events: [], links: [], status: { code: 0 }, ...more });
    const routine = [{ key: "t3.trace.routine", value: { boolValue: true } }];
    const body = JSON.stringify({ resourceSpans: [{ resource: { attributes: [{ key: "service.name", value: { stringValue: "web" } }] }, scopeSpans: [{ scope: { name: "s", version: "1" }, spans: [span("web.one"), span("web.bad", { parentSpanId: "3".repeat(16), status: { code: 2, message: "no" }, events: [{ name: "exception", timeUnixNano: "1700000000000000001", attributes: routine }], links: [{ traceId: "4".repeat(32), spanId: "5".repeat(16), attributes: [] }] }), span("web.routine", { attributes: routine })] }] }] });
    const sent = [await get("/api/observability/v1/traces", { method: "POST", headers: { "content-type": "application/json" }, body }), await get("/api/observability/v1/traces", { method: "POST", headers: { "content-type": "application/json", "content-encoding": "gzip" }, body: gzipSync(body) }), await get("/api/observability/v1/traces", { method: "POST", headers: { "content-type": "application/json" }, body: "{" })];
    const checks = [];
    for (const [signal, url] of [["traces", config.observability.otlpTracesUrl], ["metrics", config.observability.otlpMetricsUrl], ["traces", `${at}/${who}/v1/logs`], ["logs", "http://127.0.0.1:1/x"]]) { const r = await s.call("server.checkOtlpEndpoint", { signal, url: url ?? "http://127.0.0.1:1/none" }); if (r.value) delete r.value.latencyMs; checks.push(r); }
    await sleep(Number(process.env.WAIT ?? 3500));
    const diag = (await s.call("server.getTraceDiagnostics")).value;
    s.close(); await sleep(1500); run("stop", who); await sleep(4000);
    const lines = readFileSync(file).subarray(existsSync(file) && readFileSync(file).length > before ? before : 0).toString().trim().split("\n").map((l) => JSON.parse(l));
    out[who] = { observability: config.observability, sent, checks, diag, lines };
  }
} finally { rmSync(`${L}/env`, { force: true }); run("down"); collector.close(); }
// Side by side, without what must differ.
let same = 0, differ = 0;
const plain = (who) => (k, v) => (typeof v === "string" ? v.replaceAll(`/${who}`, "/WHO").replaceAll(ports[who], "PORT").replace(/^[0-9a-f]{16}$|^[0-9a-f]{32}$/, "ID").replace(/^1[78]\d{17}$/, "TIME") : k === "durationMs" ? "N" : v === Number(ports[who]) ? "PORT" : v);
const cmp = (what, f) => { const r = ["orig", "blood"].map((w) => { try { return JSON.stringify(f(out[w], w), plain(w)); } catch (e) { return `threw ${e.message}`; } }); if (r[0] === r[1]) same++; else { differ++; console.log(`DIFFERS ${what}\n  orig  ${String(r[0]).slice(0, 1400)}\n  blood ${String(r[1]).slice(0, 1400)}`); } };
cmp("config.observability", (o) => o.observability); cmp("browser traces", (o) => o.sent);
for (const i of [0, 1, 2, 3]) cmp(`checkOtlpEndpoint ${i}`, (o) => o.checks[i]);
const names = ["ws.rpc.server.getSettings", "ws.rpc.projects.readFile", "ws.rpc.projects.searchEntries", "ws.rpc.subscribeServerConfig", "web.one", "web.bad", "web.routine"];
for (const n of names) cmp(`line ${n}`, (o) => { const l = o.lines.find((x) => x.name === n); if (l?.exit?.cause) l.exit.cause = l.exit.cause.split("\n")[0]; return l ?? null; });
const http = (path) => (o) => { const l = o.lines.filter((x) => x.attributes?.["url.path"] === path).at(-1); if (l) { delete l.attributes["user_agent.original"]; delete l.attributes["memory.heap_growth_bytes"]; } return l && { ...l, attributes: Object.fromEntries(Object.entries(l.attributes).sort()) }; };
for (const p of ["/api/auth/session", "/api/nothing", "/api/assets/REDACTED", "/ws"]) cmp(`line ${p}`, http(p));
cmp("diagnostics' keys", (o) => Object.keys(o.diag).sort());
const mine = (w, signal) => got.filter((g) => g.who === w && g.signal === signal);
for (const signal of ["traces", "metrics", "logs"]) {
  cmp(`${signal} request`, (_, w) => { const g = mine(w, signal).find((x) => Object.values(x.json)[0]?.[0]?.resource?.attributes.some((a) => a.key === "service.instance.id")); const { host, "content-length": _l, traceparent, b3, "user-agent": _u, "accept-encoding": _e, "accept-language": _a, "sec-fetch-mode": _s, connection: _c, ...h } = g.headers; return [g.url, Object.entries(h).sort()]; });
  cmp(`${signal} resource`, (_, w) => { const g = mine(w, signal).find((x) => Object.values(x.json)[0]?.[0]?.resource?.attributes.some((a) => a.key === "service.instance.id")); return Object.values(g.json)[0][0].resource.attributes.map((a) => [a.key, /instance|version|runtime|sdk/.test(a.key) ? "*" : a.value]); });
}
const span = (n) => (_, w) => { for (const g of mine(w, "traces")) for (const r of g.json.resourceSpans) for (const sc of r.scopeSpans) for (const x of sc.spans) if (x.name === n) { for (const e of x.events) for (const a of e.attributes) if (a.key === "exception.stacktrace") a.value = "*"; return { scope: sc.scope.name, ...x }; } return null; };
for (const n of names) cmp(`span ${n}`, span(n));
const metric = (n) => (_, w) => { for (const g of mine(w, "metrics").reverse()) for (const r of g.json.resourceMetrics) for (const sc of r.scopeMetrics) for (const m of sc.metrics) if (m.name === n) { const k = m.sum ?? m.gauge ?? m.histogram; const p = k.dataPoints.find((d) => d.attributes.some((a) => a.value.stringValue === "server.getSettings")) ?? k.dataPoints[0]; for (const f of ["asDouble", "min", "max", "sum"]) if (f in p && !m.sum) p[f] = typeof p[f]; if (p.bucketCounts) p.bucketCounts = p.bucketCounts.reduce((a, b) => a + Number(b), 0); return { scope: sc.scope, ...m, [m.sum ? "sum" : m.gauge ? "gauge" : "histogram"]: { ...k, dataPoints: [p] } }; } return null; };
for (const n of ["t3_rpc_requests_total", "t3_rpc_request_duration", "t3_server_resident_bytes", "t3_server_cpu_utilization", "t3_server_event_loop_delay_max"]) cmp(`metric ${n}`, metric(n));
for (const w of ["orig", "blood"]) { const m = new Set(), l = []; for (const g of mine(w, "metrics")) for (const r of g.json.resourceMetrics) for (const sc of r.scopeMetrics) for (const x of sc.metrics) m.add(x.name); for (const g of mine(w, "logs")) for (const r of g.json.resourceLogs ?? []) for (const sc of r.scopeLogs) l.push(...sc.logRecords); console.log(w, "exports", got.filter((g) => g.who === w).length, "metrics", [...m].sort().join(" "), "logs", l.length, JSON.stringify(l[0])?.slice(0, 500)); }
console.log(`${same} same, ${differ} different`);
