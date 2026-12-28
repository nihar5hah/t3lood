// The rest of the preview part on both servers: events while tools run, profiles, cleared cookies, thread deletion, revoked sessions,
// recordings that meet snapshots and closing tabs.     node harness/preview-more.mjs LAB [orig|blood]
import { execFileSync } from "node:child_process"; import { randomUUID } from "node:crypto"; import { createServer } from "node:net"; import { connect } from "./t3.mjs"; import { agent } from "./tool.mjs";
process.env.T3_PROMPT = "slowest"; // a run that stays active: only its agent may act
const [lab, only] = process.argv.slice(2), P = "http://127.0.0.1:15857", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const echo = createServer((s) => { s.on("error", () => {}); s.pipe(s); }); await new Promise((r) => echo.listen(0, "127.0.0.1", r));
async function run(which) {
  const s = await connect(lab, which), a = await agent(lab, which), out = [], tabs = new Map(), h = { cookie: s.cookie, "content-type": "application/json" };
  const mask = (v) => (typeof v === "string" ? v : JSON.stringify(v)).replace(/tab_[0-9a-z]+(_[0-9a-f-]{36})?/g, (m) => { if (!tabs.has(m)) tabs.set(m, `TAB${tabs.size}`); return tabs.get(m); }).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "UUID").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/\/(orig|blood)\/userdata/g, "/LAB/userdata").replace(/downloads\/[0-9a-f]{64}/g, "downloads/SHA").replace(/"(revision|sizeBytes)":\d+/g, '"$1":N').replace(/"serverEpoch":"[^"]+"/g, '"serverEpoch":"E"').replace(/"traceId":"[0-9a-f]+"/g, '"traceId":"T"').replace(/"stack":"(?:[^"\\]|\\.)*"/g, '"stack":"*"');
  const say = (name, v) => out.push(`${mask(name)}\n   ${mask(v)}`), events = [];
  const tool = async (name, args = {}, note = name) => { const r = await a.tool(name, args); say(note, r.structuredContent ?? r.content?.[0]?.text ?? r); return r.structuredContent; };
  const heard = async (name, ms = 400) => { await wait(ms); say(name, events.splice(0).map(mask).join("\n   ")); };
  const js = (tab, expression) => tool("preview_evaluate", { tabId: tab, expression }, `js ${expression}`);
  const call = async (tag, p) => { const r = await s.call(tag, p); say(`${tag} ${JSON.stringify(p)}`, r); return r.value; };
  const T = (await (async () => { const o = await a.tool("preview_open", { url: P + "/two", show: false, reuseExistingTab: false }), l = await a.tool("t3_preview_list", {}); await a.tool("t3_preview_close", { tabId: o.structuredContent.tabId }); return l; })()).structuredContent.sessions[0].threadId;
  s.stream("subscribePreviewEvents", {}, (v) => events.push(v)); await wait(300); events.length = 0;
  await s.call("preview.clearProfile", { profileId: "work" });
  try {
    // what people see while an agent works
    let tab = (await tool("preview_open", { url: P + "/two", reuseExistingTab: false })).tabId; await heard("events open");
    await tool("preview_navigate", { url: P + "/form" }); await heard("events navigate");
    await tool("preview_resize", { mode: "freeform", width: 600, height: 500 }); await heard("events resize");
    await tool("preview_set_appearance", { colorScheme: "dark" }); await heard("events appearance");
    await tool("preview_act", { action: "click", locator: "#next" }); await heard("events link");
    await tool("preview_navigate", { url: P + "/missing" }); await heard("events missing"); await tool("preview_navigate", { url: "http://127.0.0.1:1/" }); await heard("events dead");
    await tool("preview_open", { url: P + "/file", tabId: tab }); await heard("events download");
    await tool("preview_open", { tabId: tab, url: P + "/two" }); await heard("events reopen");
    // recordings
    await tool("preview_recording_start"); await heard("events recording"); const shot = await a.tool("preview_snapshot", {}); say("snapshot while recording", String(!!shot.structuredContent?.accessibilityTree)); await tool("preview_recording_start", {}, "start twice"); await wait(300); await tool("preview_recording_stop"); await heard("events recorded");
    await tool("preview_recording_start"); await tool("preview_recording_stop", {}, "stop at once"); await wait(300);
    await tool("preview_recording_start"); await tool("t3_preview_close", { tabId: tab }); await heard("events closed"); await tool("preview_recording_stop", {}, "stop after close");
    // people change an agent's tab
    tab = (await tool("preview_open", { url: P + "/look", reuseExistingTab: false })).tabId; events.length = 0;
    await js(tab, "document.cookie='a=1; max-age=9999';document.title='Changed';window.kept=1;document.cookie"); await heard("events title");
    await call("preview.adjust", { threadId: T, tabId: tab, colorScheme: "dark", zoomFactor: 0.5 }); await wait(400); await js(tab, "[innerWidth,innerHeight,matchMedia('(prefers-color-scheme: dark)').matches]");
    await call("preview.adjust", { threadId: T, tabId: tab, hardReload: true }); await wait(500); await js(tab, "[typeof window.kept,document.cookie]");
    await call("preview.adjust", { threadId: T, tabId: tab, clear: "cookies" }); await wait(500); await js(tab, "[typeof window.kept,document.cookie]"); await call("preview.adjust", { threadId: T, tabId: tab, clear: "cache" });
    await call("preview.resize", { threadId: T, tabId: tab, viewport: { _tag: "preset", width: 375, height: 667, presetId: "iphone-se" } }); await wait(400); await js(tab, "[innerWidth,innerHeight]");
    await call("preview.open", { threadId: T, tabId: tab }); await heard("events adjusted"); await call("preview.close", { threadId: T, tabId: tab }); await wait(200); await tool("preview_status", { tabId: tab }); await call("preview.close", { threadId: T });
    // profiles
    await call("preview.reportProfiles", { profiles: [{ id: "work", name: "Work", kind: "persistent" }, { id: "own", name: "Own things", kind: "persistent" }], defaultProfileId: "own" });
    const inProfile = async (note, more) => { const t = (await tool("preview_open", { url: P + "/two", show: false, reuseExistingTab: false, ...more }, note)).tabId; await js(t, "[document.cookie,document.cookie='who=me; max-age=9999',document.cookie]"); return t; };
    await call("preview.clearProfile", { profileId: "own" }); await call("preview.clearProfile", { profileId: "work" });
    tab = await inProfile("default profile"); await tool("t3_preview_close", { tabId: tab }); tab = await inProfile("named profile", { profileId: "own things" }); await inProfile("another profile", { profileId: "work" });
    events.length = 0; await call("preview.clearProfile", { profileId: "own" }); await heard("events cleared", 700); await tool("preview_status", { tabId: tab }); await js(tab, "document.cookie"); await inProfile("cleared profile");
    await call("preview.clearProfile", { profileId: "incognito" }); await call("preview.reportProfiles", { profiles: [], defaultProfileId: "work" }); await tool("preview_open", { profileId: "own", reuseExistingTab: false }, "forgotten profile");
    await call("preview.reportProfiles", { profiles: [{ id: "work", name: "Work", kind: "persistent" }], defaultProfileId: "work" }); await call("preview.close", { threadId: T }); events.length = 0;
    // a program on this computer opens a page
    const post = async (note, body, more = {}) => { const r = await fetch(s.base + "/api/preview/open", { method: "POST", headers: { ...h, ...more }, body }); say(`POST open ${note}`, `${r.status} ${await r.text()}`); };
    await post("", JSON.stringify({ threadId: T, url: P + "/two" })); await heard("events program", 700); await post("nonsense", "{"); await post("no url", JSON.stringify({ threadId: T })); await post("file", JSON.stringify({ threadId: T, url: "file:///etc/hosts" })); await post("text", "x", { "content-type": "text/plain" }); await post("nobody", "{}", { cookie: "" });
    await tool("t3_preview_list"); await call("preview.close", { threadId: T }); events.length = 0;
    // a deleted thread takes its tabs along
    let project; s.stream("orchestration.subscribeShell", {}, (v) => { project ??= (v.snapshot ?? v).projects?.[0]?.id; }); for (let i = 0; i < 30 && !project; i++) await wait(100);
    const dead = randomUUID(), made = await s.call("orchestration.dispatchCommand", { type: "thread.create", commandId: randomUUID(), threadId: dead, projectId: project, title: "Dead", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null, createdAt: new Date().toISOString(), createdBy: "user", creationSource: "web" }); say("thread", made._tag);
    if (made._tag !== "Success") say("thread refused", made); await s.call("preview.open", { threadId: dead, url: P + "/two" }); events.length = 0; say("delete", (await s.call("orchestration.dispatchCommand", { type: "thread.delete", commandId: randomUUID(), threadId: dead }))._tag); await heard("events deleted", 1000); say("left", (await s.call("preview.list", { threadId: dead })).value?.sessions);
    // a session that is signed out loses its streams
    const text = execFileSync(new URL("./lab.sh", import.meta.url).pathname, [lab, `pair-${which}`], { encoding: "utf8" }), credential = which === "orig" ? text.match(/"credential":\s*"([^"]+)"/)[1] : text.match(/token=(\w+)/)[1];
    const other = (await fetch(s.base + "/api/auth/browser-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential }) })).headers.get("set-cookie").split(";")[0];
    let clients; s.stream("subscribeAuthAccess", {}, (v) => { clients ??= v.payload?.clientSessions; }); for (let i = 0; i < 30 && !clients; i++) await wait(100); const mine = clients.filter((c) => !c.current).sort((x, y) => (x.issuedAt < y.issuedAt ? 1 : -1))[0];
    tab = (await s.call("preview.open", { threadId: T, runtime: "server", url: P + "/two" })).value.tabId; const sock = async (path) => { const w = new WebSocket(s.base.replace("http", "ws") + path, { headers: { cookie: other } }); w.onclose = (e) => { w.closed = `${e.code} ${e.reason}`; }; w.onerror = () => {}; w.n = 0; w.onmessage = () => { w.n++; }; for (let i = 0; i < 300 && w.readyState === 0; i++) await wait(10); return w; };
    const v = await sock(`/api/preview-stream/ws?threadId=${T}&tabId=${encodeURIComponent(tab)}`), tun = await sock(`/api/preview/tunnel?port=${echo.address().port}`); await wait(500); say("both there", `${v.n > 3} ${v.readyState} ${tun.readyState}`);
    const r = await fetch(s.base + "/api/auth/clients/revoke", { method: "POST", headers: h, body: JSON.stringify({ sessionId: mine?.sessionId }) }); say("revoke", `${r.status} ${await r.text()}`); await wait(1600); say("stream closed", v.closed ?? "open"); say("tunnel closed", tun.closed ?? "open");
  } catch (e) { say("FAILED", e.stack); }
  await s.call("preview.close", { threadId: T }); s.close(); return out;
}
if (only) { console.log((await run(only)).join("\n")); process.exit(0); }
const [x, y] = [await run("orig"), await run("blood")]; let bad = 0;
for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) { bad++; console.log(`orig  ${x[i]}\nblood ${y[i]}\n`); }
console.log(`${x.length} compared, ${bad} differ`); process.exit(bad ? 1 : 0);
