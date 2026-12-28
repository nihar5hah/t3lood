// Runs `t3 service ...` with both programs, each in its own made-up home with stand-in service managers, and compares
// what they print, the commands they run and the files they leave: node harness/cloud-service.mjs LAB [--show] [scenario...]
// The Linux side runs on a Mac too: both programs are told the platform.
import { WORK } from "./where.mjs";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
const W = WORK, here = new URL("..", import.meta.url).pathname;
const [lab, ...rest] = process.argv.slice(2), show = rest.includes("--show"), only = rest.filter((a) => a !== "--show");
const ROOT = `${W}/run/labs/${lab}/service`, BIN = `${ROOT}/bin`;
fs.rmSync(ROOT, { recursive: true, force: true }); fs.mkdirSync(BIN, { recursive: true });
const V = /const VERSION: str = "(.*)"/m.exec(fs.readFileSync(`${here}src/core.blood`, "utf8"))[1];
// One stand-in for every manager: it notes what it was asked and keeps the state in $HOME/.svc.
fs.writeFileSync(`${BIN}/launchctl`, `#!/bin/sh
D=$HOME/.svc; n=\${0##*/}; echo "$n $*" >> $D/log
[ -e "$D/fail-$n-$1" ] && exit 5
[ -e "$D/fail-$n-$2" ] && exit 5
has() { [ -e $D/$1 ]; }
case "$n $1 $2" in
  "launchctl print "*) has active;; "launchctl print-disabled "*) cat $D/disabled 2>/dev/null; exit 0;;
  "launchctl bootout "*) has active && rm $D/active;; "launchctl bootstrap "*) touch $D/active;; "launchctl enable "*) rm -f $D/disabled;;
  "systemctl --user is-enabled") has enabled && echo enabled;; "systemctl --user is-active") has active;;
  "systemctl --user enable") touch $D/enabled;; "systemctl --user restart") touch $D/active;; "systemctl --user stop") rm -f $D/active;;
  "systemctl --user disable") rm -f $D/active $D/enabled;; "systemctl --user show-environment") ! has nomanager;;
  "systemctl --user show") has active && printf 'ControlGroup=/user.slice/app.slice\\nMainPID=1\\n';;
  "loginctl show-user "*) cat $D/linger 2>/dev/null || echo yes;; "loginctl enable-linger "*) echo yes > $D/linger; rm -f $D/nomanager;;
  "busctl --user "*) has units && cat $D/units;;
esac
`, { mode: 0o755 });
for (const n of ["systemctl", "loginctl", "busctl", "systemd-run"]) fs.symlinkSync("launchctl", `${BIN}/${n}`);
fs.writeFileSync(`${ROOT}/linux.mjs`, 'Object.defineProperty(process, "platform", { value: "linux" });');
const sides = {
  orig: { argv: [process.execPath, `${W}/ref/app/apps/server/dist/bin.mjs`], install: [], env: (linux) => (linux ? { NODE_OPTIONS: `--import=${ROOT}/linux.mjs` } : {}) },
  blood: { argv: [`${here}build/t3b`], install: ["--client", `${W}/ref/app/apps/server/dist/client`], env: (linux) => (linux ? { T3_LAB_PLATFORM: "linux" } : {}) },
};
const homeOf = (side, name) => `${ROOT}/${side}/${name}`;
/** One made-up person: their home, and what the original would have downloaded. */
const person = (side, name, linux) => {
  const home = homeOf(side, name), base = `${home}/t3 & home`, dir = `${base}/runtime/versions/${V}`;
  fs.mkdirSync(`${home}/.svc`, { recursive: true }); fs.mkdirSync(`${home}/proj/tools`, { recursive: true });
  if (side === "orig") {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/t3`, `#!/bin/sh\n[ "$1" = __service-preflight ] && echo '{"status":"ready","version":"${V}","launcherProtocol":4}'\n`, { mode: 0o755 });
    fs.writeFileSync(`${dir}/.install-complete`, `${V}\n`);
  }
  const env = { HOME: home, USER: "lab", PATH: `${BIN}:${home}/proj/tools:${home}/x/node_modules/.bin:/usr/bin:/bin:/usr/sbin:/sbin`, TMPDIR: "/tmp", PWD: `${home}/proj`, T3CODE_TELEMETRY_ENABLED: "false", T3CODE_OTEL_SDK_DISABLED: "true", ...sides[side].env(linux) };
  const ask = (args, extra = {}, at = base) => {
    const s = sides[side], more = args[0] === "install" ? s.install : [], all = [...s.argv.slice(1), "service", ...args, ...more, "--base-dir", at];
    let r;
    try { r = { code: 0, out: execFileSync(s.argv[0], all, { env: { ...env, ...extra }, cwd: `${home}/proj`, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 90_000 }) }; }
    catch (e) { r = { code: e.status, out: `${e.stdout}${e.stderr}` }; }
    return r;
  };
  return { home, base, ask, svc: (f) => `${home}/.svc/${f}`, unit: linux ? `${home}/.config/systemd/user/t3code.service` : `${home}/Library/LaunchAgents/com.t3tools.t3code.service.plist`, state: `${base}/runtime/service-state.json`, pending: `${base}/runtime/.restart-pending` };
};
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return "-"; } };
const clean = (side, name, t) => t.replaceAll(homeOf(side, name), "HOME").replaceAll(`${process.execPath.replace(/\/node$/, "")}`, "PROGRAM").replaceAll(`${here}build/t3b`, "ENTRY").replaceAll(`${here}build`, "PROGRAM").replaceAll(`${W}/ref/app/apps/server/dist/bin.mjs`, "ENTRY").replace(/20\d\d-[\d-]+T[\d:.]+Z/g, "TIME").replace(/\x1b\[[\d;]*m/g, "");
/** Looks that the original takes at once come in any order. */
const calm = (t) => { const out = []; let run = []; const end = () => { out.push(...run.sort()); run = []; }; for (const l of t.split("\n")) if (l.startsWith("busctl ")) continue; else if (/ (print|print-disabled|show-user|show-environment|is-enabled|is-active)\b/.test(l)) run.push(l); else { end(); out.push(l); } end(); return out.join("\n"); };
/** What an error says, without how each command line frames it. */
const words = (r) => `${r.code === 0 ? 0 : "failed"} ${r.out.replace(/^\s*ERROR\s*/m, "").split("\n").filter((l) => !/^\s+at |^\s*\[cause\]|^\s*[{}]|^\s*$/.test(l)).map((l) => l.trim().replace(/^(\[[\d:.]+\] ERROR \(#\d+\): )?(\w*Error: )?/, "")).filter((l) => l !== "Using the downloaded release...").join("\n")}`;
const left = (p) => ["unit", "state", "pending"].map((k) => `${k}: ${read(p[k])}`).concat(`env: ${read(`${p.base}/service.env`)}`, `log: ${read(`${p.base}/userdata/logs/boot-service.log`)}`, `launcher: ${(() => { try { return fs.readdirSync(`${p.base}/runtime/launcher`).sort(); } catch { return "-"; } })()}`).join("\n");
const state = (o) => JSON.stringify({ protocol: 4, activeVersion: V, ...o });
const update = (o) => ({ id: "u1", fromVersion: V, targetVersion: "99.0.0", dbPath: "/x", status: "pending", ...o });
const both = {
  "installed twice": (p, t) => { t(["status"]); t(["install"]); t(["status"]); t(["install"]); t(["restart"]); t(["uninstall"]); t(["uninstall"]); t(["restart"]); t(["status"]); },
  "stopped and repaired": (p, t) => { t(["install"]); fs.rmSync(p.svc("active")); t(["status"]); t(["install"]); fs.appendFileSync(p.unit, "\n"); t(["status"]); t(["install"]); },
  "another home": (p, t) => { t(["install"]); const o = `${p.home}/other`; t(["status"], {}, o); t(["install"], {}, o); t(["restart"], {}, o); t(["uninstall"], {}, o); },
  "same home by another name": (p, t) => { t(["install"]); fs.symlinkSync(p.base, `${p.home}/link`); t(["status"], {}, `${p.home}/link`); },
  "newer version there": (p, t) => { t(["install"]); fs.writeFileSync(p.state, state({ activeVersion: "99.0.0" })); t(["status"]); t(["install"]); t(["install", "--allow-downgrade"]); },
  "update under way": (p, t) => { t(["install"]); fs.writeFileSync(p.state, state({ update: update() })); t(["status"]); t(["install"]); fs.rmSync(p.unit); t(["install"]); },
  "update finished": (p, t) => { t(["install"]); fs.writeFileSync(p.state, state({ update: update({ status: "failed", reason: "x" }) })); t(["status"]); },
  "state unreadable": (p, t) => { t(["install"]); for (const s of ["{", "{}", state({ protocol: 9 }), state({ update: { status: "pending" } }), state({ update: update({ fromVersion: "0.0.1" }) })]) { fs.writeFileSync(p.state, s); t(["status"]); } t(["install"]); },
  "restart to come": (p, t) => { t(["install"]); fs.writeFileSync(p.pending, V); t(["status"]); t(["restart"]); t(["status"]); },
  "bin folder kept": (p, t) => { t(["install"], { T3CODE_INSTALL_BIN_DIR: `${p.home}/b in` }); t(["status"]); fs.rmSync(p.svc("active")); t(["install"]); },
  "own service.env": (p, t) => { fs.mkdirSync(p.base, { recursive: true }); fs.writeFileSync(`${p.base}/service.env`, "# mine\nT3CODE_HOST=1.2.3.4\n"); t(["install"]); },
  "unit without a home": (p, t) => { t(["install"]); fs.writeFileSync(p.unit, read(p.unit).replaceAll("T3CODE_HOME", "OTHER")); t(["status"]); t(["restart"]); t(["uninstall"]); },
};
const mac = {
  "start refused": (p, t) => { fs.writeFileSync(p.svc("fail-launchctl-bootstrap"), ""); t(["install"]); t(["status"]); t(["install"]); },
  "disabled": (p, t) => { t(["install"]); fs.writeFileSync(p.svc("disabled"), '\t"com.t3tools.t3code.service" => disabled\n'); t(["status"]); fs.writeFileSync(p.svc("disabled"), '\t"com.t3tools.t3code.service" => true\n'); t(["status"]); t(["install"]); },
};
const linux = {
  "start refused": (p, t) => { fs.writeFileSync(p.svc("fail-systemctl-restart"), ""); t(["install"]); t(["status"]); },
  "stop refused": (p, t) => { t(["install"]); fs.rmSync(p.state); fs.writeFileSync(p.svc("fail-systemctl-stop"), ""); t(["install"]); },
  "from inside": (p, t) => { t(["install"]); const e = { T3_BOOT_SERVICE_UNIT: "t3code.service" }; t(["restart"], e); fs.rmSync(p.state); t(["install"], e); },
  "lingering off": (p, t) => { fs.writeFileSync(p.svc("linger"), "no"); t(["install"]); fs.writeFileSync(p.svc("linger"), "no"); t(["status"]); },
  "lingering refused": (p, t) => { fs.writeFileSync(p.svc("linger"), "no"); fs.writeFileSync(p.svc("fail-loginctl-enable-linger"), ""); t(["install"]); },
  "no session": (p, t) => { fs.writeFileSync(p.svc("linger"), ""); fs.writeFileSync(p.svc("nomanager"), ""); t(["install"]); },
  "no manager": (p, t) => { fs.writeFileSync(p.svc("nomanager"), ""); t(["install"]); },
  "another unit folder": (p, t) => { fs.writeFileSync(p.svc("units"), JSON.stringify({ type: "as", data: ["/a/systemd/user.control", `${p.home}/my units/systemd/user.control`, `${p.home}/my units/systemd/user`] })); t(["install"]); t(["status"]); },
  "own config folder": (p, t) => { const e = { XDG_CONFIG_HOME: `${p.home}/cfg` }; t(["install"], e); t(["status"], e); },
  "refused by systemd": (p, t) => { t(["install"], {}, `${p.home}/a"b`); },
};
let same = 0, different = 0;
const all = [["mac", false, { ...both, ...mac }], ["linux", true, { ...both, ...linux }]];
for (const [platform, isLinux, list] of all) for (const [title, act] of Object.entries(list)) {
  const name = `${platform} ${title}`;
  if (only.length && !only.some((o) => name.includes(o))) continue;
  const got = Object.keys(sides).map((side) => {
    const id = `${platform}-${title.replaceAll(" ", "-")}`, p = person(side, id, isLinux), out = [];
    act(p, (args, extra, at) => { fs.rmSync(p.svc("log"), { force: true }); const r = p.ask(args, extra, at); out.push([args.join(" "), clean(side, id, words(r)), calm(clean(side, id, read(p.svc("log")))), clean(side, id, left(p))]); });
    return out;
  });
  got[0].forEach((a, i) => { const b = got[1][i]; for (const [k, what] of [[1, "says"], [2, "runs"], [3, "leaves"]]) {
    if (show && k < 3) console.log(`${name} / ${a[0]} ${what}: ${b[k]}`);
    if (a[k] === b[k]) { same++; continue; }
    different++;
    const x = a[k].split("\n"), y = b[k].split("\n");
    console.log(`DIFFERENT ${name} / ${i} ${a[0]} ${what}\n  original: ${x.filter((l) => !y.includes(l)).join("\n            ") || "(order)"}\n  blood:    ${y.filter((l) => !x.includes(l)).join("\n            ") || "(order)"}`);
  } });
}
console.log(`${same} same, ${different} different`);
