// Compares the MCP gateway of both servers of a lab: mcpGateway.*, /mcp/up/*, provider.mcpSignIn.*, notices and what agents are given.
//   node harness/gateway.mjs LAB [part ...]     parts: settings relay agent variables renewal codex; SHOW=1 prints every answer
import { connect, labs } from "./t3.mjs"; import { serve } from "./fake-mcp.mjs"; import { randomUUID } from "node:crypto"; import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"; import { DatabaseSync } from "node:sqlite"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const [lab, ...parts] = process.argv.slice(2), L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), project = "11111111-1111-4111-8111-111111111111";
const wanted = (p) => !parts.length || parts.includes(p), statuses = `${L}/claude-mcp.json`;
const order = (v) => Array.isArray(v) ? v.map(order) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, order(v[k])])) : v;
const both = await Promise.all(["orig", "blood"].map(async (w) => ({ w, s: await connect(lab, w), port: readFileSync(`${L}/${w}.port`, "utf8").trim(), m: await serve({ expires: 3600 }), other: await serve({ open: true }), elsewhere: await serve() })));
const clean = (v, x) => {
  let t = typeof v === "string" ? v : JSON.stringify(order(v)) ?? "undefined";
  for (const [k, m] of [["M", x.m], ["OTHER", x.other], ["ELSE", x.elsewhere]]) t = t.replaceAll(m.base, k).replaceAll(m.base.slice(7), k).replaceAll(encodeURIComponent(m.base), k);
  for (const [k, id] of Object.entries(x.ids ?? {})) if (id) t = t.replaceAll(id, k);
  return t.replaceAll(`127.0.0.1:${x.port}`, "T3").replace(/"stack":"(?:[^"\\]|\\.)*"/g, '"stack":""').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "UUID").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/127\.0\.0\.1(:|%3A)\d{5}/g, "LOCAL")
    .replace(/(state|code_challenge|code_verifier|code)=[\w-]+/g, "$1=RANDOM").replace(/(node:run|provider-thread|provider-session|provider-turn|run|node):[\w-]{22}/g, "$1:ID").replace(/(client|access|refresh)-\d+/g, "$1-N").replace(/Bearer [\w.-]{30,}/g, "TOKEN");
};
let same = 0, differ = 0;
const show = (name, a, b) => { if (process.env.SHOW) console.log(`${name}: ${a.slice(0, 900)}`); if (a === b) return same++; differ++; let i = 0; while (a[i] === b[i]) i++; console.log(`DIFFERS ${name}\n  orig  ${a.slice(Math.max(0, i - 200), i + 400)}\n  blood ${b.slice(Math.max(0, i - 200), i + 400)}`); };
const each = (f) => Promise.all(both.map(f));
const compare = async (name, f) => { const r = await each(async (x) => { try { return clean(await f(x), x); } catch (e) { return `threw ${e.message}`; } }); show(name, ...r); };
const call = (x, tag, payload) => Promise.race([x.s.call(tag, payload), sleep(20000).then(() => "no answer")]);
const settings = async (x, patch) => { const r = await x.s.call("server.updateSettings", { patch }); if (r._tag !== "Success") throw new Error(JSON.stringify(r)); return r.value; };
const http = (url, more = {}) => ({ transport: { type: "http", url, ...more } });
const read = (x) => { try { return JSON.parse(readFileSync(`${L}/${x.w}/userdata/settings.json`, "utf8")); } catch { return {}; } };
const kept = (x) => { const d = `${L}/${x.w}/userdata/secrets`; return readdirSync(d).filter((f) => f.startsWith("mcp-client-oauth-")).sort().map((f) => JSON.parse(readFileSync(`${d}/${f}`, "utf8"))).filter((g) => [x.m, x.elsewhere].some((m) => g.url.startsWith(m.base))).map((g) => ({ ...g, ...(g.expiresAt ? { expiresAt: `in ${Math.round((g.expiresAt - Date.now()) / 60000)} min` } : {}) })); };
const mode = (x) => { const d = `${L}/${x.w}/userdata/secrets`; return readdirSync(d).filter((f) => f.startsWith("mcp-client-oauth-")).map((f) => (statSync(`${d}/${f}`).mode & 0o777).toString(8)); };
const signIn = async (x, server = "docs", more = {}) => { const r = await call(x, "mcpGateway.signIn.start", { server, ...more }); if (r._tag !== "Success") return r; return call(x, "mcpGateway.signIn.complete", { server, callbackUrl: (server === "docs" ? x.m : x.elsewhere).approve(r.value.authorizationUrl), ...more }); };
// Asked of the fake server since the last time, without what each HTTP client adds by itself.
const heard = (x, m = x.m) => m.asked.splice(0).map((q) => [q.method, q.path, Object.fromEntries(Object.entries(q.headers).filter(([k]) => !["host", "connection", "accept-encoding", "accept-language", "sec-fetch-mode", "content-length", "transfer-encoding", "user-agent"].includes(k))), q.path === "/token" || q.path === "/register" ? q.body : q.body.length]);

