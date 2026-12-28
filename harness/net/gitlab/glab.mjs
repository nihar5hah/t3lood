// The labs' `glab`. It keeps nothing itself: what it was started with goes to the lab's made-up gitlab.com (../gitlab.mjs), which answers what to
// print, so that the calls of both servers land in net.*.jsonl and can be compared. Only `mr checkout` works here, on the checkout it runs in.
import { spawnSync } from "node:child_process"; import { readFileSync } from "node:fs";
const argv = process.argv.slice(2), git = (...a) => spawnSync("git", a, { encoding: "utf8", timeout: 20000 });
const said = {
  argv, host: process.env.GITLAB_HOST ?? "",
  // An empty variable is none; which ones came along shows whether a sign-in went to a foreign host. Never their values.
  tokens: ["GITLAB_TOKEN", "GITLAB_ACCESS_TOKEN", "OAUTH_TOKEN"].filter((n) => process.env[n]),
  remotes: [...new Set((git("remote", "-v").stdout ?? "").split("\n").filter(Boolean).map((l) => l.replace(/^\S+\t| \(\w+\)$/g, "")))],
  stdin: argv.includes("-") || argv.some((a) => a.endsWith("=@-")) ? readFileSync(0, "utf8") : "",
};
// JSON goes along as such: the order of its fields says nothing.
if (argv.includes("--input")) said.stdin = JSON.parse(said.stdin);
const r = await (await fetch(`http://127.0.0.1:${process.env.T3_LAB_NET}/glab`, { method: "POST", headers: { "x-lab-host": "gitlab.com" }, body: JSON.stringify(said), signal: AbortSignal.timeout(100000) })).json();
for (const a of r.git ?? []) { const g = git(...a); if (g.status) { process.stderr.write(g.stderr); process.exit(g.status); } }
process.exitCode = r.code; process.stdout.write(r.out ?? ""); process.stderr.write(r.err ?? "");
