// Runs one sign-in, session and OAuth scenario against both lab servers and prints where they differ.
//   node harness/access.mjs LAB [--show]
import http from "node:http";
import { createHash, generateKeyPairSync, sign, randomUUID, randomBytes } from "node:crypto";

import { session } from "./t3.mjs";

const [lab, show] = process.argv.slice(2);
const b64 = (v) => Buffer.from(v).toString("base64url");
const sha = (v) => createHash("sha256").update(v).digest("base64url");
const EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange", ACCESS = "urn:ietf:params:oauth:token-type:access_token", CODE = "urn:t3:params:oauth:token-type:environment-bootstrap";
const form = (o) => new URLSearchParams(o).toString();
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

class Key {
  constructor() { this.pair = generateKeyPairSync("ec", { namedCurve: "P-256" }); this.jwk = this.pair.publicKey.export({ format: "jwk" }); const { crv, kty, x, y } = this.jwk; this.thumb = sha(JSON.stringify({ crv, kty, x, y })); }
  proof(method, url, { token, iat = Math.floor(Date.now() / 1000), jti = randomUUID(), header = {}, tamper } = {}) {
    const { crv, kty, x, y } = this.jwk;
    const text = `${b64(JSON.stringify({ typ: "dpop+jwt", alg: "ES256", jwk: { kty, crv, x, y }, ...header }))}.${b64(JSON.stringify({ htm: method, htu: url, jti, iat, ...(token ? { ath: sha(token) } : {}) }))}`;
    const s = sign("sha256", Buffer.from(text), { key: this.pair.privateKey, dsaEncoding: "ieee-p1363" });
    if (tamper) s[10] ^= 1;
    return `${text}.${s.toString("base64url")}`;
  }
}

function clean(text, base) {
  return String(text).replaceAll(base, "BASE").replaceAll(new URL(base).host, "HOST").replaceAll(encodeURIComponent(base), "BASE")
    .replace(/t3_session_[\w]+/g, "COOKIE").replace(/"traceId":"\w+"/g, '"traceId":"T"')
    .replace(/[\w-]{40,}\.[\w-]{20,}/g, "TOKEN").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/\w{3}, \d\d \w{3} \d{4} [\d:]+ GMT/g, "DATE")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "UUID").replace(/\b[2-9A-HJ-NP-Z]{12}\b/g, "PAIRCODE")
    .replace(/\b[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}\b/g, "VERIFY").replace(/"proofKeyThumbprint":"[^"]+"/g, '"proofKeyThumbprint":"JKT"').replace(/"expires_in":\d+/g, (m) => `"expires_in":~${Math.round(Number(m.slice(13)) / 60)}m`);
}
// Key order is free, so compare with sorted keys.
const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;