rmSync(statuses, { force: true });
await each(async (x) => { const now = read(x); await settings(x, { mcpGatewayEnabled: false, disabledSkills: [], dismissedMcpSignIns: [], mcpServers: Object.fromEntries(Object.keys(now.mcpServers ?? {}).map((k) => [k, null])) }); });
const catalogue = (x) => ({ docs: http(x.m.url, { headers: [{ name: "X-Team", value: "blue" }, { name: "X-Key", value: "hush", sensitive: true }] }), open: http(x.other.url), insecure: http("http://plain.invalid/mcp"), local: { transport: { type: "stdio", command: process.execPath, args: [fileURLToPath(new URL("./fake-mcp.mjs", import.meta.url)), "--one"], env: [{ name: "FAKE_VALUE", value: "secret", sensitive: true }] } }, off: { enabled: false, ...http(x.elsewhere.url) } });

if (wanted("settings")) {
  await compare("no servers", (x) => call(x, "mcpGateway.servers", {}));
  await compare("save servers", async (x) => (await settings(x, { mcpServers: catalogue(x) })).mcpServers);
  await compare("labs off", (x) => call(x, "mcpGateway.servers", {}));
  await compare("start, labs off", (x) => call(x, "mcpGateway.signIn.start", { server: "docs" }));
  await each((x) => settings(x, { mcpGatewayEnabled: true }));
  await each((x) => { x.m.asked.length = 0; });
  await compare("servers", (x) => call(x, "mcpGateway.servers", {}));
  await compare("project's servers", (x) => call(x, "mcpGateway.servers", { projectId: project }));
  await compare("unknown project's servers", (x) => call(x, "mcpGateway.servers", { projectId: "none" }));
  await compare("icons", (x) => call(x, "mcpGateway.serverIcons", {}));
  for (const server of ["none", "open", "insecure", "local", "off", "t3-code", "Bad Name"]) await compare(`start ${server}`, (x) => call(x, "mcpGateway.signIn.start", { server }));
  await compare("complete before start", (x) => call(x, "mcpGateway.signIn.complete", { server: "docs", callbackUrl: "http://127.0.0.1:1/callback?code=a&state=b" }));
  await each((x) => { x.m.asked.length = 0; });
  await compare("start", async (x) => { const r = await call(x, "mcpGateway.signIn.start", { server: "docs" }); x.page = r.value?.authorizationUrl; return r; });
  await compare("asked at start", heard);
  const finish = (name, f) => compare(`complete ${name}`, (x) => call(x, "mcpGateway.signIn.complete", { server: "docs", callbackUrl: f(x) }));
  await finish("not an address", () => "not an address"); await finish("elsewhere", () => "https://a.invalid/callback?code=1&state=2"); await finish("no scheme", (x) => x.m.approve(x.page).replace("http://", "").replace(/state=[\w-]+/, "state=no"));
  await finish("wrong state", (x) => x.m.approve(x.page, { state: "no" })); await finish("declined", (x) => x.m.approve(x.page).replace(/code=[\w-]+/, "error=access_denied")); await finish("error", (x) => x.m.approve(x.page).replace(/code=[\w-]+/, "error=other"));
  await finish("wrong code", (x) => x.m.approve(x.page).replace(/code=[\w-]+/, "code=wrong"));
  await each((x) => { x.m.asked.length = 0; });
  await finish("good", (x) => ` ${x.m.approve(x.page).replace("http://", "")}#more `);
  await compare("asked at the end", heard); await compare("kept", kept); await compare("file mode", mode);
  await finish("twice", (x) => x.m.approve(x.page));
  await compare("signed in", (x) => call(x, "mcpGateway.servers", {}));
  await compare("asked for the icon", (x) => heard(x).filter((q) => q[1] === "/mcp"));
  await compare("sign out of nothing", (x) => call(x, "mcpGateway.signOut", { server: "none" }));
  await compare("removing from project", async (x) => [await call(x, "mcpGateway.signOut", { server: "docs", removingFrom: project }), kept(x).length]);
  await compare("sign out", async (x) => [await call(x, "mcpGateway.signOut", { server: "docs" }), kept(x)]);
  // How servers differ in the sign-in they offer.
  for (const [name, opts, oauth] of [["no registration", { register: false }], ["own client", { register: false }, { clientId: "mine" }], ["client refused", { refuseClient: true }], ["issued secret", { issue: true }], ["old greeting", { old: true }], ["greeting in events", { events: true }], ["no metadata", { lost: true }], ["basic only", { basic: true, register: false, clients: { "mi ne": "s:e%c" } }, { clientId: "mi ne", clientSecret: { value: "s:e%c", sensitive: true } }], ["wrong secret", { register: false, clients: { mine: "right" } }, { clientId: "mine", clientSecret: { value: "wrong", sensitive: true } }], ["rejected", { refuse: "access_denied" }], ["odd error", { refuse: "<b>" }], ["broken", { refuse: "server_error", refuseStatus: 500 }]]) {
    await each(async (x) => { Object.assign(x.m.opts, { old: undefined, events: undefined, register: undefined, refuseClient: undefined, issue: undefined, lost: undefined, basic: undefined, clients: undefined, refuse: undefined, refuseStatus: undefined }, opts); await settings(x, { mcpServers: { docs: http(`${x.m.url}?v=${name.replace(/ /g, "-")}`, oauth ? { oauth } : {}) } }); x.m.asked.length = 0; });
    await compare(`${name}: status`, async (x) => (await call(x, "mcpGateway.servers", {})).value?.servers.find((s) => s.name === "docs"));
    await compare(`${name}: sign in`, (x) => signIn(x)); await compare(`${name}: asked`, (x) => heard(x).filter((q) => !q[1].startsWith("/.well") && q[1] !== "/favicon.ico")); await compare(`${name}: kept`, kept); await compare(`${name}: icon`, (x) => call(x, "mcpGateway.serverIcons", {})); await each((x) => call(x, "mcpGateway.signOut", { server: "docs" }));
  }
  await each((x) => Object.assign(x.m.opts, { register: undefined, clients: undefined, refuse: undefined, refuseStatus: undefined, basic: undefined }));
  // A secret goes only where the user said.
  for (const [name, opts, oauth] of [["other issuer", (x) => ({ issuer: x.elsewhere.base }), () => ({ clientId: "mine", clientSecret: { value: "s", sensitive: true } })], ["trusted issuer", (x) => ({ issuer: x.elsewhere.base }), (x) => ({ clientId: "mine", issuer: x.elsewhere.base, clientSecret: { value: "s", sensitive: true } })], ["other token endpoint", (x) => ({ token: `${x.elsewhere.base}/token` }), () => ({ clientId: "mine", clientSecret: { value: "s", sensitive: true } })], ["trusted token endpoint", (x) => ({ token: `${x.elsewhere.base}/token` }), (x) => ({ clientId: "mine", tokenEndpoint: `${x.elsewhere.base}/token`, clientSecret: { value: "s", sensitive: true } })], ["plain token endpoint", () => ({ token: "http://plain.invalid/token" })]]) {
    await each(async (x) => { Object.assign(x.m.opts, { issuer: undefined, token: undefined }, opts(x)); await settings(x, { mcpServers: { docs: http(`${x.m.url}?t=${name.replace(/ /g, "-")}`, oauth ? { oauth: oauth(x) } : {}) } }); });
    await compare(`${name}: start`, (x) => call(x, "mcpGateway.signIn.start", { server: "docs" }));
  }
  await each((x) => Object.assign(x.m.opts, { issuer: undefined, token: undefined }));
  await each((x) => settings(x, { mcpServers: { docs: null } }));
}

