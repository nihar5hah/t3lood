// Stand-ins for everything device support runs: expo-device-hub, agent-device, xcrun/simctl, adb, the emulator, ffmpeg, npm and ssh.
// No real simulator, emulator, phone or download is ever touched.
//   node harness/fake-devices.mjs install LAB   writes them into the lab (bin/, home/, and both servers' tools/); do it before lab.sh starts a server
//   node harness/fake-devices.mjs reset LAB     puts the made-up devices back to how they start
//   node harness/fake-devices.mjs down LAB      ends the helpers that outlived their server
// The made-up devices live in LAB/devices.{orig,blood}.json, every command in LAB/devices.{orig,blood}.log, and LAB/devices.control.json
// changes behaviour: {"errors":[..],"noSims":true,"boot":{..},"screenshot":500,"adb":1,"avds":1,"ffmpeg":"none|old","daemon":{..},"slow":{"/path":ms},"hubChild":true}; that child outlives a killed hub and keeps its pipes.
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process"; import http from "node:http"; import net from "node:net"; import { createHash, randomBytes, randomUUID } from "node:crypto"; import { deflateSync } from "node:zlib";
const self = fileURLToPath(import.meta.url), labs = readFileSync(join(dirname(self), "lab.env"), "utf8").match(/^W=(.*)$/m)[1] + "/run/labs";
const HUB = "0.26.1", AGENT = "0.22.0", IPHONE = "11111111-1111-4111-8111-111111111111", IPAD = "22222222-2222-4222-8222-222222222222", OLD = "33333333-3333-4333-8333-333333333333";
const start = () => ({ ios: { [IPHONE]: { name: "iPhone 17 Pro", version: "iOS 26.1", booted: false }, [IPAD]: { name: "iPad Air", version: "iOS 26.1", booted: true }, [OLD]: { name: "iPhone 20", version: "iOS 27.0", booted: true } }, phones: { R5CT10ABCDE: { model: "Pixel 8", maker: "Google", release: "15" } }, avds: { Pixel_9: null, Tablet_API_35: null }, settings: {} });
const json = (f, d = null) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };
const put = (f, v) => { const t = `${f}.${process.pid}.${Math.random()}`; writeFileSync(t, JSON.stringify(v)); renameSync(t, f); };
const exe = (f, text) => { mkdirSync(dirname(f), { recursive: true }); rmSync(f, { force: true }); writeFileSync(f, text); chmodSync(f, 0o755); };
const [role, ...argv] = process.argv.slice(2);
const tool = (dir, lab, name) => {
  const hub = name === "expo-device-hub", root = join(dir, "node_modules", name), call = (r) => `process.argv.splice(2, 0, ${JSON.stringify(r)});\nprocess.env.T3_FAKE_LAB ??= ${JSON.stringify(lab)};\nawait import(${JSON.stringify("file://" + self)});\n`;
  if (hub) { exe(join(root, "dist/server/cli.mjs"), call("hub")); exe(join(root, "vendor/serve-sim/dist/simax/serve-sim-ax-settings"), "#!/bin/sh\nexit 1\n"); exe(join(root, "vendor/serve-sim/dist/serve-sim.js"), `process.argv.splice(2, 0, "serve-sim");\nprocess.env.T3_FAKE_LAB ??= ${JSON.stringify(lab)};\nimport(${JSON.stringify("file://" + self)});\n`); }
  else exe(join(root, "bin/agent-device.mjs"), call("agent"));
};
if (role === "install") {
  const L = join(labs, argv[0]), node = realpathSync(process.execPath), sh = (r) => `#!/bin/sh\nT3_FAKE_LAB=\${T3_FAKE_LAB:-${L}} exec ${node} ${self} ${r} "$@"\n`;
  for (const b of ["bin", "home/.none"]) mkdirSync(join(L, b), { recursive: true });
  for (const x of ["xcrun", "adb", "emulator", "npm", "pnpm", "ffmpeg", "java"]) if (x !== "adb" && x !== "emulator") exe(join(L, "bin", x), sh(x));
  exe(join(L, "bin/ssh"), sh("ssh"));
  // The original takes PATH from a login shell, where macOS moves /usr/bin, and with it the real xcrun, to the front.
  for (const f of [".zprofile", ".zshrc"]) writeFileSync(join(L, "home", f), `export PATH="${join(L, "bin")}:$PATH"\n`);
  const sdk = (home) => { exe(join(home, "Library/Android/sdk/platform-tools/adb"), sh("adb")); exe(join(home, "Library/Android/sdk/emulator/emulator"), sh("emulator")); exe(join(home, "Library/Android/sdk/cmdline-tools/latest/bin/avdmanager"), "#!/bin/sh\n"); };
  sdk(join(L, "home"));
  for (const side of ["orig", "blood"]) {
    for (const [n, v] of [["expo-device-hub", HUB], ["agent-device", AGENT]]) { const d = join(L, side, "tools", n, v); tool(d, L, n); writeFileSync(join(d, ".install-complete"), v + "\n"); }
    // The computer ssh reaches: its own home, with every stand-in ahead of Homebrew on PATH.
    const far = join(L, `far.${side}`); for (const x of ["xcrun", "npm", "pnpm", "ffmpeg", "java"]) exe(join(far, ".local/bin", x), sh(x)); rmSync(join(far, ".local/bin/node"), { force: true }); symlinkSync(node, join(far, ".local/bin/node")); sdk(far);
    put(join(L, `devices.${side}.json`), start());
  }
  put(join(L, "devices.control.json"), {}); process.exit(0);
}
if (role === "reset") { for (const s of ["orig", "blood"]) { put(join(labs, argv[0], `devices.${s}.json`), start()); rmSync(join(labs, argv[0], `devices.${s}.log`), { force: true }); } put(join(labs, argv[0], "devices.control.json"), {}); process.exit(0); }
if (role === "down") { const f = join(labs, argv[0], "devices.pids"); for (const pid of existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean) : []) { const c = spawnSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout; if (c.includes(join(labs, argv[0])) || c.includes(self)) try { process.kill(Number(pid)); console.log("ended", pid); } catch {} } rmSync(f, { force: true }); process.exit(0); }

