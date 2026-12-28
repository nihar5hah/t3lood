// Loaded into a lab's original server (NODE_OPTIONS=--import): every connection beyond this machine goes to net.mjs, without TLS.
import net from "node:net"; import tls from "node:tls"; import dns from "node:dns"; import { syncBuiltinESMExports } from "node:module"; import { isIP } from "node:net";
const port = Number(process.env.T3_LAB_NET), open = (process.env.T3_LAB_OPEN ?? "").split(",").filter(Boolean), // Hosts a lab may really reach, see src/web.blood.
  local = (h) => !h || open.some((o) => o === h || (o.startsWith("*.") && h.endsWith(o.slice(1)))) || h === "localhost" || h.endsWith(".localhost") || h === "::1" || h.startsWith("127.") || h === "0.0.0.0";
if (port) {
  const connect = net.connect, secure = tls.connect, proto = net.Socket.prototype.connect;
  tls.connect = function (...a) {
    const o = typeof a[0] === "object" ? a[0] : { port: a[0], host: a[1] }, done = a.findLast((x) => typeof x === "function");
    if (local(o.servername && !isIP(o.servername) ? o.servername : o.host) || o.socket) return secure.apply(this, a);
    const s = connect({ port, host: "127.0.0.1" }); s.authorized = true; s.encrypted = true; s.getPeerCertificate = () => ({}); s.getSession = () => undefined; s.setServername = () => true;
    s.once("connect", () => { s.emit("secureConnect"); done?.call(s); }); return s;
  };
  net.Socket.prototype.connect = function (...a) {
    const n = Array.isArray(a[0]) ? a[0][0] : a[0], h = typeof n === "object" ? n?.host : a[1];
    if (n && typeof n === "object" && n.port && !n.path && !local(h)) { n.host = "127.0.0.1"; n.port = port; delete n.lookup; }
    return proto.apply(this, a);
  };
  const lookup = dns.lookup; // Names beyond this machine resolve, but to a public test address, so checks for private ones still work.
  const fake = (h, o, cb) => { cb ??= o; if (local(h) || isIP(h)) return lookup(h, o, cb); queueMicrotask(() => (typeof o === "object" && o?.all) ? cb(null, [{ address: "203.0.113.7", family: 4 }]) : cb(null, "203.0.113.7", 4)); };
  dns.lookup = fake; dns.promises.lookup = (h, o = {}) => new Promise((ok, no) => fake(h, o, (e, a, f) => e ? no(e) : ok(o.all ? a : { address: a, family: f })));
  syncBuiltinESMExports();
}
// For gen-tools.mjs.
if (process.env.T3_GEN_OUT) await import("./gen-tools-hook.mjs");