if (wanted("settings")) {
  // A project's own servers, and a sign-in that is about to run out.
  const own = (x, mcpServers) => settings(x, { projectSettingsOverrides: { [project]: mcpServers === null ? null : { mcpServers } } });
  await each((x) => settings(x, { mcpGatewayEnabled: true, mcpServers: { docs: http(x.m.url), off: http(x.elsewhere.url) } }));
  await compare("project: save", async (x) => (await own(x, { docs: http(`${x.m.url}?own`), off: { enabled: false }, extra: http(x.m.url) })).projectSettingsOverrides?.[project]);
  await compare("project: servers", (x) => call(x, "mcpGateway.servers", { projectId: project })); await compare("project: environment's servers", (x) => call(x, "mcpGateway.servers", {})); await compare("project: icons", (x) => call(x, "mcpGateway.serverIcons", {}));
  for (const server of ["docs", "off", "extra", "none"]) await compare(`project: sign in ${server}`, async (x) => { const r = await call(x, "mcpGateway.signIn.start", { server, projectId: project }); return r._tag === "Success" ? [r, await call(x, "mcpGateway.signIn.complete", { server, projectId: project, callbackUrl: x.m.approve(r.value.authorizationUrl) })] : r; });
  await compare("project: signed in", async (x) => [await call(x, "mcpGateway.servers", { projectId: project }), await call(x, "mcpGateway.servers", {}), kept(x).map((g) => g.url).sort()]);
  for (const [name, more] of [["removed from the environment", { removingFrom: null }], ["removed from the project", { projectId: project, removingFrom: project }], ["outright", { projectId: project }]]) for (const server of ["extra", "docs"]) await compare(`project: sign out ${server} ${name}`, async (x) => [await call(x, "mcpGateway.signOut", { server, ...more }), kept(x).map((g) => g.url).sort()]);
  await compare("project: remove", async (x) => (await own(x, null)).projectSettingsOverrides?.[project] ?? null);
  await each((x) => { x.m.opts.expires = 60; x.m.opts.keep = true; }); await compare("short: sign in", (x) => signIn(x)); await each((x) => { x.m.asked.length = 0; });
  await compare("short: used", async (x) => { const r = await call(x, "mcpGateway.servers", {}); return [r, kept(x), x.m.asked.filter((q) => q.path === "/token").map((q) => q.body)]; });
  await each((x) => { x.m.opts.expires = 3600; x.m.opts.keep = undefined; }); await each((x) => call(x, "mcpGateway.signOut", { server: "docs" }));
}

