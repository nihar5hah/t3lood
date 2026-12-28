// Whether both servers trust the certificates in NODE_EXTRA_CA_CERTS: an HTTPS server here has one from a private CA, made anew each time.
//   node harness/trust-check.mjs LAB PORT       uses PORT to PORT+2; asked over a connection of the server's own and through its curl
import { execFileSync, spawn, spawnSync } from "node:child_process"; import fs from "node:fs"; import https from "node:https"; import path from "node:path"; import { connect, labs } from "./t3.mjs";
const [lab, port] = [process.argv[2], Number(process.argv[3])], L = `${labs}/${lab}`, C = `${L}/ca`, script = path.join(import.meta.dirname, "lab.sh"), sh = (...a) => spawnSync(script, [lab, ...a]), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(C, { recursive: true }); fs.mkdirSync(`${L}/bin`, { recursive: true });
// The real curl: lab.sb keeps it on this machine.
fs.rmSync(`${L}/bin/curl`, { force: true }); fs.symlinkSync("/usr/bin/curl", `${L}/bin/curl`);
const ssl = (...a) => execFileSync("openssl", a, { cwd: C, stdio: ["ignore", "pipe", "ignore"] });
ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "30", "-subj", "/CN=Lab CA", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign");
ssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=localhost");
fs.writeFileSync(`${C}/ext`, "subjectAltName=DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n");
ssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "30", "-extfile", "ext", "-out", "leaf.pem");
fs.writeFileSync(`${C}/extra.pem`, `# ours\n${fs.readFileSync(`${C}/ca.pem`)}# end\n`); fs.writeFileSync(`${C}/none.pem`, "nothing\n");
const heard = new Set(); const site = https.createServer({ key: fs.readFileSync(`${C}/leaf.key`), cert: fs.readFileSync(`${C}/leaf.pem`) }, (q, r) => { heard.add(q.url); q.resume(); r.setHeader("connection", "close"); r.setHeader("content-type", "application/json"); r.end("{}"); });
site.on("tlsClientError", () => {}); await new Promise((r) => site.listen(port + 2, "127.0.0.1", r));
let bad = 0, n = 0;
async function ask(s, what, want) {
  const at = `https://localhost:${port + 2}`, id = ++n, own = await s.call("server.checkOtlpEndpoint", { signal: "traces", url: `${at}/own${id}` });
  await s.call("server.updateSettings", { patch: { usageLimitSources: { [`q${id}`]: { kind: "http", url: `${at}/curl${id}`, managementKey: "", enabled: true } } } });
  for (let i = 0; i < (want ? 40 : 15) && !heard.has(`/curl${id}`); i++) await sleep(200);
  const got = [heard.has(`/own${id}`), heard.has(`/curl${id}`)], ok = got.every((x) => x === want); if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}: ${got.map((x) => (x ? "accepted" : "refused")).join(", ")} (${own.value?._tag ?? own.error?._tag ?? JSON.stringify(own).slice(0, 200)})`);
}
async function up(w, env, more = []) {
  for (const f of [w, `${w}.cookie`]) fs.rmSync(`${L}/${f}`, { recursive: true, force: true });
  const p = spawn(script, [lab, w, String(port + (w === "blood" ? 1 : 0))], { env: { ...process.env, LAB_ENV: env }, stdio: ["ignore", "ignore", "ignore", ...more] });
  for (let i = 0; i < 100; i++) { await sleep(200); if (!(await fetch(`http://127.0.0.1:${port + (w === "blood" ? 1 : 0)}/.well-known/t3/environment`).catch(() => null))?.ok) continue; const s = await connect(lab, w).catch(() => null); if (s) return [s, p]; }
  throw new Error(`${w} did not start: ${fs.readFileSync(`${L}/${w}.log`, "utf8").slice(-800)}`);
}
const down = async (s, w) => { s.close(); sh("stop", w); await sleep(700); };
for (const w of ["orig", "blood"]) {
  for (const [what, env, want] of [["without", "", false], ["with the file", `NODE_EXTRA_CA_CERTS=${C}/extra.pem`, true], ["with a file of none", `NODE_EXTRA_CA_CERTS=${C}/none.pem`, false], ["with no such file", `NODE_EXTRA_CA_CERTS=${C}/gone.pem`, false]]) { const [s] = await up(w, env); await ask(s, `${w} ${what}`, want); await down(s, w); }
  // As the desktop app starts it, which tells later what the login shell sets.
  fs.writeFileSync(`${C}/boot`, JSON.stringify({ mode: "desktop", noBrowser: true, port: port + (w === "blood" ? 1 : 0), host: "127.0.0.1", t3Home: `${L}/${w}`, desktopBootstrapToken: "lab", shellEnvironmentPrepared: true, tailscaleServeEnabled: false, tailscaleServePort: 443, desktopTelemetryFd: 4 }) + "\n");
  const boot = fs.openSync(`${C}/boot`, "r"), [s, p] = await up(w, "T3CODE_BOOTSTRAP_FD=3", [boot, "pipe"]); fs.closeSync(boot);
  const tell = async (file) => { p.stdio[4].write(JSON.stringify({ version: 1, type: "shellEnvironment", discovered: true, platform: process.platform, environment: { NODE_EXTRA_CA_CERTS: file } }) + "\n"); await sleep(800); };
  await ask(s, `${w} under the desktop app`, false); await tell(`${C}/extra.pem`); await ask(s, `${w} once the app told of the file`, true); await tell(null); await ask(s, `${w} once it took that back`, false);
  p.stdio[4].destroy(); await down(s, w);
}
sh("down"); site.close(); console.log(bad ? `${bad} wrong` : "all right"); process.exit(bad ? 1 : 0);
