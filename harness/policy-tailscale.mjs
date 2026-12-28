// A policy without remote clients, and Tailscale Serve routes that lead to the server: node harness/policy-tailscale.mjs LAB PORT
// Starts each server of the lab once per case with a made-up `tailscale`; compares what it was told, what is left and why the server refused.
import { execFileSync } from "node:child_process"; import { mkdirSync, readFileSync, writeFileSync, rmSync, chmodSync, existsSync } from "node:fs";
import { labs } from "./t3.mjs";
const [lab, port] = process.argv.slice(2), L = `${labs}/${lab}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sh = (...a) => execFileSync(new URL("lab.sh", import.meta.url).pathname, [lab, ...a], { stdio: "ignore" });
mkdirSync(`${L}/bin`, { recursive: true });
writeFileSync(`${L}/bin/tailscale`, `#!${process.execPath}
const fs = require("fs"), S = ${JSON.stringify(`${L}/tailscale.json`)}, a = process.argv.slice(2), s = JSON.parse(fs.readFileSync(S));
fs.appendFileSync(${JSON.stringify(`${L}/tailscale.calls`)}, a.join(" ") + "\\n");
if (s.fail) { console.error(s.fail); process.exit(1); }
if (a[0] === "status") { console.log(JSON.stringify({ BackendState: "Running", Self: { DNSName: "Lab.tail.invalid." }, CertDomains: [] })); process.exit(0); }
if (a.includes("--json")) { console.log(JSON.stringify(s.serve)); process.exit(0); }
const tcp = a.find((x) => x.startsWith("--tcp=")), web = a.find((x) => x.startsWith("--https=")), path = a.find((x) => x.startsWith("--set-path="));
if (!s.stuck) { if (tcp) delete s.serve.TCP[tcp.slice(6)]; if (web) delete s.serve.Web["lab.tail.invalid:" + web.slice(8)]?.Handlers[path.slice(11)]; }
fs.writeFileSync(S, JSON.stringify(s));
`); chmodSync(`${L}/bin/tailscale`, 0o755);
writeFileSync(`${L}/policy.json`, JSON.stringify({ schemaVersion: 1, organization: "Acme", limits: { clients: ["local-browser"] } })); writeFileSync(`${L}/env`, `T3CODE_DEV_MANAGED_POLICY_PATH=${L}/policy.json`);
const web = (to, host = "lab.tail.invalid", p = 443, mount = "/") => ({ [`${host}:${p}`]: { Handlers: { [mount]: { Proxy: to } } } }), here = `http://127.0.0.1:${port}`;
const cases = {
  none: { serve: null }, other: { serve: { Web: web("http://127.0.0.1:9") } }, ours: { serve: { Web: web(here) } }, number: { serve: { Web: web(port, undefined, 8443, "/t3") } },
  tcp: { serve: { TCP: { 5000: { TCPForward: `127.0.0.1:${port}` } } } }, stuck: { stuck: true, serve: { Web: web(here), TCP: { 5000: { TCPForward: `localhost:${port}` } } } },
  former: { serve: { Web: web(here, "old.tail.invalid") } }, service: { serve: { Services: { "svc:t3": { Web: web(here) } } } }, foreground: { serve: { Foreground: { abc: { Web: web(here) } } } },
  name: { serve: { Web: web(`http://lab.local:${port}`) } }, down: { fail: "Tailscale is stopped." }, odd: { fail: "something else" }, denied: { fail: "permission denied" },
};
let bad = 0;
for (const [name, state] of Object.entries(cases)) {
  const got = [];
  for (const w of ["orig", "blood"]) {
    writeFileSync(`${L}/tailscale.json`, JSON.stringify(state)); rmSync(`${L}/tailscale.calls`, { force: true });
    sh(w, port); const pid = Number(readFileSync(`${L}/${w}.pid`)); let up = false;
    for (let i = 0; i < 150; i++) { await sleep(100); try { if ((await fetch(`${here}/.well-known/t3/environment`)).ok) { up = true; break; } } catch {} try { process.kill(pid, 0); } catch { break; } }
    const said = readFileSync(`${L}/${w}.log`, "utf8").match(/Acme's policy does not allow[^\n]*?\.(?=\s*$|\s*\{|\n)/m)?.[0] ?? "";
    sh("stop", w); for (let i = 0; i < 100; i++) { try { process.kill(pid, 0); await sleep(100); } catch { break; } }
    got.push({ up, said, off: (existsSync(`${L}/tailscale.calls`) ? readFileSync(`${L}/tailscale.calls`, "utf8") : "").split("\n").filter((l) => l.endsWith("off")).sort(), left: JSON.parse(readFileSync(`${L}/tailscale.json`)) });
  }
  const same = JSON.stringify(got[0]) === JSON.stringify(got[1]); if (!same) bad++;
  console.log(same ? "same" : "DIFF", name, same ? `${got[0].up ? "runs" : got[0].said}` : `\n   ${JSON.stringify(got[0])}\n   ${JSON.stringify(got[1])}`);
}
sh("down"); rmSync(`${L}/env`, { force: true }); process.exit(bad ? 1 : 0);