const thread = async (x, text = "hello", more = {}) => {
  const id = randomUUID(); x.ids = { ...x.ids, THREAD: id };
  const r = await x.s.call("orchestration.launchThread", { commandId: `launch:${randomUUID()}`, projectId: project, threadId: id, title: "Gateway", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: randomUUID(), text, attachments: [] }, ...more });
  if (r._tag !== "Success") throw new Error(JSON.stringify(r)); return id;
};
const state = async (x) => (x.p = (await x.s.call("orchestration.getThreadProjection", { threadId: x.ids.THREAD })).value);
const settle = async (x, runs = 1) => { for (let i = 0; i < 100; i++) { await sleep(100); const p = await state(x); if (p?.runs?.filter((r) => ["completed", "failed", "interrupted"].includes(r.status)).length >= runs) { x.ids.PROVIDER = p.providerThreads.at(-1)?.id; return p; } } throw new Error(`${x.w}: the turn did not end`); };
const say = async (x, text) => { const had = x.p.runs.length; const r = await x.s.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: `m:${randomUUID()}`, threadId: x.ids.THREAD, messageId: randomUUID(), text, attachments: [], dispatchMode: { type: "start_immediately" }, createdBy: "user", creationSource: "web" }); if (r._tag !== "Success") throw new Error(JSON.stringify(r)); return had + 1; };
const given = (x) => JSON.parse(readFileSync(`${L}/agent.${x.port}.servers.json`, "utf8"));
const mark = (x) => { x.at = existsSync(`${L}/agent.${x.port}.servers.json`) ? statSync(`${L}/agent.${x.port}.servers.json`).mtimeMs : 0; };
const fresh = async (x, text, more) => { mark(x); await thread(x, text, more); for (let i = 0; i < 100; i++) { await sleep(100); if (existsSync(`${L}/agent.${x.port}.servers.json`) && statSync(`${L}/agent.${x.port}.servers.json`).mtimeMs > x.at) break; } x.given = given(x); return x.given; };
const up = async (x, method, { path = "/mcp/up/docs", headers = {}, verb = "POST", body, ms = 0, signal } = {}) => {
  const r = await fetch(`http://127.0.0.1:${x.port}${path}`, { method: verb, headers: { ...(x.given?.["t3-code"]?.headers ?? {}), ...(verb === "POST" ? { "content-type": "application/json", accept: "application/json, text/event-stream" } : {}), ...headers }, ...(verb === "POST" ? { body: body ?? JSON.stringify({ jsonrpc: "2.0", id: 1, method }) } : {}), redirect: "manual", signal });
  x.session = r.headers.get("mcp-session-id") ?? x.session;
  const h = Object.fromEntries([...r.headers].filter(([k]) => !["date", "connection", "keep-alive", "content-length", "transfer-encoding", "vary"].includes(k)));
  if (!ms) return [r.status, h, await r.text()];
  let text = ""; const began = Date.now(), reader = r.body.getReader(), d = new TextDecoder(); let ended = "open";
  while (Date.now() - began < ms) { const v = await Promise.race([reader.read().catch(() => ({ done: "cut" })), sleep(ms - (Date.now() - began))]); if (!v) break; if (v.done) { ended = "ended"; break; } text += d.decode(v.value); }
  if (ended === "open") reader.cancel().catch(() => {}); return [r.status, h, text, ended];
};
const rows = (x, sql, ...a) => { const db = new DatabaseSync(`${L}/${x.w}/userdata/statev2.sqlite`, { readOnly: true }); const r = db.prepare(sql).all(...a); db.close(); return r; };
const notices = async (x) => (await state(x)).turnItems.filter((i) => i.type === "system_notice" && i.mcpSignIn);

