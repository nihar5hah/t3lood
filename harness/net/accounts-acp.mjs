// A made-up list of ACP agents and what they download: every kind of build, and the ways one can be bad.
// LABDIR/mode.json's "acpList": {version: "2.0.0", status: 500, text: "..", noFiles: true, extra: [..]}.
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const lab = process.argv[2], fake = join(dirname(fileURLToPath(import.meta.url)), "..", "accounts-fake.mjs"), D = "https://downloads.acp-lab.invalid", made = new Map(), sha = (b) => createHash("sha256").update(b).digest("hex");
const mode = () => { try { return JSON.parse(readFileSync(`${lab}/mode.json`, "utf8")).acpList ?? {}; } catch { return {}; } };
const program = `#!/bin/sh\nexec ${process.execPath} ${fake} acp "$@"\n`;
const file = (name) => {
  if (made.has(name)) return made.get(name); const [kind, version] = name.split("_"), dir = `${lab}/packages/acp-${name}`, out = `${dir}.out`; rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true }); mkdirSync(`${dir}/bin`, { recursive: true });
  writeFileSync(`${dir}/bin/agent`, program); chmodSync(`${dir}/bin/agent`, 0o644); writeFileSync(`${dir}/VERSION`, version ?? ""); if (kind === "link") { rmSync(`${dir}/bin/agent`); symlinkSync("/bin/echo", `${dir}/bin/agent`); } if (kind === "folder") { rmSync(`${dir}/bin/agent`); mkdirSync(`${dir}/bin/agent`); }
  if (kind === "raw") { made.set(name, Buffer.from(program)); return made.get(name); } if (kind === "junk") return Buffer.from("not an archive");
  if (kind === "zip") execFileSync("/usr/bin/zip", ["-qr", out, "."], { cwd: dir }); else execFileSync("/usr/bin/tar", [kind === "bz2" ? "-cjf" : "-czf", out, ...(kind === "unsafe" ? ["-P", "-s", ",^VERSION,../VERSION,"] : []), "-C", dir, "bin", "VERSION"]);
  const b = readFileSync(out); made.set(name, b); return b;
};
export default { hosts: ["cdn.agentclientprotocol.com", "downloads.acp-lab.invalid"], async handle(q) {
  const m = mode(), v = m.version ?? "1.0.0";
  if (q.host === "downloads.acp-lab.invalid") return m.noFiles || q.path.includes("gone") ? { status: 404, body: "" } : { headers: { "content-type": "application/octet-stream" }, body: file(q.path.split("/")[1]) };
  if (q.path !== "/registry/v1/latest/registry.json") return undefined;
  if (m.status) return { status: m.status, body: "" }; if (m.text !== undefined) return { body: m.text };
  const binary = (kind, end, more = {}) => ({ binary: { "darwin-aarch64": { archive: `${D}/${kind}_${v}/agent${end}`, cmd: "./bin/agent", args: ["--acp"], env: { ACP_LAB: kind }, ...more } } }), a = (id, distribution, more = {}) => ({ id, name: `Lab ${id.slice(4)}`, version: v, description: `Made up ${id}`, authors: ["Lab"], distribution, ...more });
  return { body: { version: "1.0.0", agents: [
    a("lab-tgz", binary("tgz", ".tar.gz", { sha256: sha(file(`tgz_${v}`)).toUpperCase() }), { website: "https://tgz.invalid/docs", license: "MIT" }), a("lab-zip", binary("zip", ".zip"), { repository: "https://zip.invalid/r" }), a("lab-bz2", binary("bz2", ".tbz2")), a("lab-raw", binary("raw", "")),
    a("lab-sum", binary("tgz", ".tgz", { sha256: "1".repeat(64) })), a("lab-unsafe", binary("unsafe", ".tar.gz")), a("lab-link", binary("link", ".tar.gz")), a("lab-folder", binary("folder", ".tar.gz")), a("lab-junk", binary("junk", ".tar.gz")), a("lab-other", binary("tgz", ".tar.gz", { cmd: "bin/other" })), a("lab-out", binary("tgz", ".tar.gz", { cmd: "../agent" })), a("lab-gone", binary("gone", ".tar.gz")),
    a("lab-linux", { binary: { "linux-x86_64": { archive: `${D}/tgz_${v}/a.tar.gz`, cmd: "bin/agent" } } }), a("lab-npx", { npx: { package: `@lab/agent-acp@${v}`, args: ["--acp"], env: { ACP_LAB: "npx" } } }), a("lab-uvx", { uvx: { package: `lab-py-acp==${v}`, args: ["serve"] } }), a("lab-both", { ...binary("tgz", ".tar.gz"), npx: { package: `lab-both@${v}` } }),
    a("lab-range", { npx: { package: "lab-range@^1.0.0" } }), a("lab-http", { binary: { "darwin-aarch64": { archive: "http://x.invalid/a.zip", cmd: "a" } } }), a("Lab-Upper", binary("raw", "")), ...(m.extra ?? []),
  ] } };
} };
