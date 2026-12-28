// Installs the background service in a made-up home, starts it the way launchd would from the file it wrote, and looks
// that the server answers and stops: node harness/cloud-run.mjs LAB PORT   (nothing else may use PORT; run cloud-service.mjs once before, for its stand-in launchctl)
// T3_APP=DIR takes the program that build.sh put there, which finds its own web client.
import { WORK } from "./where.mjs";
import { execFileSync, spawn } from "node:child_process"; import fs from "node:fs";
const W = WORK, here = new URL("..", import.meta.url).pathname;
const [lab, port] = process.argv.slice(2), L = `${W}/run/labs/${lab}`, HOME = `${L}/run-home`, base = `${HOME}/.t3`;
fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(base, { recursive: true }); fs.mkdirSync(`${HOME}/.svc`);
if (!fs.existsSync(`${L}/service/bin/launchctl`)) throw new Error("run cloud-service.mjs first");
fs.writeFileSync(`${base}/service.env`, `T3CODE_PORT=${port}\nT3CODE_TELEMETRY_ENABLED=false\nT3_LAB_NET=${fs.readFileSync(`${L}/net.blood.port`, "utf8").trim()}\nHOME=${HOME}\n`);
const env = { HOME, PATH: `${L}/service/bin:${L}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, TMPDIR: "/tmp", USER: "lab", T3CODE_HOME: base };
const app = process.env.T3_APP, t3 = (...a) => execFileSync(`${app ?? `${here}build`}/t3b`, a, { env, encoding: "utf8", timeout: 120000 });
console.log(t3("service", "install", ...(app ? [] : ["--client", `${W}/ref/app/apps/server/dist/client`])));
const file = `${HOME}/Library/LaunchAgents/com.t3tools.t3code.service.plist`, job = JSON.parse(execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }));
console.log("starts", job.ProgramArguments.join(" ").replaceAll(HOME, "~"));
const child = spawn(job.ProgramArguments[0], job.ProgramArguments.slice(1), { env: { HOME, USER: "lab", ...job.EnvironmentVariables, PATH: env.PATH }, cwd: job.WorkingDirectory ?? "/", stdio: ["ignore", "pipe", "pipe"] });
let out = ""; for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { out += d; });
const get = async (path) => { try { const r = await fetch(`http://127.0.0.1:${port}${path}`); return `${r.status} ${(await r.text()).slice(0, 60).replaceAll("\n", " ")}`; } catch { return ""; } };
let seen = ""; for (let i = 0; i < 100 && !seen; i++) { await new Promise((r) => setTimeout(r, 100)); seen = await get("/.well-known/t3/environment"); }
const page = await get("/"), end = new Promise((r) => child.once("exit", (code, signal) => r(`${code} ${signal}`)));
const status = t3("service", "status"); child.kill("SIGTERM"); const stop = setTimeout(() => child.kill("SIGKILL"), 20000), how = await end; clearTimeout(stop);
const after = await get("/"); fs.writeFileSync(`${L}/run-home.log`, out);
const ok = seen.startsWith("200") && page.startsWith("200 <!") && how === "0 null" && after === "";
console.log(`answers: ${seen}\npage: ${page}\nended: ${how}\nafter: ${after || "nothing answers"}\n${status}\n${t3("service", "uninstall")}`); console.log(ok ? "fine" : `WRONG, see ${L}/run-home.log`); process.exit(ok ? 0 : 1);
