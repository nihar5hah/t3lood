// The lab's `curl`: every address beyond this machine is asked of the lab's internet (net.mjs) instead, so installers never fetch the real thing.
import { spawnSync } from "node:child_process";
const port = process.env.T3_LAB_NET, args = [], local = /^(localhost|127\.|\[::1\])/; let dropped = false, host = "";
for (const a of process.argv.slice(2)) {
  if (dropped) { dropped = false; continue; }
  if (a === "--proto" || a === "--proto-redir") { dropped = true; continue; }
  const m = /^https?:\/\/([^/?#]+)(.*)$/.exec(a);
  if (m && !local.test(m[1])) { if (!port) { console.error("curl: (7) this lab has no internet"); process.exit(7); } host = m[1]; args.push(`http://127.0.0.1:${port}${m[2] || "/"}`); } else args.push(a);
}
// A redirect would name a real host, so none is followed.
process.exit(spawnSync("/usr/bin/curl", ["-q", "--max-redirs", "0", ...(host ? ["-H", `x-lab-host: ${host}`] : []), ...args], { stdio: "inherit" }).status ?? 1);