const L = process.env.T3_FAKE_LAB ?? "", side = process.env.T3_LAB_NET && process.env.T3_LAB_NET === readFileSync(join(L, "net.orig.port"), "utf8").trim() ? "orig" : "blood";
const far = process.env.HOME?.includes("/far."), stateFile = join(L, `devices.${side}${far ? ".far" : ""}.json`), state = () => json(stateFile) ?? start(), save = (s) => put(stateFile, s), control = () => json(join(L, "devices.control.json"), {});
const log = (what, extra = {}) => appendFileSync(join(L, `devices.${side}.log`), JSON.stringify({ role, ...(far ? { far } : {}), what, ...extra }) + "\n");
const alive = () => appendFileSync(join(L, "devices.pids"), process.pid + "\n"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (code, out = "", err = "") => { process.exitCode = code; if (err) process.stderr.write(err); process.stdout.write(out); };
const input = async () => { const p = []; for await (const c of process.stdin) p.push(c); return Buffer.concat(p); };
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, "latin1"); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
export const png = (w, h) => { const i = Buffer.alloc(13); i.writeUInt32BE(w); i.writeUInt32BE(h, 4); i[8] = 8; i[9] = 2; return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", i), chunk("IDAT", deflateSync(Buffer.alloc((w * 3 + 1) * h))), chunk("IEND", Buffer.alloc(0))]); };
const serials = (s) => Object.entries(s.avds).filter(([, v]) => v).map(([name, v]) => ({ name, ...v }));

if (role === "java") done(0, "", "openjdk 17\n");
else if (role === "npm" || role === "pnpm") {
  log(argv); const at = argv.indexOf("--prefix"), c = control();
  if (argv[0] === "--version") done(0, "11.0.0\n");
  else if (at < 0) done(1, "", "npm stand-in: only installs the made-up device tools\n");
  else if (c.npm) done(c.npm, "", "npm error made-up failure\n");
  else { const [, n, v] = /^(expo-device-hub|agent-device)@(.*)$/.exec(argv.at(-1)); await wait(300); tool(argv[at + 1], L, n); }
} else if (role === "ffmpeg") { const c = control().ffmpeg; c === "none" ? done(1, "", "broken\n") : done(0, `Encoders:\n V..... = Video\n ------\n V....D ${c === "old" ? "mpeg4" : "libx264"}              made up\n`); }
else if (role === "serve-sim") { log(argv); done(control().permissions ?? 0); }
else if (role === "xcrun") {
  const [, verb, id, ...rest] = argv, s = state(), d = s.ios[id], key = (k) => `${id}:${k}`; let stdin;
  if (verb === "push") stdin = (await input()).toString(); log(argv.map((a) => a.includes("/tools/") ? "…" + a.slice(a.indexOf("/tools/") + 7) : a.includes("t3-screenshot") ? "<tmp>" : a), stdin === undefined ? {} : { stdin });
  if (verb === "help") done(0, "usage\n");
  else if (!d) done(148, "", `Invalid device: ${id}\n`);
  else if (!d.booted) done(149, "", `An error was encountered processing the command (domain=com.apple.CoreSimulator.SimError, code=405):\nUnable to lookup in current state: Shutdown\n`);
  else if (verb === "ui") { const defaults = { appearance: "light", content_size: "large", increase_contrast: "disabled" }; if (rest.length > 1) { s.settings[key(rest[0])] = rest[1]; save(s); done(0); } else done(0, (s.settings[key(rest[0])] ?? defaults[rest[0]]) + "\n"); }
  else if (verb === "spawn") { const [, what, k, v] = rest, ax = s.settings[key("ax")] ?? { "reduce-motion": "off", "reduce-transparency": "off", "show-borders": "off", voiceover: "off", "liquid-glass": "clear", "color-filter": "none" }; if (what === "status") done(0, JSON.stringify(ax)); else { s.settings[key("ax")] = { ...ax, [k]: v }; save(s); done(0); } }
  else if (verb === "io") { writeFileSync(rest.at(-1), png(3, 2)); done(0); }
  else if ((verb === "launch" || verb === "terminate") && rest[0] === "com.missing") done(4, "", "The request to open \"com.missing\" failed.\n");
  else done(0);
} else if (role === "emulator") {
  log(argv); const c = control();
  if (argv[0] === "-list-avds") c.avds ? done(c.avds, "", "PANIC\n") : done(0, "INFO | made up\n".slice(0, 0) + Object.keys(state().avds).join("\n") + "\n");
  else if (argv[0]?.startsWith("-help-camera")) done(0, c.imagefile ? "emulated imagefile\n" : "  -camera-x <mode>  emulated, webcam<N>\n");
  else done(1);
} else if (role === "adb") {
  const c = control(), s = state(), up = serials(s), at = argv[0] === "-s" ? argv[1] : undefined, rest = at ? argv.slice(2) : argv; log(argv);
  if (c.adb) done(c.adb, "", "adb: made-up failure\n");
  else if (rest[0] === "version") done(0, "Android Debug Bridge version 1.0.41\n");
  else if (rest[0] === "devices") done(0, "List of devices attached\n" + [...Object.keys(s.phones), ...up.map((e) => e.serial)].map((x) => `${x}\tdevice${rest[1] === "-l" ? " product:x model:y" : ""}\n`).join("") + "\n");
  else { const phone = s.phones[at], e = up.find((x) => x.serial === at);
    if (!phone && !e) done(1, "", `adb: device '${at}' not found\n`);
    else if (rest[0] === "emu") done(0, rest[1] === "avd" ? `${e.name}\r\nOK\r\n` : "OK\r\n");
    else { const w = rest.slice(1), k = `${at}:${w.slice(2, 4).join(".")}`;
      if (w[0] === "getprop" && w[1] === "sys.boot_completed") { const a = s.avds[e.name]; a.polls = (a.polls ?? 0) + 1; save(s); done(0, a.polls > 1 ? "1\n" : "\n"); }
      else if (w[0] === "getprop") done(0, (phone ? [["ro.product.model", phone.model], ["ro.product.manufacturer", phone.maker], ["ro.build.version.release", phone.release]] : [["ro.kernel.qemu", "1"], ["ro.build.version.release", "16"]]).map(([a, b]) => `[${a}]: [${b}]\n`).join(""));
      else if (w[0] === "settings" && w[1] === "put") { s.settings[k] = w[4]; save(s); done(0); }
      else if (w[0] === "settings") done(0, (s.settings[k] ?? (w[3] === "wifi_on" ? "1" : "null")) + "\n");
      else if (w[0] === "svc") { if (w[1] === "wifi") { s.settings[`${at}:global.wifi_on`] = w[2] === "enable" ? "1" : "0"; save(s); } done(0); }
      else if (w[1] === "uimode") { if (w[3]) { s.settings[`${at}:night`] = w[3]; save(s); } done(0, `Night mode: ${s.settings[`${at}:night`] ?? "no"}\n`); }
      else if (w[0] === "dumpsys") done(0, "  mCurrentFocus=Window{1a2b3c u0 com.example.app/com.example.app.MainActivity}\n");
      else if (w[0] === "wm") done(0, e?.name.startsWith("Tablet") ? "Physical size: 2560x1600\n" : "Physical size: 1080x2400\n");
      else if (w[0] === "pm" && (w[2] === "com.missing" || w[3].includes("READ_EXTERNAL"))) done(255, "", "Exception occurred while executing: made up\n");
      else done(0); } }
} else if (role === "hub") {
  alive(); const port = Number(argv[argv.indexOf("--port") + 1]), token = randomBytes(18).toString("base64url"), args = [...argv]; args[args.indexOf("--port") + 1] = "<port>";
  log(args, { env: Object.fromEntries(["FORCE_COLOR", "NO_COLOR", "EXPO_DEVICE_HUB_STATE_DIR", "EXPO_DEVICE_HUB_EMULATOR_EXTRA_ARGS", "ANDROID_HOME"].map((k) => [k, process.env[k]?.replace(`${L}/${side}`, "<base>")])) });
  const send = (r, v, status = 200, type = "application/json") => { const b = Buffer.isBuffer(v) || typeof v === "string" ? v : JSON.stringify(v); r.writeHead(status, { "content-type": type, "content-length": Buffer.byteLength(b) }); r.end(b); };
  const list = () => { const s = state(), c = control(); return { simulators: c.noSims ? [] : Object.entries(s.ios).map(([id, d]) => ({ id, name: d.name, version: d.version, platform: "ios", booted: d.booted, physical: false })), emulators: c.noAndroid ? [] : [...Object.entries(s.phones).map(([id, p]) => ({ id, name: `${p.maker} ${p.model}`, version: `Android ${p.release}.0`, platform: "android", booted: true, physical: true })), ...serials(s).map((e) => ({ id: e.serial, name: e.name, version: "Android 16.0", platform: "android", booted: true, physical: false }))], ...(c.errors ? { errors: c.errors } : {}) }; };
  const frame = (n) => { const b = Buffer.from(`JPEG-${n}-` + "x".repeat(n * 40)); return Buffer.concat([Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${b.length}\r\n\r\n`), b, Buffer.from("\r\n")]); };
  const server = http.createServer(async (q, r) => {
    const u = new URL(q.url, "http://x"), p = u.pathname, body = (await (async () => { const a = []; for await (const c of q) a.push(c); return Buffer.concat(a); })()).toString(), c = control();
    if (p === "/readyz") return send(r, "ok", 200, "text/plain");
    if (q.headers.authorization !== `Bearer ${token}`) return send(r, { error: "unauthorized" }, 401);
    if (p !== "/api/devices" || q.method !== "GET") log(`${q.method} ${q.url}`, body ? { body } : {});
    if (c.slow?.[p]) await wait(c.slow[p]);
    if (p === "/api/devices" && q.method === "GET") return c.list ? send(r, { error: "x" }, c.list) : send(r, list());
    if (p === "/api/devices/boot") {
      const b = JSON.parse(body), s = state(); if (c.boot) return send(r, c.boot); await wait(400);
      if (b.platform === "ios") { s.ios[b.id].booted = true; save(s); return send(r, { ok: true, id: b.id }); }
      const serial = `emulator-${5554 + 2 * serials(s).length}`; s.avds[b.name] = { serial }; save(s); return send(r, { ok: true, serial });
    }
    if (p === "/api/devices/shutdown") { const b = JSON.parse(body), s = state(), e = serials(s).find((x) => x.serial === b.id); if (c.shutdown || !e) return send(r, { ok: false, error: "adb emu kill failed" }); s.avds[e.name] = null; save(s); return send(r, { ok: true }); }
    if (p === "/vendor/serve-sim/grid/api/start") { const s = state(), d = s.ios[JSON.parse(body).udid]; if (!d || c.attach) return send(r, { ok: false, error: "no such simulator" }, c.attach ?? 200); d.booted = true; save(s); return send(r, { ok: true }); }
    if (p === "/vendor/serve-sim/grid/api/shutdown") { const s = state(), d = s.ios[JSON.parse(body).udid]; if (!d?.booted || c.shutdown) return send(r, { ok: false, error: "simctl shutdown failed" }); d.booted = false; save(s); return send(r, { ok: true }); }
    if (p === "/vendor/serve-emu/health") return c.health ? send(r, { ok: false, error: c.health }, 503) : send(r, { ok: true, status: "streaming" });
    if (p.endsWith("/api/screenshot") && u.searchParams.has("device")) return c.screenshot ? send(r, { error: "no" }, c.screenshot) : c.garbage ? send(r, Buffer.from("not a picture"), 200, "image/png") : send(r, Buffer.concat([png(4, 3), Buffer.from("trailing")]), 200, "image/png");
    if (p.endsWith("/stream.mjpeg")) { r.writeHead(200, { "content-type": "multipart/x-mixed-replace; boundary=frame", "set-cookie": "a=b", "clear-site-data": "*" }); r.write(frame(1)); await wait(30); r.write(frame(2)); await wait(400); r.write(frame(3)); await wait(400); if (u.searchParams.has("end")) r.end(); q.socket.on("close", () => log("stream closed")); return; }
    if (p.endsWith("/stream.avcc")) { r.writeHead(200, { "content-type": "application/octet-stream" }); for (let i = 0; i < 5; i++) { r.write(Buffer.alloc(1000 * (i + 1), i)); await wait(20); } return r.end(); }
    if (p.endsWith("/event-log/events")) { r.writeHead(200, { "content-type": "text/event-stream" }); r.write("data: 1\n\n"); await wait(100); r.write("data: 2\n\n"); return r.end(); }
    const { authorization: _, host: __, ...h } = q.headers; send(r, { method: q.method, url: q.url, body, headers: { ...h, ...(h.origin ? { origin: h.origin.replace(/:\d+$/, ":<port>") } : {}) } }, u.searchParams.has("status") ? Number(u.searchParams.get("status")) : 200);
  });
  server.on("upgrade", (q, sock, head) => {
    if (q.headers.authorization !== `Bearer ${token}`) return sock.end("HTTP/1.1 401 Unauthorized\r\ncontent-length: 0\r\n\r\n"); log(`UPGRADE ${q.url}`);
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")}\r\n\r\n`);
    echo(sock, head, q.url.startsWith("/api/devices/ws") ? JSON.stringify(list()) : undefined, () => log("socket closed"));
  });
  server.listen(port, "127.0.0.1", async () => { if (control().token !== "none") { await wait(50); console.log(`  Expo Device Hub\n  open http://127.0.0.1:${port}/?token=${token}`); } if (control().hubChild) spawn("sleep", ["15"], { stdio: "inherit", detached: true }).unref(); if (control().hubDies) setTimeout(() => process.exit(3), control().hubDies); });
  process.on("SIGTERM", () => { log("hub SIGTERM"); process.exit(0); }); setTimeout(() => process.exit(0), 3_600_000).unref();
} else if (role === "agent") {
  const flag = (n) => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1]; }, dir = flag("--state-dir") ?? process.env.AGENT_DEVICE_STATE_DIR, file = dir && join(dir, "daemon.json"), hide = (a) => a.replaceAll(L + "/" + side, "<base>").replaceAll(L, "<lab>");
  if (argv[0] !== "--daemon") log(argv.map(hide), { env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("AGENT_DEVICE") || k === "ELECTRON_RUN_AS_NODE").map(([k, v]) => [k, hide(v)])) });
  const c = control();
  if (argv[0] === "--daemon") {
    alive(); const token = randomBytes(12).toString("hex");
    http.createServer(async (q, r) => { const a = []; for await (const x of q) a.push(x); const body = Buffer.concat(a).toString(), out = (s, v) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(v)); };
      if (q.url === "/health") return out(200, { ok: true }); if (q.headers.authorization !== `Bearer ${token}`) return out(401, {}); const m = JSON.parse(body); log("rpc", { m }); const k = control();
      if (k.release) return out(k.release, { error: { data: { code: "DEVICE_BUSY" } } }); m.params?.session && k.unknown ? out(404, { jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "gone", data: { code: "SESSION_NOT_FOUND" } } }) : out(200, { jsonrpc: "2.0", id: m.id, result: { ok: true } });
    }).listen(0, "127.0.0.1", function () { put(argv[1], { httpPort: this.address().port, token, pid: process.pid, processStartTime: new Date().toISOString(), version: AGENT }); });
    process.on("SIGTERM", () => process.exit(0)); setTimeout(() => process.exit(0), 3_600_000).unref();
  } else if (argv[0] === "daemon") { const d = json(file); if (d?.pid) try { process.kill(d.pid); } catch {} rmSync(file, { force: true }); done(0, "stopped\n"); }
  else if (argv[0] === "devices") {
    if (c.daemon) done(c.daemon.code, c.daemon.out ? JSON.stringify(c.daemon.out) : "", "made-up daemon failure\n");
    else { let d = json(file); if (!d || !(await fetch(`http://127.0.0.1:${d.httpPort}/health`).then((r) => r.ok, () => false))) { rmSync(file, { force: true }); spawn(process.execPath, [self, "agent", "--daemon", file], { detached: true, stdio: "ignore", env: process.env }).unref(); for (let i = 0; i < 100 && !json(file); i++) await wait(50); } done(0, "{\"devices\":[]}\n"); }
  } else if (json(flag("--config"), {}).daemonBaseUrl?.includes(".gate.invalid")) { // A Simlock gateway's front: it leases the device a session opens. `simlock.cli` in the controls makes a command fail.
    const cfg = json(flag("--config")), session = flag("--session"), bad = c.simlock?.cli?.[argv[0]], u = new URL(cfg.daemonBaseUrl);
    if (bad) done(bad.code, bad.out ? JSON.stringify(bad.out) : "", "made-up failure\n");
    else if (argv[0] === "screenshot") { writeFileSync(argv[1], png(5, 4)); done(0, "{}"); }
    else { const r = await fetch(`http://127.0.0.1:${process.env.T3_LAB_NET}${u.pathname}/${argv[0]}`, { method: "POST", headers: { "x-lab-host": u.host, authorization: `Bearer ${cfg.daemonAuthToken}`, "content-type": "application/json" }, body: JSON.stringify({ session, platform: flag("--platform"), model: flag("--device"), os: flag("--os") }) }), v = await r.json();
      if (v.leaseId && !c.simlock?.unrecorded) { const f = join(cfg.stateDir, "remote-connections", `${session}.json`); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify({ leaseId: v.leaseId })); } done(r.ok ? 0 : 1, JSON.stringify(v)); }
  } else { const cfg = json(flag("--config"), {}); const r = cfg.daemonBaseUrl ? await fetch(cfg.daemonBaseUrl + "/rpc", { method: "POST", headers: { authorization: `Bearer ${cfg.daemonAuthToken}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "agent_device.command", params: { command: argv[0], session: flag("--session"), positionals: argv.slice(1) } }) }).then((r) => r.status, () => 0) : 0; r === 200 ? done(0, "ok\n") : r === 404 ? done(1, "", "SESSION_NOT_FOUND\n") : done(1, "", "no daemon\n"); }
} else if (role === "ssh") {
  const one = new Set(["-o", "-p", "-i", "-L", "-l", "-F"]), opts = [], forwards = []; let i = 0;
  for (; i < argv.length && argv[i].startsWith("-"); i++) { if (argv[i] === "--") { i++; break; } opts.push(argv[i]); if (one.has(argv[i])) { if (argv[i] === "-L") forwards.push(argv[i + 1]); opts.push(argv[++i]); } }
  const target = argv[i], command = argv.slice(i + 1).join(" "), port = opts[opts.indexOf("-p") + 1], fail = (e) => done(255, "", e + "\n");
  if (/^'?git-/.test(command)) { const cut = command.indexOf(" "), r = spawnSync("git", [command.slice(4, cut), join(L, "remotes", command.slice(cut + 1).replaceAll("'", "").replace(/^\//, ""))], { stdio: "inherit" }); process.exit(r.status ?? 1); }
  log(opts.map((o) => o.replace(/127\.0\.0\.1:\d+:127\.0\.0\.1:\d+/, "<forward>")), { target, command: command.length > 300 ? `${command.length} ${createHash("sha256").update(command).digest("hex").slice(0, 12)}` : command });
  if (opts.includes("-G")) done(0, `user lab\nhostname ${target === "here" ? "127.0.0.1" : target + ".invalid"}\nport ${opts.includes("-p") ? port : 22}\n`);
  else if (target === "denied") fail(`lab@denied.invalid: Permission denied (publickey).`);
  else if (target === "nohost") fail("ssh: Could not resolve hostname nohost: nodename nor servname provided, or not known");
  else if (target === "refused") fail("ssh: connect to host refused port 22: Connection refused");
  else if (target === "unknown") fail("No ED25519 host key is known for unknown.invalid and you have requested strict checking.\nHost key verification failed.");
  else if (target === "changed") fail("@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nWARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!\nHost key verification failed.");
  else if (target === "windows") command.startsWith("echo") ? done(0, "Windows_NT $env:OS\n") : done(1, "", "'sh' is not recognized\n");
  else if (target === "nonode") done(1, "", "Node is missing from the non-interactive SSH PATH\n");
  else if (target === "odd") done(7, "", "something else\n");
  else {
    for (const f of forwards) { const [h, p, th, tp] = f.split(":"); net.createServer((a) => { const b = net.connect(Number(tp), th); a.pipe(b).pipe(a); a.on("error", () => b.destroy()); b.on("error", () => a.destroy()); }).listen(Number(p), h); }
    await wait(20); const home = join(L, `far.${side}`); mkdirSync(home, { recursive: true });
    const child = spawn("/bin/sh", ["-c", command], { cwd: home, stdio: "inherit", env: { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", T3_LAB_NET: process.env.T3_LAB_NET, T3_FAKE_LAB: L, TMPDIR: "/tmp", LANG: "en_US.UTF-8" } });
    child.on("exit", (c, s) => process.exit(c ?? 1)); process.on("SIGTERM", () => { child.kill(); process.exit(143); }); if (forwards.length) alive();
  }
}
// A WebSocket that says hello and sends every frame back.
export function echo(sock, head, hello, closed) {
  const out = (op, d) => { const h = d.length < 126 ? Buffer.from([0x80 | op, d.length]) : d.length < 65536 ? Buffer.from([0x80 | op, 126, d.length >> 8, d.length & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(d.length), 2); return b; })(); sock.write(Buffer.concat([h, d])); };
  if (hello) out(1, Buffer.from(hello)); let buf = head ?? Buffer.alloc(0), parts = [], kind = 0;
  const eat = () => { while (buf.length >= 2) { let n = buf[1] & 127, at = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; } if (buf.length < at + 4 + n) return;
    const mask = buf.subarray(at, at + 4), d = Buffer.from(buf.subarray(at + 4, at + 4 + n)); for (let i = 0; i < n; i++) d[i] ^= mask[i & 3]; const op = buf[0] & 15, fin = buf[0] & 128; buf = buf.subarray(at + 4 + n);
    if (op === 8) { out(8, d); sock.end(); return; } if (op === 9) { out(10, d); continue; } if (op === 10) continue; if (op) kind = op; parts.push(d); if (!fin) continue; const all = Buffer.concat(parts); parts = []; if (all.toString() === "bye") { out(8, Buffer.concat([Buffer.from([0x0f, 0xa1]), Buffer.from("so long")])); sock.end(); return; } out(kind, all); } };
  sock.on("data", (d) => { buf = Buffer.concat([buf, d]); eat(); }); sock.on("error", () => {}); sock.on("close", () => closed?.()); eat();
}
