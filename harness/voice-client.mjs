// The original's web client dictates into its composer, in a headless Chrome whose microphone is a sound file: no real one is ever opened.
//   node harness/voice-client.mjs LAB orig|blood FILE.wav [OUT.json] [SETTINGS-JSON]     needs a chosen, installed model; writes down every voice call it makes
//     SETTINGS: client settings such as {"speechStreaming":false}, and {"cleanup":true} for the pass through a language model
//   node harness/voice-client.mjs LAB replay OUT.json     sends what it wrote down to both servers, byte by byte
import { connect, session, labs } from "./t3.mjs"; import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module"; import { resolve } from "node:path";
const [, , lab, side, sound, out, settings] = process.argv, W = readFileSync(new URL("./lab.env", import.meta.url), "utf8").match(/^W=(.*)$/m)[1];
if (side === "replay") {
  const list = JSON.parse(readFileSync(sound, "utf8")), said = [];
  for (const w of ["orig", "blood"]) {
    const c = await session(lab, w), out = []; let ws, wake;
    for (const x of list) {
      if (x.call && !/ticket/.test(x.path)) { const r = await fetch(c.base + x.path, { method: x.call, headers: { cookie: c.cookie, ...(x.type ? { "content-type": x.type } : {}) }, body: x.body?.raw ? Buffer.from(x.body.raw, "base64") : x.body ?? undefined }); out.push([x.path, r.status, await r.text()]); }
      if (x.socket?.startsWith("/ws/voice")) { const { ticket } = await (await fetch(c.base + "/api/auth/websocket-ticket/media", { method: "POST", headers: { cookie: c.cookie } })).json(); ws = new WebSocket(c.base.replace("http", "ws") + "/ws/voice?wsTicket=" + ticket); ws.onmessage = (e) => { out.push(e.data); wake?.(); }; ws.onclose = (e) => { out.push(["closed", e.code]); wake?.(); }; await new Promise((ok) => (ws.onopen = ok)); }
      if (x.sent) { const n = out.length; ws.send(x.sent.raw ? Buffer.from(x.sent.raw, "base64") : x.sent); while (out.length === n) await new Promise((ok) => (wake = ok)); }
    }
    said.push(out.map((o) => JSON.stringify(o)));
  }
  const i = said[0].findIndex((x, i) => x !== said[1][i]), good = i < 0 && said[0].length === said[1].length; console.log(good ? "same" : `DIFF at ${i}: ${said[0][i]?.slice(0, 400)}\n        ${said[1][i]?.slice(0, 400)}`, said[0].length, "answers, the last", said[1].at(-1).slice(0, 200)); process.exit(good ? 0 : 1);
}
const { chromium } = createRequire(`${W}/ref/app/package.json`)("playwright-core"), s = await session(lab, side), home = `/tmp/t3b-${lab}/client`; mkdirSync(home, { recursive: true });
const { environmentId } = await (await fetch(s.base + "/.well-known/t3/environment")).json();
{ const c = await connect(lab, side); let list; c.stream("orchestration.subscribeShell", {}, (v) => { list ??= (v.snapshot ?? v).projects; }); await new Promise((ok) => setTimeout(ok, 1500)); if (!list?.length) await c.call("projects.mutate", { type: "project.create", commandId: randomUUID(), projectId: randomUUID(), title: "proj", workspaceRoot: `${labs}/${lab}/proj` }); }
const seconds = (readFileSync(sound).length - 44) / 32000, calls = [], t0 = Date.now(), note = (o) => calls.push({ at: Date.now() - t0, ...o });
const browser = await chromium.launch({ executablePath: process.env.CHROME_APP ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home }, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${resolve(sound)}%noloop`, "--mute-audio", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } }), page = await ctx.newPage();
const [name, ...value] = s.cookie.split("="); await ctx.addCookies([{ name, value: value.join("="), url: s.base }]);
await ctx.addInitScript(([extra, environmentId]) => { if (extra?.cleanup) localStorage.setItem("t3code:voice-cleanup-grant:v1", JSON.stringify("lab")); if (extra) { const k = "t3code:client-settings:v1", v = JSON.parse(localStorage.getItem(k) ?? "{}"); localStorage.setItem(k, JSON.stringify({ ...v, ...extra })); } if (!localStorage.getItem("t3code:voice-audio-grant:v1")) localStorage.setItem("t3code:voice-audio-grant:v1", JSON.stringify({ id: "lab", destination: { kind: "environment", environmentId } })); }, [settings ? JSON.parse(settings) : null, environmentId]);
const ours = (u) => /\/api\/voice\/|websocket-ticket|\/ws\/voice/.test(u), path = (u) => { const x = new URL(u); return x.pathname + x.search.replace(/wsTicket=[^&]*/, "wsTicket=*"); };
page.on("request", (r) => { if (ours(r.url())) { const b = r.postDataBuffer(); note({ call: r.method(), path: path(r.url()), type: r.headers()["content-type"], body: !b ? null : r.headers()["content-type"]?.includes("json") ? b.toString() : { raw: b.toString("base64"), bytes: b.length, head: b.readUInt32LE(0), options: b.subarray(4, 4 + (b.readUInt32LE(0) & 0x7fffffff)).toString() } }); } });
page.on("response", async (r) => { if (ours(r.url()) && r.status() !== 101) note({ answer: r.status(), path: path(r.url()), body: /ticket/.test(r.url()) ? "*" : (await r.text().catch(() => "")).slice(0, 300) }); });
page.on("websocket", (w) => { if (!ours(w.url())) return; note({ socket: path(w.url()) }); w.on("framesent", (f) => note({ sent: typeof f.payload === "string" ? f.payload : { raw: f.payload.toString("base64") } })); w.on("framereceived", (f) => note({ got: String(f.payload) })); w.on("close", () => note({ socket: "closed" })); });
page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)); });
await page.goto(s.base); const mic = page.getByRole("button", { name: /voice input|dictat|record/i }).first();
await mic.waitFor({ timeout: 20000 }).catch(async () => { await page.screenshot({ path: `${home}/${side}.png` }); console.log("no microphone button; see", `${home}/${side}.png`, await page.getByRole("button").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label") ?? b.textContent).join(" | "))); process.exit(1); });
await mic.click(); await page.getByRole("button", { name: /stop/i }).first().waitFor(); await page.waitForTimeout(seconds * 1000 + 1200);
await page.screenshot({ path: `${home}/${side}-recording.png` }); await page.getByRole("button", { name: /stop/i }).first().click();
const box = page.locator('[contenteditable="true"]').first(); let text = ""; for (let i = 0; i < 150 && !text.trim(); i++) { await page.waitForTimeout(200); text = await box.innerText(); }
await page.waitForTimeout(500); await page.screenshot({ path: `${home}/${side}.png` }); await browser.close();
if (out) writeFileSync(out, JSON.stringify(calls, null, 1)); console.log(JSON.stringify({ side, text: text.trim(), calls: calls.filter((c) => c.call).map((c) => `${c.call} ${c.path}`), pieces: calls.filter((c) => c.sent?.raw).length, answers: calls.filter((c) => c.got).length })); process.exit(0);
