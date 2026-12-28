#!/usr/bin/env node
// A GitHub CLI that is signed in to the labs' made-up GitHub (net/github.mjs). It only hands out the token: whoever still runs
// `gh pr ...` differs from the original, which talks to the API itself. Every call is logged in LABDIR/gh.log.
import { appendFileSync } from "node:fs"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const a = process.argv.slice(2), opt = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a[i + 1]; };
try { appendFileSync(join(process.env.HOME, "../gh.log"), JSON.stringify(a) + "\n"); } catch {}
const die = (m) => { console.error(m); process.exit(1); }, host = opt("--hostname") ?? opt("--host") ?? "github.com";
if (a[0] === "--version") console.log("gh version 2.80.0 (2026-10-01)\nhttps://github.com/cli/cli/releases/tag/v2.80.0");
else if (host !== "github.com") die(`no oauth token found for ${host}`);
else if (a[0] === "auth" && a[1] === "token") { const who = opt("--user") ?? "labby"; if (who !== "labby" && who !== "robin") die("no oauth token found for that account"); console.log(who === "labby" ? "gho_lab" : "gho_robin"); }
else if (a[0] === "auth" && a[1] === "status") console.log(a.includes("--json") ? JSON.stringify({ hosts: { "github.com": [{ state: "success", active: true, host: "github.com", login: "labby", tokenSource: "keyring", scopes: "repo, read:org, workflow", gitProtocol: "https" }] } }) : "github.com\n  ✓ Logged in to github.com account labby (keyring)\n  - Active account: true");
else if (a[0] === "config" && a[1] === "get") { if (a[2] === "user") console.log("labby"); else if (a[2] === "git_protocol") console.log("https"); else console.log(""); }
else die(`unknown command: gh ${a.join(" ")}`);
