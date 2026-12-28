// A made-up T3 Connect relay, the tunnel addresses it hands out, public DNS and Clerk. What it answers can be changed per lab
// in LABDIR/relay.json: { "fail": { "/tunnel/recovery": { "status": 503, "body": {} } }, "dns": 3, "edge": 530, "edgeBody": "error code: 1033" }.
import { createPrivateKey, createPublicKey, sign, randomUUID } from "node:crypto"; import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"; import { join } from "node:path";
const lab = process.argv[2] ?? "/nowhere", b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
/** The relay's own signing key, the same in every lab. */
export const mint = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.alloc(32, 7)]), format: "der", type: "pkcs8" });
export const mintPublic = createPublicKey(mint).export({ type: "spki", format: "pem" });
export const jwt = (typ, payload, key = mint) => { const t = `${b64({ alg: "EdDSA", typ })}.${b64(payload)}`; return `${t}.${sign(null, Buffer.from(t), key).toString("base64url")}`; };
export const peek = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url"));
const now = () => Math.floor(Date.now() / 1000), rules = () => { try { return JSON.parse(readFileSync(join(lab, "relay.json"), "utf8")); } catch { return {}; } };
const USER = "user_lab", challenge = (extra = {}) => jwt("t3-link-challenge+jwt", { iss: "https://relay.t3.codes", jti: randomUUID(), iat: now(), exp: now() + 300, ...extra });
export const tunnel = (side, env, origin) => {
  const file = join(lab, "tunnels", `${side}.json`), hostname = `lab-${side}.tunnel.invalid`; mkdirSync(join(lab, "tunnels"), { recursive: true });
  writeFileSync(file, JSON.stringify({ hostname, service: `http://${origin.localHttpHost}:${origin.localHttpPort}` }));
  return { endpoint: { httpBaseUrl: `https://${hostname}`, wsBaseUrl: `wss://${hostname}`, providerKind: "cloudflare_tunnel" }, runtime: { providerKind: "cloudflare_tunnel", connectorToken: b64({ file }), tunnelId: `tunnel-${side}`, tunnelName: `t3-env-${side}` } };
};
const linked = (q, proof, managed) => {
  const p = peek(proof), t = managed ? tunnel(q.side, p.environmentId, p.origin) : null;
  return { ok: true, cloudUserId: USER, environmentId: p.environmentId, endpoint: t?.endpoint ?? p.endpoint, endpointRuntime: t?.runtime ?? null, relayIssuer: "https://relay.t3.codes", environmentCredential: `credential-${q.side}`, cloudMintPublicKey: mintPublic };
};
export default {
  hosts: ["relay.t3.codes", "clerk.t3.codes", "1.1.1.1", "*.tunnel.invalid"],
  handle(q, s) {
    const r = rules();
    if (q.host === "1.1.1.1") return { body: { Status: r.dns ?? 0 } };
    if (q.host.endsWith(".tunnel.invalid")) return { status: r.edge ?? 200, body: r.edgeBody ?? {} };
    for (const [end, answer] of Object.entries(r.fail ?? {})) if (q.path.endsWith(end)) return answer;
    if (q.host === "clerk.t3.codes") {
      if (q.path === "/oauth/device_authorization") { s.polls = { ...s.polls, [q.side]: 0 }; return { body: { device_code: "device-lab", user_code: "LAB-CODE", verification_uri: "https://clerk.t3.codes/device", expires_in: 60, interval: 1 } }; }
      // Someone types the code after two looks.
      if (q.body?.includes("device_code=") && ++s.polls[q.side] < 3) return { status: 400, body: { error: "authorization_pending" } };
      if (q.path === "/oauth/token") return { body: { access_token: `clerk-${q.side}-${(s.tokens = (s.tokens ?? 0) + 1)}`, refresh_token: "refresh-lab", expires_in: 86400, token_type: "Bearer", scope: "openid profile email offline_access" } };
      return;
    }
    const m = q.path.split("/").slice(2);
    if (q.path === "/v1/client/environment-link-challenges") return { body: { challenge: challenge(), expiresAt: new Date(Date.now() + 300000).toISOString() } };
    if (q.path === "/v1/client/environment-links") return { body: linked(q, q.json().proof, q.json().managedTunnelsEnabled) };
    if (m[0] === "client" && m[1] === "environment-links" && q.method === "DELETE") return { body: { ok: true } };
    if (m[0] === "environments") {
      const rest = m.slice(2).join("/");
      if (rest === "tunnel/recovery") { const b = q.json(); tunnel(q.side, m[1], b.origin); return { body: { ok: true, status: r.registration ?? "ready", tunnelId: b.tunnelId } }; }
      if (rest === "tunnel") { const t = tunnel(q.side, m[1], q.json().origin); return { body: { ok: true, endpoint: t.endpoint, endpointRuntime: { ...t.runtime, tunnelId: `tunnel-${q.side}-new` } } }; }
      if (rest === "link-preferences") return { body: q.json() };
      if (rest === "live-activity-preference") return { body: { ok: true } };
      if (rest === "hooks/wake") return { body: { pending: true } };
      if (rest.endsWith("/agent-activity")) return { body: { ok: true, deliveries: [] } };
    }
    if (m[0] === "host-requests") {
      const id = m[1] ?? "hr_0123456789abcdef", view = (status) => ({ body: { requestId: id, status, expiresAt: new Date(Date.now() + 1800000).toISOString(), challenge: status === "approved" ? challenge() : null } });
      if (!m[1]) return view("pending");
      if (m[2] === "poll") return view(r.host ?? "pending");
      if (m[2] === "cancel") return view("cancelled");
      if (m[2] === "link") return { body: linked(q, q.json().proof, true) };
    }
  },
};
