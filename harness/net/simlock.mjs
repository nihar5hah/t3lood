// A made-up Simlock gateway (*.gate.invalid). `simlock` in LABDIR/devices.control.json makes calls fail: {identity, catalog, status, renew, delete}:
// a number is an HTTP status, "odd" an answer of another shape, "html" no JSON; catalog may also be "empty", "phones" or "part".
import { readFileSync } from "node:fs"; import { createHash } from "node:crypto"; import { join } from "node:path"; import { echo } from "../fake-devices.mjs";
const control = () => { try { return JSON.parse(readFileSync(join(process.argv[2], "devices.control.json"), "utf8")).simlock ?? {}; } catch { return {}; } };
const bad = (how) => typeof how === "number" ? { status: how, body: { error: "made up, with a secret" } } : how === "odd" ? { body: { a: 1 } } : how === "html" ? { headers: { "content-type": "text/html" }, body: "<p>hi" } : undefined;
const who = { "Bearer agent-secret": { name: "t3-agent", role: "agent", more: 1 }, "Bearer env-secret": { name: "machine", role: "agent" }, "Bearer root-secret": { name: "root", role: "operator" } };
const phone = (platform, model, osVersion, more = {}) => ({ spec: { platform, model, osVersion }, state: "ready", physical: true, ...more });
export default {
  hosts: ["*.gate.invalid"],
  handle(q, s) {
    s.leases ??= {}; s.n ??= 0; const c = control(), me = who[q.headers.authorization]; if (!me) return { status: 401, body: { error: "no" } };
    if (q.path === "/v1/identity") return bad(c.identity) ?? { body: me };
    if (q.path === "/v1/catalog") return bad(c.catalog) ?? { body: { platforms: c.catalog === "empty" ? [] : [
      { platform: "ios", modelRuntimes: { "iPhone 17": ["18.0", "26.1"], "iPad Pro": ["26.1"], "Watch": ["11"], "None": [], "Gone": ["26.1"] }, modelClasses: { Watch: "watch", "iPad Pro": "tablet" }, modelWorkers: { Gone: [], "iPhone 17": ["w1"] } },
      { platform: "android", modelRuntimes: c.catalog === "part" ? {} : { "Pixel 10": ["16"] }, ...(c.catalog === "phones" ? { virtualDevices: false } : {}) }, { platform: "tvos", modelRuntimes: { TV: ["26"] } } ] } };
    if (q.path === "/v1/status") return bad(c.status) ?? { body: { workers: [{ id: "w1", connection: "connected", drained: false }, { id: "w2", connection: "lost", drained: false }, { id: "w3", connection: "connected", drained: true }], devices: [
      phone("ios", "iPhone 16 Pro", "26.0.1"), phone("ios", "iPhone 16 Pro", "18.5", { state: "leased", workerId: "w1" }), phone("ios", "Off", "1", { workerId: "w2" }), phone("ios", "Drained", "1", { workerId: "w3" }), phone("android", "Lost", "1", { state: "absent" }), phone("ios", "Virtual", "1", { physical: false }), phone("ios", "Band", "1", { class: "watch" }), phone("android", "Galaxy S25", "15 beta", { class: "phone", state: "reclaiming" })] } };
    const front = /^\/v1\/agent-device\/(\w+)$/.exec(q.path);
    if (front) { const v = q.json(); if (front[1] === "open") { const leaseId = `lease/${++s.n}`; s.leases[leaseId] = v.session; return { body: { leaseId } }; } if (front[1] === "close") for (const k of Object.keys(s.leases)) if (s.leases[k] === v.session) delete s.leases[k]; return { body: { ok: true } }; }
    const one = /^\/v1\/leases\/([^/]+)(?:\/(\w+))?$/.exec(q.path);
    if (one) { const id = decodeURIComponent(one[1]); if (q.method === "DELETE") { const b = bad(c.delete); if (b) return b; delete s.leases[id]; return { body: {} }; }
      if (one[2] === "renew") return bad(c.renew) ?? (s.leases[id] ? { body: { ok: true } } : { status: 404, body: {} }); if (one[2] === "stream") return { headers: { "content-type": "application/octet-stream" }, body: Buffer.alloc(5000, 7) }; }
    return { status: 404, body: { at: q.path } };
  },
  upgrade(q, socket, head) {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${createHash("sha1").update(q.key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")}\r\n\r\n`);
    echo(socket, head, `${q.path}?${q.query} ${q.headers.authorization} ${q.headers["sec-websocket-protocol"]}`);
  },
};
