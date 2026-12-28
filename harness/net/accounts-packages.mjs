// Made-up programs to install: the vendors' install scripts and Codex's own releases, small and with correct checksums.
// LABDIR/mode.json's "packages": {codex: newest version, agy: the same, noRelease, noFile, manifest, bad: "sum" | "unsafe" | "link" | "noHost" | "manifest" | "says" | "dead" | "tar" | "sums", status: 500, slow: ms, script: "fail" | "nothing" | "hang"}.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const lab = process.argv[2], fake = join(dirname(fileURLToPath(import.meta.url)), "..", "accounts-fake.mjs"), T = "aarch64-apple-darwin", made = new Map();
const mode = () => { try { return JSON.parse(readFileSync(`${lab}/mode.json`, "utf8")).packages ?? {}; } catch { return {}; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const program = (path, says, name, dead) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `#!/bin/sh\n${dead ? "exit 3" : `[ "$1" = --version ] && { echo "${says}"; exit 0; }\nexec ${process.execPath} ${fake} ${name} "$@"`}\n`); chmodSync(path, 0o755); };
export const codexPackage = (dir, version, bad) => {
  mkdirSync(dir, { recursive: true }); program(`${dir}/bin/codex`, `codex-cli ${bad === "says" ? "9.9.9" : version}`, "codex", bad === "dead"); program(`${dir}/bin/codex-code-mode-host`, "host", "host"); program(`${dir}/codex-path/rg`, "ripgrep 15", "rg");
  if (bad === "noHost") writeFileSync(`${dir}/bin/codex-code-mode-host`, ""); if (bad === "link") symlinkSync("codex", `${dir}/bin/other`);
  writeFileSync(`${dir}/codex-package.json`, JSON.stringify({ layoutVersion: 1, version: bad === "manifest" ? "9.9.9" : version, target: T, entrypoint: "bin/codex" }));
};
const codex = (version, bad = "") => {
  const key = `${version}:${bad}`; if (made.has(key)) return made.get(key);
  const dir = `${lab}/packages/codex-${version}-${bad}`, file = `${dir}.tar.gz`; rmSync(dir, { recursive: true, force: true }); codexPackage(dir, version, bad);
  execFileSync("/usr/bin/tar", ["-czf", file, ...(bad === "unsafe" ? ["-P", "-s", ",^codex-path,../codex-path,"] : []), "-C", dir, "codex-package.json", "bin", "codex-path"]);
  const bytes = bad === "tar" ? Buffer.from("not an archive") : readFileSync(file); made.set(key, bytes); return bytes;
};
// Antigravity's own release: one program in an archive. bad: "sum" | "two" | "name" | "dead" | "says" | "tar" | "link".
const agy = (version, bad = "") => {
  const key = `agy:${version}:${bad}`; if (made.has(key)) return made.get(key);
  const dir = `${lab}/packages/agy-${version}-${bad}`, file = `${dir}.tar.gz`, name = bad === "name" ? "agy" : "antigravity"; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${name}`, `#!/bin/sh\n${bad === "dead" ? "exit 3" : `T3FAKE_VERSION=${bad === "says" ? "9.9.9" : version} exec ${process.execPath} ${fake} agy "$@"`}\n`); chmodSync(`${dir}/${name}`, 0o755); if (bad === "two") writeFileSync(`${dir}/more`, "x"); if (bad === "link") { rmSync(`${dir}/${name}`); symlinkSync("/bin/echo", `${dir}/${name}`); }
  execFileSync("/usr/bin/tar", ["-czf", file, "-C", dir, name, ...(bad === "two" ? ["more"] : [])]); const bytes = bad === "tar" ? Buffer.from("not an archive") : readFileSync(file); made.set(key, bytes); return bytes;
};
const script = (name, says) => `#!/bin/sh\nset -e\necho "Installing ${name}"\nmkdir -p "$HOME/.local/bin"\nprintf '#!/bin/sh\\n[ "$1" = --version ] && { echo "${says}"; exit 0; }\\nexec ${process.execPath} ${fake} ${name} "$@"\\n' > "$HOME/.local/bin/${name}"\nchmod +x "$HOME/.local/bin/${name}"\necho done\n`;
export default { hosts: ["registry.npmjs.org", "github.com", "chatgpt.com", "claude.ai", "antigravity.google", "antigravity-cli-auto-updater-974169037036.us-central1.run.app", "storage.googleapis.com"], async handle(q) {
  const m = mode(), newest = m.codex ?? "0.172.0";
  if (q.host === "registry.npmjs.org") return q.path === "/@openai/codex/latest" ? (m.status ? { status: m.status, body: {} } : { body: { name: "@openai/codex", version: newest } }) : undefined;
  if (q.host === "github.com") {
    const at = /^\/openai\/codex\/releases\/download\/rust-v([^/]+)\/(.+)$/.exec(q.path); if (!at) return undefined;
    if (at[2] === "codex-package_SHA256SUMS") return m.bad === "sums" ? { status: 404, body: "" } : { body: `${"0".repeat(64)}  codex-package-other.tar.gz\n${m.bad === "sum" ? "1".repeat(64) : createHash("sha256").update(codex(at[1], m.bad)).digest("hex")}  codex-package-${T}.tar.gz\n` };
    if (m.slow) await wait(m.slow); return m.status ? { status: m.status, body: "" } : { headers: { "content-type": "application/octet-stream" }, body: codex(at[1], m.bad) };
  }
  if (q.host.startsWith("antigravity-cli-auto-updater")) { const version = m.agy ?? "1.6.2"; return m.status || m.noRelease ? { status: m.status ?? 500, body: "" } : { body: { version, url: `https://storage.googleapis.com/antigravity-public/antigravity-cli/${version}-123/darwin-arm/cli_mac_arm64.tar.gz`, sha512: m.bad === "sum" ? "1".repeat(128) : createHash("sha512").update(agy(version, m.bad)).digest("hex"), ...(m.manifest ?? {}) } }; }
  if (q.host === "storage.googleapis.com") { const at = /^\/antigravity-public\/antigravity-cli\/([^/]+)-123\/darwin-arm\/cli_mac_arm64\.tar\.gz$/.exec(q.path); if (!at) return undefined; if (m.slow) await wait(m.slow); return m.noFile ? { status: 404, body: "" } : { headers: { "content-type": "application/octet-stream" }, body: agy(at[1], m.bad) }; }
  const vendor = { "chatgpt.com/codex/install.sh": ["codex", "codex-cli 0.171.0"], "claude.ai/install.sh": ["claude", "2.1.300 (Claude Code)"], "antigravity.google/cli/install.sh": ["agy", m.says ?? "1.6.0"] }[q.host + q.path];
  if (!vendor) return undefined;
  if (m.slow) await wait(m.slow); if (m.status) return { status: m.status, body: "" };
  return { body: m.script === "fail" ? "echo no >&2\nexit 7\n" : m.script === "nothing" ? "echo nothing\n" : m.script === "hang" ? "sleep 60\n" : script(...vendor) };
} };
