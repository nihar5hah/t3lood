// Runs the same `auth` commands with both programs on two new data directories and prints where
// they differ, first with no server, then with each server running: node harness/cli.mjs LAB PORT
// PORT and PORT + 1 must be free.
import { WORK } from "./where.mjs";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [lab, port] = [process.argv[2], Number(process.argv[3])];
const L = `${WORK}/run/labs/${lab}`, here = new URL("..", import.meta.url).pathname;
const env = { HOME: `${L}/home`, USER: "lab", PATH: `${L}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, TMPDIR: "/tmp", PWD: `${L}/proj`, T3CODE_TELEMETRY_ENABLED: "false", T3CODE_OTEL_SDK_DISABLED: "true" };
// The lab's internet (harness/net.mjs) must run: without it both servers would fetch from the real one.
const net = (s) => ({ T3_LAB_NET: fs.readFileSync(`${L}/net.${s}.port`, "utf8").trim() });
if (!port) throw new Error("usage: node harness/cli.mjs LAB PORT");
const sides = {
  orig: { dir: "/tmp/t3b-cli-orig", port, env: { ...env, ...net("orig"), NODE_OPTIONS: `--import=${here}harness/net-hook.mjs` }, argv: [process.execPath, `${WORK}/ref/app/apps/server/dist/bin.mjs`], serve: [] },
  blood: { dir: "/tmp/t3b-cli-blood", port: port + 1, env: { ...env, ...net("blood") }, argv: [`${here}build/t3b`], serve: ["--client", `${WORK}/ref/app/apps/server/dist/client`] },
};
const run = (s, args) => {
  const base = args.includes("--base-dir") ? [] : ["--base-dir", s.dir];
  try { return { code: 0, out: execFileSync(s.argv[0], [...s.argv.slice(1), ...args, ...base], { env: s.env, cwd: `${L}/proj`, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; }
  catch (e) { return { code: e.status, out: e.stdout, err: e.stderr }; }
};
const mask = (t) => t.replace(/eyJ[\w.-]+/g, "TOKEN").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID").replace(/20\d\d-[\d-]+T[\d:.]+Z/g, "TIME").replace(/("credential": "|Token: |token=|token%3D)\w+/g, "$1CODE").replace(/127\.0\.0\.1(:|%3A)\d+/g, "ADDRESS").replace(/(\]:|%5D%3A)\d+/g, "$1PORT").replace(/pid \d+/g, "pid N");
let same = 0, different = 0;
const compare = (name, a, b) => { if (process.argv[4]) console.log(name, "=>", a.slice(0, 300)); if (a === b) return void same++; different++; console.log(`DIFFERENT ${name}\n--- original\n${a}\n--- blood\n${b}`); };
/** Runs `args`, a list or a function of each side's memory, and keeps what `keep` reads from the output. */
const both = (name, args, keep) => {
  const got = Object.values(sides).map((s) => { const r = run(s, typeof args === "function" ? args(s) : args); if (keep) s[keep[0]] = keep[1](r.out); return `${r.code} ${mask(r.out)}`; });
  compare(name, ...got);
};
const id = (o) => JSON.parse(o).id ?? JSON.parse(o).sessionId;
const row = (dir, link, key) => {
  const db = new DatabaseSync(`${dir}/userdata/statev2.sqlite`), now = Date.now(), t = (ms) => new Date(now + ms).toISOString();
  db.prepare("insert into auth_pairing_links (id, credential, method, scopes, subject, label, proof_key_thumbprint, requires_connect_approval, requested_client_json, created_at, expires_at) values (?, ?, 'one-time-token', ?, 'cloud-connect', null, ?, 1, ?, ?, ?)")
    .run(link, `CODE${link}`, '["access:read"]', key, JSON.stringify({ label: "Phone", deviceType: "mobile", os: "iOS" }), t(0), t(600000));
  db.close();
};
const commands = (stage) => {
  both(`${stage}: pairing create`, ["auth", "pairing", "create", "--label", "desk", "--scope", "relay:configure", "--scope", "access:read", "--ttl", "2 hours", "--json"], ["link", id]);
  both(`${stage}: pairing list`, ["auth", "pairing", "list"]);
  both(`${stage}: pairing list --json`, ["auth", "pairing", "list", "--json"]);
  both(`${stage}: pairing revoke`, (s) => ["auth", "pairing", "revoke", s.link]);
  both(`${stage}: pairing revoke again`, (s) => ["auth", "pairing", "revoke", s.link]);
  both(`${stage}: session issue`, ["auth", "session", "issue", "--label", "bot 1", "--subject", "ci", "--scope", "terminal:read", "--json"], ["session", id]);
  both(`${stage}: session list`, ["auth", "session", "list"]);
  both(`${stage}: session list --json`, ["auth", "session", "list", "--json"]);
  both(`${stage}: session revoke`, (s) => ["auth", "session", "revoke", s.session]);
  both(`${stage}: session revoke again`, (s) => ["auth", "session", "revoke", s.session]);
  for (const s of Object.values(sides)) row(s.dir, `wait-${stage}`, `K1dp5cvu8_-${stage}`);
  both(`${stage}: device waiting`, ["auth", "connect-device", "list"]);
  both(`${stage}: device waiting --json`, ["auth", "connect-device", "list", "--json"]);
  const code = (o) => /^ {2}(\S+) {2}/m.exec(o)?.[1] ?? "";
  both(`${stage}: device code`, ["auth", "connect-device", "list"], ["code", code]);
  both(`${stage}: device approve`, (s) => ["auth", "connect-device", "approve", s.code.toLowerCase().replace("-", " ")]);
  both(`${stage}: device trusted`, ["auth", "connect-device", "list"]);
  both(`${stage}: device trusted --json`, ["auth", "connect-device", "list", "--json"]);
  both(`${stage}: device revoke`, (s) => ["auth", "connect-device", "revoke", s.code]);
  both(`${stage}: device gone`, ["auth", "connect-device", "list"]);
};
for (const s of Object.values(sides)) fs.rmSync(s.dir, { recursive: true, force: true });
const children = [];
const serve = async (flags) => {
  for (const s of Object.values(sides)) {
    const c = spawn(s.argv[0], [...s.argv.slice(1), "serve", "--port", String(s.port), "--no-browser", "--base-dir", s.dir, ...s.serve, ...flags], { env: s.env, cwd: `${L}/proj`, stdio: ["ignore", "pipe", "ignore"] });
    children.push(c); s.text = ""; c.stdout.on("data", (d) => { s.text += d; });
  }
  const ends = Date.now() + 60000;
  while (Object.values(sides).some((s) => !s.text.includes("App link:")) && Date.now() < ends) await new Promise((r) => setTimeout(r, 200));
  await new Promise((r) => setTimeout(r, 500));
};
try {
  for (const s of Object.values(sides)) run(s, ["auth", "pairing", "list"]);
  both("empty pairing list", ["auth", "pairing", "list"]);
  both("empty session list", ["auth", "session", "list", "--json"]);
  commands("no server");
  await serve([]);
  // The original adds a QR code; the rest of the banner is compared.
  const banner = (t) => mask(t.slice(t.indexOf("T3 Code server is ready.")).split(/\n\[\d\d:/)[0]).split("\n").filter((l) => !/[█▀▄]/.test(l)).join("\n").trim();
  compare("serve banner", ...Object.values(sides).map((s) => banner(s.text)));
  const record = (s) => { const { pid, startedAt, ownerId, port: _, origin, ...rest } = JSON.parse(fs.readFileSync(`${s.dir}/userdata/server-runtime.json`, "utf8")); return JSON.stringify([rest, typeof pid, typeof startedAt, typeof ownerId, origin === `http://127.0.0.1:${s.port}`]); };
  compare("server-runtime.json", ...Object.values(sides).map(record));
  commands("server running");
  const lasts = async (s) => {
    const { token } = JSON.parse(run(s, ["auth", "session", "issue", "--ttl", "5s", "--json"]).out);
    const { wsTicket, ticket } = await (await fetch(`http://127.0.0.1:${s.port}/api/auth/websocket-ticket`, { method: "POST", headers: { authorization: `Bearer ${token}` } })).json();
    const from = Date.now(), ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(wsTicket ?? ticket)}`);
    const code = await new Promise((r) => { ws.onclose = (e) => r(e.code); setTimeout(() => r("still open"), 12000); });
    return `${code}, ${Date.now() - from > 3000 ? "after a while" : "at once"}`;
  };
  compare("socket of an expired session", ...(await Promise.all(Object.values(sides).map(lasts))));
  for (const c of children.splice(0)) { c.kill(); await new Promise((r) => c.once("exit", r)); }
  // Not a loopback name, so both apply the rules for a server other machines can reach, yet only this machine can.
  await serve(["--host", "::ffff:127.0.0.1"]);
  compare("remote banner", ...Object.values(sides).map((s) => banner(s.text)));
  const remote = async (s) => {
    const at = `http://127.0.0.1:${s.port}`, out = [];
    const ask = async (path, init) => { const r = await fetch(at + path, init); const cookies = r.headers.getSetCookie(); out.push(r.status, cookies.map((c) => c.replace(/=[^;]*/, "=V").replace(/_[0-9a-f]{12}/, "_HASH").replace(/[A-Z][a-z]{2}, .* GMT/, "DATE")), mask(await r.text()).replace(/_[0-9a-f]{12}/g, "_HASH")); return cookies; };
    await ask("/api/auth/session");
    const code = JSON.parse(run(s, ["auth", "pairing", "create", "--json"]).out).credential;
    const cookies = await ask("/api/auth/browser-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: code }) });
    const own = cookies[0].split(";")[0], value = own.slice(own.indexOf("=") + 1);
    for (const cookie of [own, `t3_session=${value}`, `t3_session_1=${value}`, `t3_session=bad; ${own}`]) await ask("/api/auth/session", { headers: { cookie } });
    return JSON.stringify(out, null, 1);
  };
  compare("remote session", ...(await Promise.all(Object.values(sides).map(remote))));
  compare("second server", ...Object.values(sides).map((s) => String(run(s, ["serve", "--port", String(port + 50), ...s.serve]).code)));
} finally {
  for (const c of children) c.kill();
  for (const s of Object.values(sides)) fs.rmSync(s.dir, { recursive: true, force: true });
}
console.log(`${same} same, ${different} different`);
process.exit(0);
