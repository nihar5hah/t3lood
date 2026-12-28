#!/usr/bin/env node
// A made-up cloudflared: `version`, and `tunnel ... run` with the metrics server T3 Code reads. LABDIR/connector.json changes it:
// { "version": "2025.1.1", "exit": 1, "lines": ["..."], "connections": 0 }. Every start is logged in LABDIR/connector.jsonl.
//   node harness/fake-cloudflared.mjs install LAB   puts it into the lab and gives both stopped servers a tunnel to guest.lab.invalid
import http from "node:http"; import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
if (process.argv[2] === "install") {
  const self = fileURLToPath(import.meta.url), L = join(readFileSync(join(dirname(self), "lab.env"), "utf8").match(/^W=(.*)$/m)[1], "run/labs", process.argv[3]);
  writeFileSync(join(L, "bin/cloudflared"), `#!/bin/sh\nT3_FAKE_LAB=${L} exec ${process.execPath} ${self} "$@"\n`, { mode: 0o755 }); mkdirSync(join(L, "tunnel"), { recursive: true });
  for (const side of ["orig", "blood"]) {
    const port = Number(readFileSync(join(L, `${side}.port`), "utf8")), file = join(L, "tunnel", `${side}.json`), secrets = join(L, side, "userdata/secrets");
    writeFileSync(file, JSON.stringify({ hostname: "guest.lab.invalid", service: `http://127.0.0.1:${port}` }));
    const config = { providerKind: "cloudflare_tunnel", connectorToken: Buffer.from(JSON.stringify({ file })).toString("base64url") };
    writeFileSync(join(secrets, "cloud-endpoint-runtime-config.bin"), JSON.stringify(config), { mode: 0o600 });
    writeFileSync(join(secrets, "cloud-endpoint-confirmed-origin.bin"), JSON.stringify({ config, origin: { localHttpHost: "127.0.0.1", localHttpPort: port } }), { mode: 0o600 });
  }
  process.exit(0);
}
const lab = process.env.T3_FAKE_LAB, rules = () => { try { return JSON.parse(readFileSync(join(lab, "connector.json"), "utf8")); } catch { return {}; } }, r = rules();
if (process.argv[2] === "version") { console.log(`cloudflared version ${r.version ?? "2026.10.4"} (built 2026-10-20-1200 UTC)`); process.exit(0); }
const { file } = JSON.parse(Buffer.from(process.env.TUNNEL_TOKEN ?? "e30", "base64url")), side = file?.split("/").at(-1).replace(".json", "");
const log = (x) => appendFileSync(join(lab, "connector.jsonl"), JSON.stringify({ at: Date.now(), side, pid: process.pid, ...x }) + "\n"), say = (level, text) => console.error(`${new Date().toISOString().slice(0, 19)}Z ${level} ${text}`);
log({ start: process.argv.slice(2), postQuantum: process.env.TUNNEL_POST_QUANTUM });
process.on("SIGTERM", () => { log({ stop: true }); process.exit(0); });
const protocol = process.argv.includes("http2") ? "http2" : "quic", up = () => rules().connections ?? 4;
http.createServer((q, s) => {
  s.setHeader("content-type", "application/json");
  if (q.url === "/ready") { const n = up(); s.statusCode = n ? 200 : 503; return s.end(JSON.stringify({ status: s.statusCode, readyConnections: n, connectorId: "lab" })); }
  if (q.url === "/config") { const t = JSON.parse(readFileSync(file, "utf8")); return s.end(JSON.stringify({ version: 1, config: { ingress: [{ hostname: t.hostname, service: t.service }, { service: "http_status:404" }] } })); }
  s.statusCode = 404; s.end();
}).listen(0, "127.0.0.1", function () {
  say("INF", `Starting metrics server on 127.0.0.1:${this.address().port}/metrics`);
  for (const l of r.lines ?? []) say(...(Array.isArray(l) ? l : ["ERR", l]));
  if (r.exit !== undefined) return setTimeout(() => process.exit(r.exit), 100);
  setTimeout(() => { for (let i = 0; i < up(); i++) say("INF", `Registered tunnel connection connIndex=${i} connection=lab-${i} event=0 ip=198.51.100.${i} location=lab01 protocol=${protocol}`); }, 300);
});
