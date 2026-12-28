// T3 Code's releases for `t3 update`: what each made-up version does is in its number. Everything else on GitHub is github.mjs's.
import { execFileSync } from "node:child_process"; import { createHash } from "node:crypto"; import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import github from "./github.mjs";
// 9.0.0 works. 9.0.1 refuses the database, 9.0.2 fails its check, 9.0.3 says nothing of use, 9.0.4 names another version,
// 9.0.5 has a wrong checksum, 9.0.6 no archive for this machine, 9.0.7 no archive at all, 9.0.8 is no archive, 9.0.9 a draft.
const says = { "9.0.1": (v) => `echo '{"status":"blocked","version":"${v}","reason":"This database is too new."}'`, "9.0.2": () => "exit 3", "9.0.3": () => "echo hello", "9.0.4": () => `echo '{"status":"ready","version":"1.0.0","launcherProtocol":'$5'}'` };
const built = new Map(), index = { stable: "9.0.0", nightly: "9.1.0-nightly.20270101.1" };
const archive = (v) => {
  if (built.has(v)) return built.get(v);
  const d = mkdtempSync(join(tmpdir(), "t3b-cli-release-")), stem = `t3-${v}-darwin-arm64`; mkdirSync(join(d, stem));
  writeFileSync(join(d, stem, "t3"), `#!/bin/sh\n[ "$1" = __service-preflight ] || { echo "release ${v}: $*"; exit; }\n${(says[v] ?? (() => `echo '{"status":"ready","version":"${v}","launcherProtocol":'$5'}'`))(v)}\n`, { mode: 0o755 });
  execFileSync("/usr/bin/tar", ["-czf", join(d, "a"), "-C", d, stem]); const b = v === "9.0.8" ? Buffer.from("no archive") : readFileSync(join(d, "a")); rmSync(d, { recursive: true }); built.set(v, b); return b;
};
const file = (v, name) => {
  const mine = `t3-${v}-darwin-arm64.tar.gz`;
  if (name === "SHA256SUMS") return { body: `${v === "9.0.5" ? "0".repeat(64) : createHash("sha256").update(archive(v)).digest("hex")}  ${v === "9.0.6" ? "t3-other.tar.gz" : mine}\n` };
  return name === mine && v !== "9.0.7" ? { body: archive(v), headers: { "content-type": "application/gzip" } } : { status: 404, body: "Not Found" };
};
export default { hosts: ["api.github.com", "github.com", "releases.invalid", "mirror.invalid", "empty.invalid"], handle: (q, state) => {
  const at = /\/v([^/]+)\/([^/]+)$/.exec(q.path);
  if (q.host === "releases.invalid" || q.host === "mirror.invalid") return at ? file(decodeURIComponent(at[1]), at[2]) : { status: 404, body: "Not Found" };
  if (q.host === "github.com" && q.path.startsWith("/pingdotgg/t3code/releases/download/")) return /preview|9\.0\.9/.test(at[1]) ? { status: 404, body: "Not Found" } : { status: 302, headers: { location: `https://releases.invalid/v${at[1]}/${at[2]}` }, body: "" };
  if (q.host === "api.github.com" && q.path === "/repos/pingdotgg/t3code/releases") {
    const token = q.headers.authorization;
    if (token === "Bearer bad") return { status: 401, body: { message: "Bad credentials" } };
    if (token === "Bearer odd") return { body: { message: "odd" } };
    if (token === "Bearer empty") return { body: [] };
    const page = Number(q.query.get("page")), one = (v, draft = false) => ({ tag_name: `v${v}`, draft, assets: ["SHA256SUMS", `t3-${v}-darwin-arm64.tar.gz`].map((name) => ({ name, url: `https://api.github.com/assets/v${v}/${name}` })) });
    if (page > 2) return { body: [] };
    return { body: page === 2 ? [one(index.stable)] : [one("9.2.0-preview.20270102.1", true), one("not-a-version"), one("9.0.9", true), ...(Number(q.query.get("per_page")) === 5 ? [] : [one(index.nightly)])] };
  }
  if (q.host === "api.github.com" && q.path.startsWith("/assets/")) return q.headers.authorization === "Bearer good" ? file(at[1], at[2]) : { status: 404, body: { message: "Not Found" } };
  return github.handle?.(q, state);
}, upgrade: github.upgrade };
