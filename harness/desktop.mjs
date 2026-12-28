// Starts a copy of the desktop app and checks it from outside, over Chromium's debugging port: window, server, a turn, a terminal,
// a browser tab the app draws, the resource page, a killed server, a restart, quitting and a killed app.
//   ./desktop.sh "T3 Code (Nightly).app" /some/where.noindex/blood.app && python3 -I harness/desktop-quiet.py /some/where.noindex/blood.app
//   node harness/desktop.mjs LAB blood|orig APP [keep]     orig: a copy made with T3B=none. Needs a lab (lab.sh LAB blood PORT, then down)
// `keep` leaves the app running and signs the harness in, so that preview-tools.mjs, preview-stream.mjs and preview-manager.mjs run on it.
// FINDER=1 opens it as the Finder does, outside the sandbox: its home is still its own, but it has the internet and could write anywhere.
// The app gets a home of its own in the lab (its data must end up in .t3-blood there), no internet, a made-up keychain, and may write nowhere else.
import { execFileSync, spawn } from "node:child_process"; import { createServer } from "node:http"; import { copyFileSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { labs } from "./t3.mjs";
const [lab, which, app, keep] = process.argv.slice(2), L = `${labs}/${lab}`, D = `${L}/desktop-${which}`, home = `${D}/home`, port = which === "orig" ? 47320 : 47310, debug = port + 1, H = process.env.HOME;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(what, f, ms = 20000) { for (const end = Date.now() + ms; ; await sleep(50)) { const v = await f().catch?.(() => 0); if (v) return v; if (Date.now() > end) throw new Error(`never: ${what}`); } }
let bad = 0; const check = (what, ok, more = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${more === "" ? "" : `: ${more}`}`); };

const targets = async () => (await fetch(`http://127.0.0.1:${debug}/json/list`)).json();
async function attach(url) {
  const ws = new WebSocket(url), wait = new Map(); let id = 0; await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (m) => { const v = JSON.parse(m.data), w = wait.get(v.id); wait.delete(v.id); w?.(v.result ?? v.error); };
  const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value;
  const click = async (e) => { const p = await until(e, () => js(`(()=>{const e=${e};if(!e)return 0;e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 }); await sleep(400); };
  return { send, js, click, text: (t) => send("Input.insertText", { text: t }), enter: async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); }, sees: (t, ms) => until(`"${t}" on the page`, () => js(`document.body.innerText.includes(${JSON.stringify(t)})`), ms) };
}
const button = (t) => `[...document.querySelectorAll("button,[role=option]")].find(e=>e.getClientRects().length&&${t}.test((e.getAttribute("aria-label")??"")+"\\n"+e.innerText))`;
const below = (pid) => execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8", maxBuffer: 1e8 }).split("\n").map((l) => /(\d+) +(\d+) (.*)/.exec(l)).filter((m) => m && +m[2] === pid).map((m) => ({ pid: +m[1], what: m[3] }));
const everyone = (pid) => [pid, ...below(pid).flatMap((c) => everyone(c.pid))];

async function start() {
  // The app's own sandbox would not start inside this one, hence --no-sandbox.
  const rules = `${readFileSync(join(dirname(new URL(import.meta.url).pathname), "lab.sb"), "utf8")}(deny file-write* (subpath "${H}"))(allow file-write* (subpath "${L}"))(deny file-read* ${[".claude", ".codex", ".ssh", ".t3/userdata", "Library/Keychains", "Library/Application Support"].map((x) => `(subpath "${H}/${x}")`).join(" ")})`;
  const out = openSync(`${D}/log`, "w"), program = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", `${app}/Contents/Info.plist`], { encoding: "utf8" })).CFBundleExecutable;
  const flags = ["--use-mock-keychain", `--remote-debugging-port=${debug}`, "--remote-debugging-address=127.0.0.1"], main = `${app}/Contents/MacOS/${program}`;
  const env = { HOME: home, CFFIXED_USER_HOME: home, USER: "lab", SHELL: "/bin/zsh", PATH: `${L}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: "en_US.UTF-8", TMPDIR: `${D}/tmp/`, T3CODE_PORT: String(port) }, at = Date.now();
  let p;
  if (process.env.FINDER) { // Opened by macOS, as the Finder does: Chromium's own sandbox is on, and LSEnvironment gives the rest.
    execFileSync("/usr/bin/open", ["-n", "-g", ...Object.entries(env).flatMap(([k, v]) => ["--env", `${k}=${v}`]), "--stdout", `${D}/log`, "--stderr", `${D}/log`, app, "--args", ...flags]);
    p = await until("the app", async () => below(1).find((c) => c.what.startsWith(main)));
  } else {
    p = spawn("/usr/bin/sandbox-exec", ["-p", rules, main, "--no-sandbox", ...flags], { cwd: `${L}/proj`, detached: true, stdio: ["ignore", out, out], env: { ...env, T3CODE_DISABLE_AUTO_UPDATE: "1", T3CODE_TELEMETRY_ENABLED: "false", T3CODE_OTEL_SDK_DISABLED: "true" } }); p.unref();
  }
  writeFileSync(`${D}/pid`, String(p.pid));
  const page = await until("a window", async () => (await targets()).find((t) => t.type === "page" && t.url.startsWith("t3code:")), 60000);
  const w = await attach(page.webSocketDebuggerUrl); await until("the client", () => w.js("document.querySelectorAll('button').length > 2"), 60000);
  return { pid: p.pid, w, ms: Date.now() - at };
}
const server = (pid) => below(pid).find((c) => c.what.includes("--bootstrap-fd"));
const answers = () => until("a server that answers", async () => (await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`)).ok);
async function quit(pid) { const all = everyone(pid), at = Date.now(), v = await (await fetch(`http://127.0.0.1:${debug}/json/version`)).json(); (await attach(v.webSocketDebuggerUrl)).send("Browser.close"); await until("the end", async () => !all.some(alive), 15000).catch(() => {}); return [all.filter(alive), Date.now() - at]; }
const t3 = (...args) => execFileSync(`${home}/.t3-blood/bin/t3`, args, { encoding: "utf8", env: { HOME: home, SHELL: "/bin/zsh", PATH: `${L}/bin:/usr/bin:/bin`, T3CODE_TELEMETRY_ENABLED: "false" } });

rmSync(D, { recursive: true, force: true }); for (const d of [`${home}/Library/Application Support`, `${D}/tmp`]) mkdirSync(d, { recursive: true });
for (const f of [".zprofile", ".gitconfig"]) copyFileSync(`${L}/home/${f}`, `${home}/${f}`);
const site = createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end("<title>Drawn</title><h1>Drawn by the app</h1><button onclick=\"document.title='pressed'\">Go</button>"); }); await new Promise((r) => site.listen(0, "127.0.0.1", r)); const url = `http://127.0.0.1:${site.address().port}/`;
let a;
try {
  a = await start(); let w = a.w; await answers(); const s = server(a.pid);
  check("a window with the client", true, `${a.ms} ms`); check("the server is the app's child", which === "orig" ? /T3 Code/.test(s?.what) : /Resources\/t3b\/t3b --bootstrap-fd 3$/.test(s?.what), s?.what);
  // With the internet there, T3 Connect's sign-in comes first.
  await until("the first page", async () => { if (await w.js(`!!${button("/Skip for now$/")}`)) await w.click(button("/Skip for now$/")); return w.js(`!!${button("/^\\n?Start$/")}`); }); await until("the welcome's end", async () => { if (!(await w.js("location.hash")).includes("welcome")) return true; await w.click(button("/^\\n?Start$/")); await sleep(1500); });
  check("the app's t3 command", /Added project/.test(t3("project", "add", `${L}/proj`)));
  await w.click(button("/, (Low|Medium|High)/")); await w.click(button("/^Claude\\n/")); await w.click(button("/^\\n?(Claude )?(Opus|Sonnet)/")); await w.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  const ask = async (t) => { await w.click(`document.querySelector('[aria-label^="Message "]')`); await w.text(t); await sleep(200); await w.click(button("/^Submit message/")); };
  await ask("hello"); await w.sees("Hello from the lab"); check("a turn", true);
  const drawn = async () => (await targets()).filter((t) => t.type === "webview").map((t) => t.title);
  await ask(`t3 preview_open ${JSON.stringify({ url })}`); await until("the tab", async () => (await drawn()).includes("Drawn")); await sleep(1500);
  await ask('t3 preview_act {"action":"click","locator":"text=Go"}'); await until("the click", async () => (await drawn()).includes("pressed")); check("an agent's tab is drawn by the app and hears its click", true);
  { if (!await w.js(`!!${button("/^Close pressed/")}`)) await w.click(button("/^Toggle right panel/")); await w.click(button("/^Close pressed/")); await until("the tab's end", async () => !(await drawn()).length, 8000).catch(() => {}); check("a closed tab leaves the app", !(await drawn()).length, (await drawn()).join()); }
  await ask('t3 preview_open {"url":"http://127.0.0.1:1/"}'); await sleep(2500); check("so does one the agent's tools dropped", !(await drawn()).length, (await drawn()).join());
  await w.click(button("/^Toggle terminal drawer/")); await until("a terminal", () => w.js("!!document.querySelector('.xterm,canvas')")); await sleep(1000); await w.click("document.querySelector('.xterm,canvas')"); await w.text(`echo $((6*7)) > ${D}/tmp/said`); await w.enter();
  check("a terminal", await until("what the terminal wrote", async () => readFileSync(`${D}/tmp/said`, "utf8").trim() === "42").catch(() => false));
  const chat = await w.js("location.hash"); await w.js("location.hash='#/settings/diagnostics'"); await w.sees("COLLECTION HEALTH"); await until("Electron's figures", () => w.js("/Electron main process\\s+No reported errors\\s+HEALTHY/.test(document.body.innerText) && /Renderer/.test(document.body.innerText) && /nominal|fair|serious|critical/.test(document.body.innerText)")); check("the resource page has the app's processes and power state", true);
  await w.js(`location.hash=${JSON.stringify(chat)}`);
  process.kill(s.pid, "SIGKILL"); const again = await until("a new server", async () => { const n = server(a.pid); return n && n.pid !== s.pid && n; }); await answers(); check("a killed server is started again", true, `${s.pid} -> ${again.pid}`);
  const [left, ms] = await quit(a.pid); check("quitting ends everything", !left.length, left.join() || `${ms} ms`);
  a = await start(); w = a.w; await answers(); await w.js(`location.hash=${JSON.stringify(chat)}`); await w.sees("Hello from the lab"); check("a restart keeps the chat", true, `${a.ms} ms`);
  if (keep) {
    const credential = JSON.parse(/\{[^]*\}/.exec(t3("auth", "pairing", "create", "--json"))[0]).credential, r = await fetch(`http://127.0.0.1:${port}/api/auth/browser-session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential }) });
    writeFileSync(`${L}/${which}.port`, String(port)); writeFileSync(`${L}/${which}.cookie`, r.headers.get("set-cookie").split(";")[0], { mode: 0o600 }); console.log(`running: pid ${a.pid}, port ${port}, debugging port ${debug}`);
  } else { const all = everyone(a.pid); process.kill(a.pid, "SIGKILL"); await until("the end", async () => !all.some(alive), 10000).catch(() => {}); check("a killed app leaves nothing", !all.some(alive), all.filter(alive).join()); }
} catch (e) { check(e.message, false); console.log(await a?.w.js("location.hash+' '+document.body.innerText.slice(0,1500)").catch(() => "")); if (a && alive(a.pid)) for (const p of everyone(a.pid)) try { process.kill(p, "SIGTERM"); } catch {} }
process.exit(bad ? 1 : 0);