if (wanted("relay")) {
  await each(async (x) => { x.m.opts.keepSessions = undefined; await settings(x, { mcpGatewayEnabled: true, mcpServers: catalogue(x) }); });
  await compare("signed in for the relay", (x) => signIn(x));
  await compare("agent is given", (x) => fresh(x, "slow"));
  await compare("stdio server works", (x) => { const c = x.given.local; const r = spawnSync(c.command, c.args, { input: '{"id":1,"method":"tools/call"}\n', env: c.env, encoding: "utf8", timeout: 5000 }); return r.stdout; });
  await each((x) => { x.m.asked.length = 0; });
  await compare("origin", (x) => up(x, "echo", { headers: { origin: "http://a.invalid" } }));
  for (const path of ["/mcp/up/", "/mcp/up", "/mcp/up/docs/more", "/mcp/up/none", "/mcp/up/open", "/mcp/up/%64ocs", "/mcp/up/docs?x=1", "/mcp/up/docs%2F"]) await compare(`path ${path}`, (x) => up(x, "initialize", { path }));
  for (const verb of ["PUT", "PATCH", "OPTIONS", "HEAD"]) await compare(verb, (x) => up(x, "", { verb }));
  for (const authorization of ["", "Bearer nope", "Basic abc"]) await compare(`authorization "${authorization}"`, (x) => up(x, "echo", { headers: { Authorization: authorization } }));
  await compare("unknown session", (x) => up(x, "echo", { headers: { "mcp-session-id": "nope" } }));
  await compare("lowercase bearer", (x) => up(x, "echo", { headers: { Authorization: x.given["t3-code"].headers.Authorization.replace("Bearer", "bearer ") } }));
  await compare("initialize", async (x) => { const r = await up(x, "initialize"); x.kept = x.session; return r; });
  await compare("heard by the server", (x) => heard(x));
  await compare("echo", (x) => up(x, "echo", { headers: { "mcp-session-id": x.kept, "mcp-protocol-version": "2025-06-18", "Mcp-Odd": "é".normalize("NFC") === "é" ? "odd" : "", "x-mine": "no", cookie: "a=b", "last-event-id": "7", "x-team": "red", accept: "*/*" } }));
  await compare("stream", (x) => up(x, "tools/list", { headers: { "mcp-session-id": x.kept } }));
  await compare("listen", (x) => up(x, "", { verb: "GET", ms: 700, headers: { accept: "text/event-stream", "mcp-session-id": x.kept } }));
  for (const m of ["redirect", "accepted", "nothing", "bare", "boom"]) await compare(m, (x) => up(x, m)); await compare("cut", (x) => up(x, "cut", { ms: 1500 }));
  await compare("not JSON", (x) => up(x, "", { body: "{" })); await compare("empty", (x) => up(x, "", { body: "" }));
  await compare("too long", (x) => up(x, "", { body: "x".repeat(8 * 1024 * 1024 + 1) }));
  await compare("no content type", (x) => up(x, "echo", { body: new Uint8Array(Buffer.from('{"id":1,"method":"echo"}')), headers: { "content-type": "" } }));
  await compare("goodbye", (x) => up(x, "", { verb: "DELETE", headers: { "mcp-session-id": x.kept } }));
  await compare("after goodbye", (x) => up(x, "echo", { headers: { "mcp-session-id": x.kept } }));
  await compare("hang-up reaches the server", async (x) => { await up(x, "slow", { ms: 400 }); for (let i = 0; i < 30 && x.m.open.size; i++) await sleep(100); return x.m.open.size; });
  // The server no longer takes the token: T3 renews it once, and asks for a new sign-in when that fails.
  await each((x) => { x.m.revoke(); x.m.asked.length = 0; });
  await compare("renewed", async (x) => [await up(x, "echo"), heard(x).map((q) => [q[1], q[3]]), kept(x)]);
  await each((x) => { x.m.opts.strict = true; x.m.asked.length = 0; });
  await compare("renewed in vain", async (x) => [await up(x, "initialize"), heard(x).map((q) => q[1]), await notices(x)]);
  await compare("notice", async (x) => { const a = await up(x, "tools/call"); await sleep(300); return [a, (await notices(x)).map(({ id, ...n }) => ({ id, ...n }))]; });
  await compare("notice again", async (x) => { await up(x, "tools/call"); await sleep(300); return (await notices(x)).length; });
  await compare("events of the notice", (x) => rows(x, "SELECT event_type, command_id, payload_json FROM orchestration_events WHERE stream_id = ? AND payload_json LIKE '%mcpSignIn%'", x.ids.THREAD).map((r) => ({ ...r, payload_json: JSON.parse(r.payload_json) })));
  await each((x) => { x.m.opts.strict = undefined; });
  await compare("signed in after that", (x) => signIn(x)); await compare("works after that", (x) => up(x, "echo"));
  // A stream ends when what it depends on changes.
  const ends = async (name, change) => compare(`${name} ends a stream`, async (x) => { const s = up(x, "slow", { ms: 4000 }); await sleep(500); const c = await change(x); const r = await s; return [r, c, await up(x, "echo")]; });
  await ends("another setting", (x) => settings(x, { mcpServers: { extra: http(x.other.url) } }).then(() => 0));
  await ends("an unrelated setting", (x) => settings(x, { dismissedMcpSignIns: ["docs"] }).then(() => 0));
  await each((x) => { x.m.revoke(); x.m.renew.clear(); });
  await compare("dismissed", async (x) => { const before = (await notices(x)).length; const a = await up(x, "tools/call"); await sleep(300); return [a, (await notices(x)).length - before]; });
  // One that runs out within the margin is renewed before it is used, by every call; one without an end is kept.
  await each((x) => { x.m.opts.expires = 60; }); await compare("short-lived: sign in", (x) => signIn(x)); await each((x) => { x.m.asked.length = 0; });
  await compare("short-lived: two calls", async (x) => { const r = [(await up(x, "echo"))[0], (await up(x, "echo"))[0]]; return [r, heard(x).filter((q) => q[1] === "/token" || q[1] === "/mcp").map((q) => q[1]), kept(x)]; });
  await each((x) => { x.m.opts.refuse = "server_error"; x.m.opts.refuseStatus = 503; }); await compare("short-lived: renewal fails", (x) => up(x, "echo")); await each((x) => { x.m.opts.refuse = undefined; x.m.opts.refuseStatus = undefined; });
  await each((x) => { x.m.opts.expires = undefined; }); await compare("endless: sign in", (x) => signIn(x)); await compare("endless", async (x) => [(await up(x, "echo"))[0], kept(x)]); await each((x) => { x.m.opts.expires = 3600; });
  await compare("signed in again", (x) => signIn(x)); await compare("no longer dismissed", (x) => read(x).dismissedMcpSignIns ?? []); await compare("works again", (x) => up(x, "echo"));
  await ends("signing out", (x) => call(x, "mcpGateway.signOut", { server: "docs" }));
  await compare("signed in once more", (x) => signIn(x)); await compare("works once more", (x) => up(x, "echo"));
  await ends("a changed server", (x) => settings(x, { mcpServers: { docs: http(x.m.url) } }).then(() => 0));
  await ends("the switch", (x) => settings(x, { mcpGatewayEnabled: false }).then(() => 0));
  await each(async (x) => { x.other.close(); x.other = await serve({}); await settings(x, { mcpGatewayEnabled: true, mcpServers: { docs: http(x.other.url) } }); const a = await call(x, "mcpGateway.signIn.start", { server: "docs" }); await call(x, "mcpGateway.signIn.complete", { server: "docs", callbackUrl: x.other.approve(a.value.authorizationUrl) }); });
  await each((x) => fresh(x, "slow")); await compare("another thread", (x) => up(x, "echo")); await each((x) => x.other.close()); await compare("unreachable", (x) => up(x, "echo"));
  await each(async (x) => { x.other = await serve({ open: true }); });
  await each((x) => x.s.call("orchestration.dispatchCommand", { type: "thread.delete", commandId: randomUUID(), threadId: x.ids.THREAD }));
}