async function run(which) {
  const log = [];
  try { await steps(which, log); } catch (e) { log.push(["stopped", e.stack]); }
  return log;
}
async function steps(which, log) {
  const { base, cookie } = await session(lab, which), port = Number(new URL(base).port);
  const ask = (method, path, { body, headers = {}, json, type } = {}) => new Promise((ok, bad) => {
    const data = json !== undefined ? JSON.stringify(json) : body;
    const h = { host: `127.0.0.1:${port}`, "user-agent": UA, ...(json !== undefined ? { "content-type": "application/json" } : type ? { "content-type": type } : {}), ...(data !== undefined ? { "content-length": Buffer.byteLength(data) } : {}), ...headers };
    for (const k in h) if (h[k] === null) delete h[k];
    const r = http.request({ host: "127.0.0.1", port, method, path, headers: h, agent: false }, (res) => { let t = ""; res.setEncoding("utf8"); res.on("data", (d) => (t += d)); res.on("end", () => { let j; try { j = JSON.parse(t); } catch {} ok({ status: res.statusCode, headers: res.headers, text: t, json: j }); }); });
    r.on("error", bad); r.end(data);
  });
  const note = (name, r, extra = []) => {
    const h = {}; for (const k of ["content-type", "cache-control", "pragma", "www-authenticate", "set-cookie", "location", "referrer-policy", "content-security-policy", "x-content-type-options", "x-frame-options", ...extra]) if (r.headers?.[k] !== undefined) h[k] = clean(r.headers[k], base);
    let body = clean(r.text, base); try { body = JSON.stringify(sorted(JSON.parse(body.replace(/:~(\d+m)/g, ':"$1"')))); } catch {}
    log.push([name, `${r.status} ${JSON.stringify(h)} ${body}`]); return r;
  };
  const me = { cookie };
  const pairing = async (json, headers = me) => (await ask("POST", "/api/auth/pairing-token", { json, headers })).json;
  const signIn = (credential, headers = {}) => ask("POST", "/api/auth/browser-session", { json: { credential }, headers });
  const jar = (r) => ({ cookie: r.headers["set-cookie"][0].split(";")[0] });
  const token = (o, headers = {}) => ask("POST", "/oauth/token", { body: form({ grant_type: EXCHANGE, requested_token_type: ACCESS, ...o }), type: "application/x-www-form-urlencoded", headers });
  const spend = (code, more = {}, headers) => token({ subject_token: code, subject_token_type: CODE, ...more }, headers);

  // Start from a clean slate, so lists are comparable.
  await ask("POST", "/api/auth/clients/revoke-others", { headers: me });
  const open = async (query, headers) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?orchestrationProtocol=2&ackWindow=4${query}`, { headers });
    const s = { ws, got: [], closed: undefined };
    ws.onmessage = (e) => { for (const m of [JSON.parse(e.data)].flat()) { if (m._tag === "Chunk") { s.got.push(...m.values); ws.send(JSON.stringify({ _tag: "Ack", requestId: m.requestId })); } } };
    ws.onclose = (e) => { s.closed = `${e.code} ${e.reason}`; };
    s.ok = await new Promise((r) => { ws.onopen = () => r(true); ws.onerror = () => r(false); });
    return s;
  };
  const watch = await open("", me);
  watch.ws.send(JSON.stringify({ _tag: "Request", id: 1, tag: "subscribeAuthAccess", payload: {}, headers: [] }));
  await pause(300);
  const events = async (name) => { await pause(250); log.push([`events: ${name}`, watch.got.splice(0).map((v) => JSON.stringify(sorted(JSON.parse(clean(JSON.stringify(v), base))))).join("\n    ")]); };
  await events("snapshot");

  // Session state and origins
  note("state, signed out", await ask("GET", "/api/auth/session"));
  note("state, signed in", await ask("GET", "/api/auth/session", { headers: me }));
  for (const [n, h] of Object.entries({ "other port": { origin: "http://127.0.0.1:9" }, own: { origin: base }, desktop: { origin: "t3code://app" }, "same-origin": { origin: "http://x.test", "sec-fetch-site": "same-origin" }, forwarded: { origin: "https://a.test", "x-forwarded-host": "a.test, b" }, null: { origin: "null" } })) note(`origin ${n}`, await ask("GET", "/api/auth/session", { headers: { ...me, ...h } }));
  for (const [n, h] of Object.entries({ bearer: { authorization: "Bearer nope" }, "bearer empty": { authorization: "Bearer  " }, basic: { authorization: "Basic eA==" }, dpop: { authorization: "DPoP nope" }, "bad cookie": { cookie: cookie.slice(0, -3) + "AAA" }, "third part": { cookie: cookie + ".x" } })) note(`refused ${n}`, await ask("POST", "/api/auth/websocket-ticket", { headers: h }));

  // Browser sign-in
  for (const json of [{}, { credential: "" }, { credential: "  " }, { credential: 5 }, { credential: "NOPE" }, [], { credential: "ABCD-EFGH-JKLM" }]) note(`sign in ${JSON.stringify(json)}`, await ask("POST", "/api/auth/browser-session", { json }));
  note("sign in, not json", await ask("POST", "/api/auth/browser-session", { body: "{", type: "application/json" }));
  note("sign in, wrong type", await ask("POST", "/api/auth/browser-session", { body: "a=b", type: "application/x-www-form-urlencoded" }));
  const p1 = note("pair with label", await ask("POST", "/api/auth/pairing-token", { json: { label: "Phone" }, headers: me })).json;
  await events("pair");
  const typed = p1.credential.toLowerCase().replace(/(.{4})/g, "$1-");
  const s1 = note("sign in, typed code", await signIn(typed));
  note("code is spent", await signIn(p1.credential));
  await events("sign in");
  const p2 = await pairing({}), s2 = note("sign in again replaces", await signIn(p2.credential, jar(s1)));
  await events("replace");
  note("replaced session", await ask("POST", "/api/auth/websocket-ticket", { headers: jar(s1) }));
  note("https cookie", await signIn((await pairing({ label: "tls" })).credential, { "x-forwarded-proto": "https", "x-forwarded-for": "1.2.3.4, 100.64.0.7" }));
  await events("https");

  // Pairing payloads
  for (const json of [{ scopes: [] }, { scopes: ["access:read", "access:read"] }, { scopes: ["nope"] }, { scopes: ["relay:configure"] }, { scopes: ["review:write"] }, { label: " " }, { label: 3 }, { bindToSessionKey: true }, { bindToSessionKey: false }, { access: "auto" }, { access: "read-only", label: "L" }, { access: "nope" }, { access: "full-access", purpose: "peer-link" }, { purpose: "peer-link" }, { purpose: "x" }, { scopes: ["access:read", "orchestration:read"], label: "two" }]) note(`pair ${JSON.stringify(json)}`, await ask("POST", "/api/auth/pairing-token", { json, headers: me }));
  await events("pair payloads");

  // Scopes
  const narrow = jar(await signIn((await pairing({ scopes: ["orchestration:read", "access:write"] })).credential));
  note("pair beyond own scopes", await ask("POST", "/api/auth/pairing-token", { json: {}, headers: narrow }));
  const reader = jar(await signIn((await pairing({ scopes: ["orchestration:read"] })).credential));
  note("pair without access:write", await ask("POST", "/api/auth/pairing-token", { json: {}, headers: reader }));
  note("revoke without access:write", await ask("POST", "/api/auth/clients/revoke-others", { headers: reader }));
  note("read only state", await ask("GET", "/api/auth/session", { headers: reader }));
  await events("narrow");

  // Links
  const p3 = await pairing({ label: "gone" });
  note("revoke link", await ask("POST", "/api/auth/pairing-links/revoke", { json: { id: p3.id }, headers: me }));
  note("revoke link twice", await ask("POST", "/api/auth/pairing-links/revoke", { json: { id: p3.id }, headers: me }));
  note("revoke link, no id", await ask("POST", "/api/auth/pairing-links/revoke", { json: {}, headers: me }));
  note("revoked code", await signIn(p3.credential));
  await events("revoke link");

  // Tickets and sockets
  for (const use of ["", "/rpc", "/media", "/other"]) note(`ticket${use}`, await ask("POST", `/api/auth/websocket-ticket${use}`, { headers: me }));
  const ticket = async (use, headers) => (await ask("POST", `/api/auth/websocket-ticket${use}`, { headers })).json.ticket;
  const up = (query, headers = {}) => ask("GET", `/ws?${query}`, { headers });
  note("ws, old protocol", await up(""));
  note("ws, no credential", await up("orchestrationProtocol=2"));
  note("ws, media ticket", await up(`orchestrationProtocol=2&wsTicket=${await ticket("/media", me)}`));
  note("ws, bad ticket", await up("orchestrationProtocol=2&wsTicket=a.b"));
  note("ws, session as ticket", await up(`orchestrationProtocol=2&wsTicket=${cookie.split("=")[1]}`));
  note("ticket as bearer", await ask("POST", "/api/auth/websocket-ticket", { headers: { authorization: `Bearer ${await ticket("/rpc", me)}` } }));
  const viaTicket = await open(`&wsTicket=${await ticket("/rpc", jar(s2))}`);
  const second = await open("", jar(s2));
  log.push(["sockets open", `${viaTicket.ok} ${second.ok}`]);
  await events("two sockets");
  second.ws.close(); await events("one closes");
  const id2 = (await ask("GET", "/api/auth/session", { headers: jar(s2) })).json.sessionId, mine = (await ask("GET", "/api/auth/session", { headers: me })).json.sessionId;
  note("revoke own session", await ask("POST", "/api/auth/clients/revoke", { json: { sessionId: mine }, headers: me }));
  note("revoke client", await ask("POST", "/api/auth/clients/revoke", { json: { sessionId: id2 }, headers: me }));
  note("revoke client twice", await ask("POST", "/api/auth/clients/revoke", { json: { sessionId: id2 }, headers: me }));
  await events("revoke client"); await pause(300);
  log.push(["revoked socket", String(viaTicket.closed)]);
  note("revoked session", await ask("POST", "/api/auth/websocket-ticket", { headers: jar(s2) }));

  // Token exchange
  note("token, json", await ask("POST", "/oauth/token", { json: {} }));
  note("token, empty form", await token({}));
  note("token, bad device", await spend("x", { client_device_type: "fridge" }));
  note("token, bad code", await spend("x"));
  for (const scope of ["", "bad\\scope", "nope", "review:write", "access:read  x"]) note(`token, scope "${scope}"`, await spend((await pairing({ label: "s" })).credential, { scope }));
  const p4 = await pairing({ scopes: ["orchestration:read"] });
  note("token, scope not granted", await spend(p4.credential, { scope: "access:read" }));
  const t1 = note("token, some scopes", await spend(p4.credential, { scope: "orchestration:read access:read orchestration:read", client_label: "CLI", client_os: "Plan 9", client_device_type: "bot" })).json;
  note("bearer state", await ask("GET", "/api/auth/session", { headers: { authorization: `bearer ${t1.access_token}` } }));
  await events("bearer");

  // DPoP
  const key = new Key(), other = new Key(), url = `${base}/oauth/token`;
  const p5 = await pairing({ label: "bound" });
  for (const [n, d] of Object.entries({ "not a jwt": "x", "empty part": "a..b", method: key.proof("GET", url), url: key.proof("POST", `${base}/other`), old: key.proof("POST", url, { iat: Math.floor(Date.now() / 1000) - 400 }), future: key.proof("POST", url, { iat: Math.floor(Date.now() / 1000) + 400 }), tampered: key.proof("POST", url, { tamper: true }), typ: key.proof("POST", url, { header: { typ: "jwt" } }), blank: " " })) note(`proof ${n}`, await spend(p5.credential, {}, { dpop: d }));
  const used = key.proof("POST", url);
  const t2 = note("bound token", await spend(p5.credential, {}, { dpop: used })).json;
  await events("bound");
  note("proof replayed", await spend((await pairing({})).credential, {}, { dpop: used }));
  const at = `${base}/api/auth/websocket-ticket/rpc`, bound = (k, o = {}, path = at) => ({ authorization: `DPoP ${t2.access_token}`, dpop: k.proof("POST", path, { token: t2.access_token, ...o }) });
  note("bound as bearer", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: { authorization: `Bearer ${t2.access_token}` } }));
  note("bound, no proof", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: { authorization: `DPoP ${t2.access_token}` } }));
  note("bound, other key", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: bound(other) }));
  note("bound, other token", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: { ...bound(key), dpop: key.proof("POST", at, { token: "x" }) } }));
  note("unbound as dpop", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: { authorization: `DPoP ${t1.access_token}` } }));
  const h = bound(key);
  const bt = note("bound ticket", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: h })).json.ticket;
  note("bound ticket replayed", await ask("POST", "/api/auth/websocket-ticket/rpc", { headers: h }));
  note("ws, bound ticket, no proof", await up(`orchestrationProtocol=2&wsTicket=${bt}`));
  const bs = await open(`&wsTicket=${bt}&dpop=${key.proof("GET", `${base}/ws`, { token: bt })}`);
  log.push(["bound socket", String(bs.ok)]);
  await events("bound socket");
  note("bound pairing", await ask("POST", "/api/auth/pairing-token", { json: { bindToSessionKey: true, label: "mine" }, headers: bound(key, {}, `${base}/api/auth/pairing-token`) }));
  await events("bound pairing");
  const renewal = (k, tok = t2.access_token, more = {}) => token({ subject_token: tok, subject_token_type: ACCESS, ...more }, k ? { dpop: k.proof("POST", url) } : {});
  note("renew, no proof", await renewal(null));
  note("renew, with scope", await renewal(key, t2.access_token, { scope: "access:read" }));
  note("renew, other key", await renewal(other));
  note("renew, not renewable", await renewal(key, t1.access_token));
  const t3 = note("renew", await renewal(key)).json;
  await events("renew");
  const idb = JSON.parse(Buffer.from(t3.access_token.split(".")[0], "base64url")).sid;
  note("revoke bound client", await ask("POST", "/api/auth/clients/revoke", { json: { sessionId: idb }, headers: me }));
  await events("revoke bound"); await pause(200);
  log.push(["bound socket after revoke", String(bs.closed)]);
  note("renew revoked", await renewal(key, t3.access_token));

  // Devices
  note("approve unknown device", await ask("POST", "/api/auth/connect-devices/approve", { json: { pairingLinkId: "x" }, headers: me }));
  note("revoke unknown device", await ask("POST", "/api/auth/connect-devices/revoke", { json: { proofKeyThumbprint: "x" }, headers: me }));

  // OAuth for MCP clients
  for (const p of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server"]) { note(`GET ${p}`, await ask("GET", p)); note(`GET ${p} https`, await ask("GET", p, { headers: { "x-forwarded-proto": "https", host: "box.example" } })); }
  const register = (json) => ask("POST", "/oauth/mcp/register", { json });
  const back = "http://localhost:9999/cb";
  for (const json of [{}, { redirect_uris: [] }, { redirect_uris: ["http://evil.test/"] }, { redirect_uris: ["ftp://x"] }, { redirect_uris: ["not a url"] }, { redirect_uris: ["https://a.test/#frag"] }, { redirect_uris: [back], client_name: "x".repeat(200) }, { redirect_uris: Array(11).fill(back) }, { redirect_uris: ["https://a.test/" + "x".repeat(600)] }, { redirect_uris: [back], token_endpoint_auth_method: "client_secret_basic" }, { redirect_uris: [back], grant_types: ["implicit"] }, { redirect_uris: [back], client_name: "" }, { redirect_uris: [back], client_name: 5 }]) { const r = await register(json); if (r.json?.client_id) r.text = r.text.replaceAll(r.json.client_id, "CLIENT").replace(/"client_id_issued_at":\d+/, '"client_id_issued_at":0'); note(`register ${JSON.stringify(json).slice(0, 90)}`, r); }
  const reg = async (json) => { const r = await register(json); return r.json.client_id; };
  const client = await reg({ client_name: "Agent <b>", redirect_uris: [back, "https://claude.ai/api/mcp/auth_callback"] });
  const verifier = randomBytes(32).toString("base64url"), good = { response_type: "code", client_id: client, redirect_uri: back, code_challenge: sha(verifier), code_challenge_method: "S256", state: "st&1", resource: `${base}/mcp`, scope: "orchestration:read" };
  const hide = (r) => { r.text = r.text.replaceAll(client, "CLIENT").replaceAll(encodeURIComponent(client), "CLIENT"); if (r.headers.location) r.headers.location = r.headers.location.replaceAll(encodeURIComponent(client), "CLIENT").replace(good.code_challenge, "CHALLENGE").replace(/code=[\w-]+/, "code=C"); return r; };
  const authorize = (o) => ask("GET", `/oauth/mcp/authorize?${form(Object.fromEntries(Object.entries({ ...good, ...o }).filter(([, v]) => v !== null)))}`);
  note("authorize", hide(await authorize({})));
  for (const o of [{ client_id: "x" }, { client_id: null }, { redirect_uri: "http://localhost:1/cb" }, { redirect_uri: null }, { redirect_uri: "http://localhost:5555/cb" }, { response_type: "token" }, { code_challenge: null }, { code_challenge: "short" }, { code_challenge_method: "plain" }, { state: null }, { resource: "https://other.test/mcp" }, { resource: null }, { scope: "nope" }, { scope: null }]) note(`authorize ${JSON.stringify(o)}`, hide(await authorize(o)));
  const query = (o = {}) => Object.fromEntries(Object.entries({ ...good, ...o }).filter(([, v]) => v !== null));
  const approval = (headers = {}, o = {}) => ask("POST", "/oauth/mcp/approval", { json: query(o), headers });
  const mask = (r) => { r.text = r.text.replace(/"csrfToken":"[^"]+"/, '"csrfToken":"CSRF"'); return hide(r); };
  note("approval, signed out", mask(await approval()));
  note("approval, signed in", mask(await approval(me)));
  note("approval, reader", mask(await approval(reader)));
  note("approval, bad client", mask(await approval(me, { client_id: "x" })));
  note("approval, junk", mask(await ask("POST", "/oauth/mcp/approval", { json: { a: 1 } })));
  const decide = (decision, headers = me, o = {}) => ask("POST", "/oauth/mcp/decision", { json: { authorization: query(o), decision }, headers });
  const code = (r) => { const c = new URL(r.json.redirectTo).searchParams.get("code"); return c; };
  const shown = (r) => { r.text = r.text.replace(/code=[^&"]+/, "code=C"); return r; };
  note("deny", shown(await decide({ _tag: "deny" })));
  const csrf = (await approval(me)).json?.csrfToken;
  note("approve, bad csrf", await decide({ _tag: "browser-session", access: "auto", csrfToken: "x" }));
  note("approve, signed out", await decide({ _tag: "browser-session", access: "auto", csrfToken: csrf }, {}));
  note("approve, bad code", await decide({ _tag: "pairing-code", access: "auto", code: "NOPE" }));
  note("approve, code for another level", await decide({ _tag: "pairing-code", access: "full-access", code: (await pairing({ access: "auto" })).credential }));
  note("approve, narrow code", await decide({ _tag: "pairing-code", access: "full-access", code: (await pairing({ scopes: ["orchestration:read"] })).credential }));
  note("decision, junk", await decide({ _tag: "x" }));
  const a1 = await decide({ _tag: "browser-session", access: "auto", csrfToken: csrf }); const c1 = a1.json?.redirectTo ? code(a1) : "none"; note("approve in the browser", shown(a1));
  const a2 = await decide({ _tag: "pairing-code", access: "read-only", code: (await pairing({ access: "read-only" })).credential }, {}); const c2 = a2.json?.redirectTo ? code(a2) : "none"; note("approve with a code", shown(a2));
  const redeem = (o) => ask("POST", "/oauth/mcp/token", { body: form(Object.fromEntries(Object.entries({ grant_type: "authorization_code", client_id: client, redirect_uri: back, code_verifier: verifier, resource: `${base}/mcp`, ...o }).filter(([, v]) => v !== null))), type: "application/x-www-form-urlencoded" });
  for (const o of [{ code: "x" }, { code: null }, { code: c1, grant_type: "password" }, { code: c1, client_id: null }, { code: c1, client_id: "x" }]) note(`mcp token ${JSON.stringify(o).slice(0, 60).replace(c1, "C")}`, await redeem(o));
  const m1 = note("mcp token", await redeem({ code: c1 })).json;
  note("mcp code twice", await redeem({ code: c1 }));
  note("mcp token, wrong verifier", await redeem({ code: c2, code_verifier: "w".repeat(50) }));
  note("mcp code after a wrong try", await redeem({ code: c2 }));
  await events("mcp");
  note("mcp token elsewhere", await ask("POST", "/api/auth/websocket-ticket", { headers: { authorization: `Bearer ${m1?.access_token}` } }));
  const revoke = (o) => ask("POST", "/oauth/mcp/revoke", { body: form(o), type: "application/x-www-form-urlencoded" });
  note("mcp revoke, no token", await revoke({}));
  note("mcp revoke, unknown", await revoke({ token: "x", client_id: client }));
  note("mcp revoke, a browser's token", await revoke({ token: cookie.split("=")[1], client_id: client }));
  note("mcp revoke", await revoke({ token: m1?.access_token ?? "x", client_id: client }));
  await events("mcp revoke");

  // Everything else goes
  note("revoke others", await ask("POST", "/api/auth/clients/revoke-others", { headers: me }));
  await events("revoke others");
  for (const [m, p] of [["POST", "/api/auth/session"], ["POST", "/api/nope"], ["PUT", "/index.html"], ["DELETE", "/"], ["POST", "/oauth/mcp/nope"]]) note(`${m} ${p}`, await ask(m, p));
  watch.ws.close();
}

const [a, b] = [await run("orig"), await run("blood")];
let same = 0, off = 0;
for (let i = 0; i < Math.max(a.length, b.length); i++) {
  if (a[i]?.[1] === b[i]?.[1]) { same++; if (show) console.log(`= ${a[i][0]}\n    ${a[i][1]}`); continue; }
  off++; console.log(`x ${a[i]?.[0] ?? b[i]?.[0]}\n  orig  ${a[i]?.[1]?.slice(0, 3000)}\n  blood ${b[i]?.[1]?.slice(0, 3000)}`);
}
console.log(`${same} same, ${off} different`);
process.exit(off ? 1 : 0);
