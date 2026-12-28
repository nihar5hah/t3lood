#!/usr/bin/env node
// A stand-in for chrome-headless-shell: it speaks the DevTools protocol over descriptors 3 and 4 and draws nothing.
//   install: node harness/fake-chrome.mjs install LAB     (where both servers look for their own browser)
// A page says what should happen in a comment: <!--fake:{"height":900,"events":[["Runtime.consoleAPICalled",{..}]]}-->
//   height  a number, or {"390":1200,"*":800} by width     events  console and log events sent before the load event
//   exit, stderr  end with this code after printing this   signal  end by this signal     hang  never load
//   fail, bad  a method that answers an error, or nothing  errorText  what Page.navigate reports
//   frames  other documents asked for: [url, frame id, type]; what the server decided goes into the console
//   reach   [host, port] pairs asked of the proxy; its reply codes go into the console
// Every argument and command goes to chrome.jsonl beside the server's data.
import { appendFileSync, chmodSync, copyFileSync, mkdirSync, writeSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url"; import net from "node:net";
const me = fileURLToPath(import.meta.url), at = "tools/chrome-headless-shell/mac-arm64/158.0.8127.88";
if (process.argv[2] === "install") {
  const { labs } = await import("./t3.mjs");
  for (const w of ["orig", "blood"]) { const d = `${labs}/${process.argv[3]}/${w}/${at}`; mkdirSync(d, { recursive: true }); copyFileSync(me, `${d}/chrome-headless-shell`); chmodSync(`${d}/chrome-headless-shell`, 0o755); }
  process.exit(0);
}
const file = join(dirname(me), "../../../../chrome.jsonl"), log = (x) => appendFileSync(file, JSON.stringify(x) + "\n");
log({ args: process.argv.slice(2).map((a) => a.replace(/127\.0\.0\.1:\d+/, "127.0.0.1:PORT").replace(/t3-html-preview-[^/]+/, "t3-html-preview-X")) });
const proxy = Number(process.argv.find((a) => a.startsWith("--proxy-server=")).match(/:(\d+)$/)[1]);
const send = (m) => { const b = Buffer.from(JSON.stringify(m) + "\0"); for (let i = 0; i < b.length;) try { i += writeSync(4, b, i); } catch (e) { if (e.code !== "EAGAIN") process.exit(1); } };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const reach = (host, port, raw) => new Promise((done) => {
  const s = net.connect(proxy, "127.0.0.1"), seen = []; s.on("data", (d) => { seen.push(d.toString("hex")); if (seen.length === 1 && !raw) { const h = Buffer.from(host), v4 = net.isIPv4(host), v6 = host.includes(":"); const a = v4 ? Buffer.from([1, ...host.split(".").map(Number)]) : v6 ? Buffer.from([4, ...new Uint8Array(16).map((_, i) => six(host)[i])]) : Buffer.from([3, h.length, ...h]); s.write(Buffer.concat([Buffer.from([5, 1, 0]), a, Buffer.from([port >> 8, port & 255])])); } });
  s.on("close", () => done(seen.join(""))); s.on("error", () => done("error")); setTimeout(() => s.destroy(), 1500);
  s.write(raw ? Buffer.from(raw, "hex") : Buffer.from([5, 1, 0]));
});
const six = (h) => { const [a, b = ""] = h.split("::"), x = a ? a.split(":") : [], y = b ? b.split(":") : []; return [...x, ...Array(h.includes("::") ? 8 - x.length - y.length : 0).fill("0"), ...y].flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]); };
const pages = new Map(); let n = 0, partial = "";
const answers = {
  "Target.createBrowserContext": () => ({ browserContextId: "CTX" }), "Target.createTarget": () => ({ targetId: `T${++n}` }),
  "Target.attachToTarget": (p) => { const s = `S-${p.targetId}`; pages.set(s, { target: p.targetId, session: s, plan: {}, decided: [] }); return { sessionId: s }; },
  "Emulation.setDeviceMetricsOverride": (p, page) => { page.width = p.width; return {}; }, "Page.captureScreenshot": () => ({ data: PNG }),
  "Runtime.evaluate": (p, page) => p.returnByValue ? { result: { type: "number", value: typeof page.plan.height === "object" ? page.plan.height[page.width] ?? page.plan.height["*"] : page.plan.height ?? 500 } } : { result: { type: "boolean", value: true } },
};
const event = (page, method, params) => send({ method, params, sessionId: page.session });
const say = (page, ...args) => event(page, "Runtime.consoleAPICalled", { type: "log", args: args.map((value) => ({ type: "string", value })) });
async function navigate(page, url) { event(page, "Fetch.requestPaused", { requestId: "R0", request: { url }, frameId: page.target, resourceType: "Document" }); }
async function shown(page, html) {
  const plan = (page.plan = JSON.parse(html.match(/<!--fake:(.*?)-->/s)?.[1] ?? "{}"));
  if (plan.stderr) process.stderr.write(plan.stderr);
  if (plan.exit !== undefined) return setTimeout(() => process.exit(plan.exit), 20);
  if (plan.signal) return process.kill(process.pid, plan.signal);
  for (const [i, [url, frame, type]] of (plan.frames ?? []).entries()) { const d = new Promise((r) => page.decided.push(r)); event(page, "Fetch.requestPaused", { requestId: `F${i}`, request: { url }, frameId: frame === "main" ? page.target : frame, resourceType: type ?? "Document" }); say(page, `${url} ${await d}`); }
  for (const [host, port, raw] of plan.reach ?? []) say(page, `${host}:${port} ${await reach(host, port, raw)}`);
  for (const [method, params] of plan.events ?? []) event(page, method, params);
  if (!plan.hang) event(page, "Page.loadEventFired", { timestamp: 1 });
}
new net.Socket({ fd: 3, writable: false }).on("data", (d) => {
  partial += d; let i; while ((i = partial.indexOf("\0")) >= 0) { const m = JSON.parse(partial.slice(0, i)); partial = partial.slice(i + 1); command(m); }
}).on("end", () => process.exit(0));
function command({ id, method, params, sessionId }) {
  const page = pages.get(sessionId);
  log({ method, params: { ...params, ...(params.body ? { body: params.body.length } : {}) }, on: sessionId });
  if (method === "Browser.close") { send({ id, result: {} }); return process.exit(0); }
  // The empty page a tab starts with has loaded too.
  if (method === "Page.enable") event(page, "Page.loadEventFired", { timestamp: 0 });
  if (method === "Page.navigate") { page.url = params.url; }
  if (method === "Fetch.fulfillRequest") { send({ id, result: {} }); const html = Buffer.from(params.body, "base64").toString(); return void shown(page, html); }
  if (method === "Fetch.continueRequest" || method === "Fetch.failRequest") { send({ id, result: {} }); return page.decided.shift()?.(method.slice(6) + (params.errorReason ? ` ${params.errorReason}` : "")); }
  const plan = page?.plan ?? {};
  if (plan.fail === method) return send({ id, error: { code: -32000, message: "made to fail" }, sessionId });
  if (plan.bad === method) return send({ id, result: {}, sessionId });
  // The commands before the page is known look at the address instead: nothing to do for them.
  send({ id, result: method === "Page.navigate" ? { frameId: page.target, ...(/errorText/.test(params.url) ? { errorText: "net::ERR_FAILED" } : {}) } : (answers[method]?.(params, page) ?? {}), sessionId });
  if (method === "Page.navigate") navigate(page, params.url.split("#")[0]);
}