if (wanted("agent")) {
  const failures = async (x) => { let v; const s = x.s.stream("subscribeServerConfig", {}, (e) => { if (e.config) v = e.config.providers; else if (e.payload?.providers) v = e.payload.providers; }); await sleep(1500); s.stop(); return v?.flatMap((p) => (p.mcpStartupFailures ?? []).map((f) => [p.instanceId, f])); };
  // Failures of an agent's own servers stay until they start or are switched off, so earlier runs' go first.
  await each(async (x) => { for (const [, f] of await failures(x)) await settings(x, { setAgentMcpServerOff: { name: f.name, off: true } }); await sleep(1500); for (const n of read(x).disabledAgentMcpServers ?? []) await settings(x, { setAgentMcpServerOff: { name: n, off: false } }); });
  await compare("no failures left", failures);
  await each(async (x) => { await settings(x, { mcpGatewayEnabled: true, dismissedMcpSignIns: [], mcpServers: { ...catalogue(x), extra: null } }); await signIn(x); });
  writeFileSync(statuses, JSON.stringify({ docs: { status: "connected" }, open: { status: "failed" }, own: { status: "needs-auth", auth: "https://own.invalid/authorize?state=1" }, bare: { status: "pending", auth: "" }, stuck: { status: "needs-auth", auth: "https://stuck.invalid/a", stuck: true }, "claude.ai Mail": { status: "needs-auth", scope: "claudeai" } }));
  await compare("agent's servers", (x) => fresh(x, "hello")); await each((x) => settle(x)); await sleep(1000);
  await compare("failures", failures);
  const start = (server, more = {}) => compare(`agent start ${server}`, (x) => call(x, "provider.mcpSignIn.start", { threadId: x.ids.THREAD, providerThreadId: x.ids.PROVIDER, server, ...more }));
  const finish = (server, callbackUrl) => compare(`agent complete ${server} ${typeof callbackUrl === "string" ? callbackUrl : ""}`, async (x) => call(x, "provider.mcpSignIn.complete", { threadId: x.ids.THREAD, providerThreadId: x.ids.PROVIDER, server, callbackUrl: typeof callbackUrl === "string" ? callbackUrl : await callbackUrl(x) }));
  await finish("own", "http://127.0.0.1/?code=good"); for (const s of ["own", "bare", "stuck", "none", "open", "local"]) await start(s);
  await start("own", { threadId: "none" }); await start("own", { providerThreadId: "none" });
  await finish("own", "http://[bad"); await finish("own", "127.0.0.1:9/?code=bad"); await finish("own", "127.0.0.1:9/?code=good"); await finish("stuck", "http://127.0.0.1:9/?code=good");
  await compare("failures after", failures);
  writeFileSync(statuses, JSON.stringify({ own: { status: "connected" } })); await start("own"); await finish("own", "http://127.0.0.1/?code=bad");
  // T3's own, through the agent's thread.
  await each((x) => call(x, "mcpGateway.signOut", { server: "docs" }));
  writeFileSync(statuses, JSON.stringify({ docs: { status: "needs-auth" } }));
  await compare("docs: agent's servers without a sign-in", (x) => fresh(x, "hello")); await each((x) => settle(x)); await sleep(1000); await compare("docs: failures", failures);
  await compare("docs: start", async (x) => { const r = await call(x, "provider.mcpSignIn.start", { threadId: x.ids.THREAD, providerThreadId: x.ids.PROVIDER, server: "docs" }); x.page = r.value?.authorizationUrl; return r; });
  await finish("docs", (x) => x.m.approve(x.page)); await compare("docs: failures after", failures);
  await compare("docs: sessions", async (x) => { await sleep(500); return (await state(x)).providerSessions.map((s) => s.status); });
  writeFileSync(statuses, JSON.stringify({ docs: { status: "connected" } }));
  await compare("docs: next message", async (x) => { mark(x); const n = await say(x, "hello again"); await settle(x, n); return given(x); });
  for (const stuck of [false, true]) {
    writeFileSync(statuses, JSON.stringify({ docs: { status: "connected", stuck } }));
    await compare(`docs: sign in while routed${stuck ? ", stuck" : ""}`, async (x) => { const r = await call(x, "provider.mcpSignIn.start", { threadId: x.ids.THREAD, providerThreadId: x.ids.PROVIDER, server: "docs" }); return [r, await call(x, "provider.mcpSignIn.complete", { threadId: x.ids.THREAD, providerThreadId: x.ids.PROVIDER, server: "docs", callbackUrl: x.m.approve(r.value.authorizationUrl) }), (await state(x)).providerSessions.map((s) => s.status)]; });
    await compare(`docs: sign in from settings while routed${stuck ? ", stuck" : ""}`, async (x) => [await signIn(x), (await state(x)).providerSessions.map((s) => s.status)]);
  }
  await compare("a changed server's failure", async (x) => { await settings(x, { mcpServers: { open: http(`${x.other.url}?new`) } }); await sleep(1500); return failures(x); });
  await compare("tool switches", async (x) => { mark(x); const r = await x.s.call("orchestration.dispatchCommand", { type: "thread.tool-overrides.set", commandId: randomUUID(), threadId: x.ids.THREAD, toolOverrides: { mcpServers: { docs: false, off: true }, skills: { a: false } } }); await settle(x, await say(x, "hello once more")); return [r._tag, given(x)]; });
  await each((x) => settings(x, { mcpServers: { docs: http(x.m.url, { oauth: { clientId: "mine", clientSecret: { value: "never", sensitive: true } } }) } }));
  await compare("client secret stays", (x) => fresh(x, "hello")); await each((x) => settle(x));
  await each((x) => settings(x, { mcpGatewayEnabled: false })); await compare("client secret given without the gateway", (x) => fresh(x, "hello")); await each((x) => settle(x));
  writeFileSync(statuses, JSON.stringify({ "set-servers": {} })); await compare("servers not taken", (x) => fresh(x, "hello")); await each((x) => settle(x)); await compare("failures of servers not taken", failures);
}
if (wanted("variables")) {
  // `${NAME}` in a server's settings, from the server's own environment and, for what that lacks, the login shell's.
  const profile = `${L}/home/.zprofile`, shell = (token) => writeFileSync(profile, `echo noise\nexport LAB_SCHEME=http LAB_TOKEN='${token}' LAB_EMPTY= LANG=other\n`);
  shell("first $x");
  const list = (x) => ({ docs: http(`\${LAB_SCHEME}${x.m.url.slice(4)}`, { headers: [{ name: "X-A", value: "a \${LAB_TOKEN} \${env:LAB_TOKEN} \${LANG} \${LAB_NONE:-spare} \${LAB_EMPTY:-empty} \${LAB_NONE:-}." }, { name: "X-B", value: "\${LAB_TOKEN}", sensitive: true }] }), blank: http(`${x.other.url}?\${LAB_EMPTY}`), unset: http(`${x.other.url}?\${LAB_NONE}`), odd: http(`${x.other.url}?\${a b}\${x\${LANG}}\${LANG`), local: { transport: { type: "stdio", command: "\${LAB_NONE:-/bin/echo}", args: ["\${LAB_TOKEN}"], env: [{ name: "A", value: "\${LAB_SCHEME}" }] } }, own: http(`${x.elsewhere.url}`, { oauth: { clientId: "\${LAB_SCHEME}", clientSecret: { value: "\${LAB_TOKEN}", sensitive: true } } }) });
  await each((x) => settings(x, { mcpGatewayEnabled: false, dismissedMcpSignIns: [], mcpServers: { ...Object.fromEntries(Object.keys(read(x).mcpServers ?? {}).map((k) => [k, null])), ...list(x) } }));
  await compare("variables: given", (x) => fresh(x, "hello")); await each((x) => settle(x));
  await each((x) => settings(x, { mcpGatewayEnabled: true })); await each((x) => { x.m.asked.length = 0; });
  await compare("variables: servers", (x) => call(x, "mcpGateway.servers", {})); await compare("variables: asked", (x) => heard(x).filter((q) => q[1] === "/mcp").slice(0, 1));
  await compare("variables: sign in", (x) => signIn(x)); await compare("variables: kept", kept); await compare("variables: start unset", (x) => call(x, "mcpGateway.signIn.start", { server: "unset" }));
  await compare("variables: routed", (x) => fresh(x, "slow")); await each((x) => { x.m.asked.length = 0; }); await compare("variables: relayed", async (x) => [await up(x, "echo"), heard(x)]);
  shell("second"); await sleep(5100);
  await compare("variables: relayed after a change", async (x) => [await up(x, "echo"), heard(x)]); await compare("variables: next session", (x) => fresh(x, "hello")); await each((x) => { x.m.asked.length = 0; }); await compare("variables: relayed with the new value", async (x) => [await up(x, "echo"), heard(x)]);
  for (const server of ["docs", "unset"]) await compare(`variables: sign out ${server}`, async (x) => [await call(x, "mcpGateway.signOut", { server }), kept(x)]);
  rmSync(profile, { force: true });
}
if (wanted("renewal")) {
  // Servers that take a connection and never answer: each is given up on after ten seconds, four at a time.
  const mute = (await import("node:net")).createServer((c) => c.on("error", () => {})).listen(0, "127.0.0.1"); await new Promise((r) => mute.once("listening", r));
  await each((x) => settings(x, { mcpGatewayEnabled: true, mcpServers: Object.fromEntries([...Object.keys(read(x).mcpServers ?? {}).map((k) => [k, null]), ...[1, 2, 3, 4].map((k) => [`mute${k}`, http(`http://127.0.0.1:${mute.address().port}/${k}`)])]) }));
  await compare("mute servers", async (x) => { const at = Date.now(); const r = await Promise.race([x.s.call("mcpGateway.servers", {}), sleep(60000)]); return [r, Math.round((Date.now() - at) / 5000)]; });
  await each((x) => settings(x, { mcpServers: Object.fromEntries([1, 2, 3, 4].map((k) => [`mute${k}`, null])) })); mute.close();
  // T3 renews a sign-in before it ends without anybody asking, at the earliest a minute after it began.
  await each(async (x) => { x.m.opts.expires = 310; x.m.opts.keep = undefined; await settings(x, { mcpGatewayEnabled: true, mcpServers: { docs: http(x.m.url) } }); });
  await compare("renewal: sign in", (x) => signIn(x)); await compare("renewal: routed", (x) => fresh(x, "hello")); await each((x) => settle(x)); await each((x) => { x.m.asked.length = 0; x.m.opts.expires = 3600; });
  await sleep(50000); await compare("renewal: not yet", (x) => heard(x).filter((q) => q[1] === "/token")); await sleep(20000);
  await compare("renewal: done", async (x) => [heard(x).filter((q) => q[1] === "/token").map((q) => q[3]), kept(x)]); await each((x) => call(x, "mcpGateway.signOut", { server: "docs" }));
}
if (wanted("codex")) {
  const codex = `${L}/codex-mcp.json`, put = (v) => writeFileSync(codex, JSON.stringify(v));
  const failures = async (x) => { let v; const s = x.s.stream("subscribeServerConfig", {}, (e) => { if (e.config) v = e.config.providers; else if (e.payload?.providers) v = e.payload.providers; }); await sleep(1500); s.stop(); return v?.flatMap((p) => (p.mcpStartupFailures ?? []).filter(() => p.instanceId === "codex")); };
  const given = async (x) => { rmSync(`${L}/codex.${x.port}.servers.json`, { force: true }); await thread(x, "hello", { modelSelection: { instanceId: "codex", model: "gpt-5.4" } }); await settle(x); return JSON.parse(readFileSync(`${L}/codex.${x.port}.servers.json`, "utf8")); };
  await each(async (x) => { await settings(x, { mcpGatewayEnabled: true, dismissedMcpSignIns: [], mcpServers: { ...catalogue(x), extra: null } }); await signIn(x); for (const f of await failures(x)) await settings(x, { setAgentMcpServerOff: { name: f.name, off: true } }); await sleep(1500); for (const n of read(x).disabledAgentMcpServers ?? []) await settings(x, { setAgentMcpServerOff: { name: n, off: false } }); });
  put({ docs: { status: "ready" }, open: { status: "failed" }, own: { status: "failed", reason: "reauthenticationRequired" }, "with.dot": { status: "failed" }, slowly: { status: "starting" }, "t3-code": { status: "failed" }, linked: { connected: true }, page: { page: "nonsense" }, far: { page: "https://codex.invalid/a?redirect_uri=http%3A%2F%2Ffar.invalid%3A81%2Fcb&state=s1" }, plain: { page: "https://codex.invalid/a" }, refuse: { refuse: true }, no: { fails: true } });
  await compare("codex: servers", given); await sleep(500); await compare("codex: failures", failures);
  const to = (x, more) => ({ threadId: x.ids.THREAD, providerThreadId: x.ids.PROVIDER, ...more });
  const start = (server) => compare(`codex: start ${server}`, async (x) => { const r = await call(x, "provider.mcpSignIn.start", to(x, { server })); x.page = r.value?.authorizationUrl; return r; });
  const finish = (server, name, f) => compare(`codex: complete ${server} ${name}`, (x) => call(x, "provider.mcpSignIn.complete", to(x, { server, callbackUrl: f(x) })));
  const back = (x, more = "code=1&state=s1") => `${new URL(x.page).searchParams.get("redirect_uri")}?${more}`;
  await finish("own", "too soon", () => "http://127.0.0.1/"); for (const n of ["linked", "page", "far", "plain", "refuse", "nobody"]) await start(n);
  await finish("far", "elsewhere", () => "http://far.invalid:81/cb?code=1&state=s1"); await finish("plain", "never started", () => "http://127.0.0.1/?code=1");
  await start("own"); await finish("own", "wrong state", (x) => back(x, "code=1&state=no")); await finish("own", "two codes", (x) => back(x, "code=1&code=2&state=s1")); await finish("own", "fragment", (x) => `${back(x)}#a`); await finish("own", "nonsense", () => "nonsense"); await finish("own", "good", (x) => back(x).replace("http://", "")); await finish("own", "again", (x) => back(x));
  await start("no"); await finish("no", "refused", (x) => back(x)); await compare("codex: failures after", failures);
  await start("docs"); await finish("docs", "good", (x) => x.m.approve(x.page)); put({ reload: { refuse: true } }); await start("docs"); await finish("docs", "without a reload", (x) => x.m.approve(x.page));
  await each((x) => settings(x, { mcpServers: { docs: http(x.m.url, { headers: [{ name: "X-Key", value: "hush", sensitive: true }], oauth: { clientId: "mine", clientSecret: { value: "never", sensitive: true } } }) } })); await compare("codex: client secret stays", given);
  await each((x) => settings(x, { mcpGatewayEnabled: false })); await compare("codex: without the gateway", given); rmSync(codex, { force: true });
}
rmSync(statuses, { force: true });
console.log(`${same} same, ${differ} different`); for (const x of both) { x.m.close(); x.other.close(); x.elsewhere.close(); } process.exit(differ ? 1 : 0);
