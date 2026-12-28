// What T3 Connect does by itself: starts both lab servers on what `t3 connect` leaves behind, stops them, and compares what they asked the relay and what they kept.
//   node harness/cloud-start.mjs LAB [scenario...]        ORIGPORT and BLOODPORT are read from the lab.
import { readFileSync, writeFileSync, rmSync, existsSync, readdirSync, mkdirSync } from "node:fs"; import { dirname, join } from "node:path"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url";
import { labs } from "./t3.mjs"; import { mintPublic, peek } from "./net/relay.mjs"; import { verify } from "./cloud-verify.mjs";
const [lab, ...only] = process.argv.slice(2), L = join(labs, lab), sh = join(dirname(fileURLToPath(import.meta.url)), "lab.sh"), RELAY = "https://relay.t3.codes";
const pause = (ms) => new Promise((r) => setTimeout(r, ms)), read = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } }, notes = [];
const port = (w) => read(join(L, `${w}.port`)).trim(), dir = (w) => join(L, w, "userdata/secrets"), secret = (w, n) => join(dir(w), `${n}.bin`);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(f, ms) { const end = Date.now() + ms; for (;;) { const v = await f(); if (v || Date.now() > end) return v; await pause(250); } }
async function stop(w) { const f = join(L, `${w}.pid`), pid = +read(f); if (!pid || !alive(pid)) return "not running"; process.kill(pid, "SIGTERM"); const gone = await until(() => !alive(pid), 30000); rmSync(f, { force: true }); return gone ? "stopped" : "still runs"; }
const token = (ms) => JSON.stringify({ accessToken: "clerk-first", refreshToken: "refresh-lab", expiresAtEpochMs: Date.now() + ms, identity: "a@example.invalid" });
const tunnelled = (w) => ({ providerKind: "cloudflare_tunnel", connectorToken: Buffer.from(JSON.stringify({ file: join(L, "tunnels", `${w}.json`) })).toString("base64url"), tunnelId: `tunnel-${w}`, tunnelName: `t3-env-${w}` });
const link = (w) => ({ "cloud-linked-user-id": "user_lab", "cloud-relay-url": RELAY, "cloud-relay-issuer": RELAY, "cloud-relay-environment-credential": `credential-${w}`, "cloud-mint-ed25519-public-key": mintPublic });
const scenarios = {
  "wanted": { secrets: () => ({ "cloud-cli-desired-link": "managed", "cloud-cli-oauth-token": token(3600000) }), done: (w, asked) => existsSync(secret(w, "cloud-endpoint-confirmed-origin")) && asked().some((r) => r.host.includes("tunnel.invalid")) },
  "token about to end": { secrets: () => ({ "cloud-cli-desired-link": "publish_only", "cloud-cli-oauth-token": token(60000) }), done: (w) => existsSync(secret(w, "cloud-relay-environment-credential")) },
  "wanted without a sign-in": { secrets: () => ({ "cloud-cli-desired-link": "managed" }), wait: 35000 },
  "linked before": { secrets: (w) => ({ ...link(w), "cloud-endpoint-runtime-config": JSON.stringify(tunnelled(w)) }), done: (w, asked) => asked().some((r) => r.host.includes("tunnel.invalid")) },
  "tunnel lost": { rules: { registration: "recovery_required" }, secrets: (w) => ({ ...link(w), "cloud-endpoint-runtime-config": JSON.stringify(tunnelled(w)) }), done: (w, asked) => read(secret(w, "cloud-endpoint-runtime-config")).includes("-new") && asked().some((r) => r.host.includes("tunnel.invalid")) },
  "link removed": { rules: { fail: { "/tunnel/recovery": { status: 401, body: { _tag: "RelayAuthInvalidError", code: "auth_invalid", reason: "invalid_bearer", traceId: "t1" } } } }, secrets: (w) => ({ ...link(w), "cloud-endpoint-runtime-config": JSON.stringify(tunnelled(w)) }), done: (w) => existsSync(secret(w, "cloud-link-revoked")) },
  "asked someone": { rules: { host: "approved" }, secrets: (w) => ({ "cloud-host-request": JSON.stringify({ requestId: "hr_0123456789abcdef", relayUrl: RELAY, hostKeyThumbprint: "x", maskedAddress: "a***@example.invalid", status: "pending", expiresAt: "2027-01-01T00:00:00.000Z", lastError: null }) }), done: (w, asked) => read(secret(w, "cloud-host-request")).includes('"linked"') && asked().some((r) => r.host.includes("tunnel.invalid")) },
  "asked someone who said no": { rules: { host: "rejected" }, secrets: (w) => ({ "cloud-host-request": JSON.stringify({ requestId: "hr_0123456789abcdef", relayUrl: RELAY, hostKeyThumbprint: "x", maskedAddress: "a***@example.invalid", status: "pending", expiresAt: "2027-01-01T00:00:00.000Z", lastError: null }) }), done: (w) => read(secret(w, "cloud-host-request")).includes('"rejected"') },
};
const proof = (w, t) => { const p = peek(t), typ = JSON.parse(Buffer.from(t.split(".")[0], "base64url")).typ; notes.push({ which: w, typ, token: t, publicKey: JSON.parse(read(secret(w, "cloud-link-ed25519-key-pair"))).publicKey, issuer: p.iss, audience: p.aud }); return { typ, ...p, iat: 0, exp: p.exp - p.iat, ...(p.descriptor ? { descriptor: 0 } : {}), ...(p.challenge ? { challenge: "C" } : {}), ...(p.environmentPublicKey ? { environmentPublicKey: "KEY" } : {}) }; };
async function run(w, s) {
  const env = read(join(L, w, "userdata/environment-id")).trim(), log = join(L, `net.${w}.jsonl`), p = port(w);
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null).replaceAll(env, "ENV").replaceAll(`localHttpPort":${p}`, 'localHttpPort":0').replaceAll(`localHttpPort\\":${p}`, 'localHttpPort\\":0').replaceAll(`127.0.0.1:${p}`, "127.0.0.1:0").replace(new RegExp(`-${w}\\b(?!in)`, "g"), "-SIDE").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "UUID").replace(/(connectorToken\\?":\\?")[\w-]+/g, "$1TOKEN").replace(/clerk-SIDE-\d+/g, "clerk-SIDE-N").replace(/(expiresAtEpochMs\\?":)[\d.]+/g, "$10").replace(/code_verifier=[\w-]+/, "code_verifier=V"));
  await stop(w); for (const f of readdirSync(dir(w))) if (/^cloud-(?!link-ed25519)/.test(f)) rmSync(join(dir(w), f));
  for (const [n, v] of Object.entries(s.secrets(w))) writeFileSync(secret(w, n), v, { mode: 0o600 });
  let from = read(log).length; const raw = () => read(log).slice(from).split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => /relay|clerk|tunnel\.invalid/.test(r.host));
  const shown = () => clean([...new Set(raw().map((r) => { let b = r.body; try { b = JSON.parse(b); if (b.proof) b.proof = proof(w, b.proof); } catch {} return JSON.stringify({ method: r.method, host: r.host, path: r.path, auth: r.headers.authorization, dpop: !!r.headers.dpop, body: b }).replaceAll(/"jti":"[^"]+"/g, '"jti":0'); }))].map((x) => JSON.parse(x)));
  const kept = () => clean(Object.fromEntries(readdirSync(dir(w)).filter((f) => f.startsWith("cloud-") && !f.includes("ed25519-key-pair")).sort().map((f) => [f, read(join(dir(w), f))])));
  execFileSync(sh, [lab, w, p], { stdio: "ignore" });
  const ok = s.done ? await until(() => s.done(w, raw), 75000) : (await pause(s.wait), true); await pause(1500);
  const up = { reached: !!ok, asked: shown(), kept: kept() }; from = read(log).length;
  const how = await stop(w); return { up, down: { how, asked: shown(), kept: kept() } };
}
let bad = 0, good = 0, all = 0;
for (const [name, s] of Object.entries(scenarios)) {
  if (only.length && !only.includes(name)) continue;
  writeFileSync(join(L, "relay.json"), JSON.stringify(s.rules ?? {}));
  const [a, b] = await Promise.all(["orig", "blood"].map((w) => run(w, s)));
  // Now: some notes last a minute.
  const list = notes.splice(0), checked = list.length ? verify(L, list) : []; good += checked.filter((r) => r === "ok").length; all += checked.length;
  checked.forEach((r, i) => { if (r !== "ok") { bad++; console.log(`${list[i].which} ${list[i].typ}: ${r}`); } });
  for (const at of ["up", "down"]) for (const k of Object.keys(a[at])) { const x = JSON.stringify(a[at][k]), y = JSON.stringify(b[at][k]); if (x === y) console.log(`same ${name}, ${at}: ${k}${process.env.SHOW ? " " + x : ""}`); else { bad++; let i = 0; while (x[i] === y[i]) i++; i = Math.max(0, i - 100); console.log(`DIFFERENT ${name}, ${at}: ${k}\n   orig  ${x.slice(i, i + 700)}\n   blood ${y.slice(i, i + 700)}`); } }
}
rmSync(join(L, "relay.json"), { force: true });
console.log(`${bad} different; the original's code accepts ${good} of ${all} signed notes`);
for (const w of ["orig", "blood"]) execFileSync(sh, [lab, w, port(w)], { stdio: "ignore" });
