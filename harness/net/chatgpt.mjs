// A made-up ChatGPT sign-in (auth.openai.com) and its model list (api.openai.com/v1/models). LABDIR/mode.json's "chatgpt" picks what goes wrong.
// The person's browser is harness/accounts-chatgpt.mjs: it opens the authorization address here and follows the redirect.
import { readFileSync } from "node:fs"; import { createHash, generateKeyPairSync, sign } from "node:crypto";
const mode = () => { try { return JSON.parse(readFileSync(`${process.argv[2]}/mode.json`, "utf8")).chatgpt ?? "ok"; } catch { return "ok"; } };
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }), ec = generateKeyPairSync("ec", { namedCurve: "P-256" }), other = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url"), base = "https://auth.openai.com", SHARE = "chatgpt.tokens.use.direct";
const jwt = (claims, m) => {
  const alg = m === "ec" ? "ES256" : "RS256", head = `${b64({ alg, kid: m === "unknown" ? "k9" : m === "ec" ? "e1" : "r1", typ: "JWT" })}.${b64(claims)}`;
  return `${head}.${(m === "ec" ? sign("sha256", Buffer.from(head), { key: ec.privateKey, dsaEncoding: "ieee-p1363" }) : sign("sha256", Buffer.from(head), m === "forged" ? other.privateKey : rsa.privateKey)).toString("base64url")}`;
};
const levels = ["low", "medium", "high"].map((effort) => ({ effort, description: `${effort} effort` }));
export default { hosts: ["auth.openai.com", "api.openai.com"], async handle(q, s) {
  const m = mode();
  if (q.host === "api.openai.com") {
    if (q.path !== "/v1/models") return undefined;
    return m === "catalog" ? { status: 500, body: {} } : { body: { models: [
      { slug: "gpt-5.4", display_name: "GPT 5.4 (ChatGPT)", visibility: "list" }, { slug: "gpt-9-lab", display_name: "GPT 9 Lab", visibility: "list", default_reasoning_level: "medium", supported_reasoning_levels: levels },
      { slug: "gpt-plain", display_name: "Plain", visibility: "list", default_reasoning_level: null }, { slug: "gpt-hidden", display_name: "Hidden", visibility: "hide" }] } };
  }
  s.codes ??= {}; s.apps ??= {}; s.n ??= 0;
  if (q.path === "/.well-known/openid-configuration") return m === "down" ? { status: 503, body: {} } : m === "gone" ? { status: 404, body: {} } : { body: { issuer: m === "issuer" ? "https://evil.invalid" : base, authorization_endpoint: `${base}/api/accounts/authorize`, token_endpoint: `${m === "origin" ? "https://evil.invalid" : base}/oauth/token`, jwks_uri: `${base}/jwks`, ...(m === "noRevoke" ? {} : { revocation_endpoint: `${base}/oauth/revoke` }) } };
  if (q.path === "/jwks") return m === "jwks" ? { status: 500, body: {} } : { body: { keys: [{ ...rsa.publicKey.export({ format: "jwk" }), kid: "r1", use: "sig", alg: "RS256" }, { ...ec.publicKey.export({ format: "jwk" }), kid: "e1", use: "sig", alg: "ES256" }] } };
  if (q.path === "/api/accounts/authorize") {
    const p = Object.fromEntries(q.query), who = p.lab_account ?? "ann", fresh = p.client_id === "dynamic_agent_client", id = fresh ? `oaiapp_${who}_${++s.n}` : p.client_id, code = `code-${++s.n}`;
    s.apps[id] ??= who; s.codes[code] = { ...p, client_id: id, who: p.lab_account ?? s.apps[id] };
    const back = new URL(p.redirect_uri); if (p.lab_error) back.searchParams.set("error", p.lab_error); else back.searchParams.set("code", code); if (fresh && !p.lab_error && m !== "noClient") back.searchParams.set("client_id", id); back.searchParams.set("state", p.state);
    return { status: 302, headers: { location: back.toString() }, body: "" };
  }
  if (q.path === "/oauth/revoke") return m === "revoke400" ? { status: 400, body: {} } : m === "revoke500" ? { status: 500, body: {} } : { body: "" };
  if (q.path !== "/oauth/token") return { status: 404, body: {} };
  const f = Object.fromEntries(new URLSearchParams(q.body));
  const errors = { expired: [400, "invalid_grant"], client: [401, "invalid_client"], declined: [403, "access_denied"], busy: [400, "temporarily_unavailable"], odd: [400, "what"], reused: [400, "refresh_token_reused"] };
  if (errors[m]) return { status: errors[m][0], body: { error: errors[m][1] } };
  if (m === "html") return { body: "<html>" }; if (m === "html500") return { status: 500, body: "<html>" }; if (m === "400") return { status: 400, body: {} }; if (m === "empty") return { body: { token_type: "Bearer" } };
  const scope = m === "unshared" ? "openid profile email" : `openid profile email offline_access ${SHARE}`, n = ++s.n, life = m === "short" ? 60 : m === "dead" ? 1 : 3600;
  if (f.grant_type === "refresh_token") return { body: { access_token: `access-${n}`, ...(m === "noRefresh" ? {} : { refresh_token: `refresh-${n}` }), token_type: "Bearer", expires_in: 3600, scope, ...(m === "wait" ? { earliest_refresh_at: 4102444800 } : {}) } };
  const c = s.codes[f.code]; if (!c || c.client_id !== f.client_id || c.redirect_uri !== f.redirect_uri || createHash("sha256").update(f.code_verifier).digest("base64url") !== c.code_challenge) return { status: 400, body: { error: "invalid_grant" } };
  const now = Math.floor(Date.now() / 1000), claims = { iss: m === "badIss" ? "https://evil.invalid" : base, aud: m === "audList" ? [f.client_id, "x"] : m === "badAud" ? "x" : f.client_id, sub: `sub-${c.who}-${f.client_id}`, ...(m === "noMail" ? {} : { email: `${c.who}@example.invalid` }), nonce: m === "nonce" ? "x" : c.nonce, iat: now, ...(m === "noExp" ? {} : { exp: m === "late" ? now - 60 : m === "skew" ? now - 2 : now + 3600 }) };
  return { body: { access_token: `access-${n}`, ...(m === "noRefresh" ? {} : { refresh_token: `refresh-${n}` }), ...(m === "noId" ? {} : { id_token: jwt(claims, m) }), token_type: m === "mac" ? "mac" : "Bearer", expires_in: life, scope } };
} };
