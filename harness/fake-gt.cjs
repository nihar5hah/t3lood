#!/usr/bin/env node
// A Gitea CLI 2.0 for the labs, asked for `version`, `auth status`, `config get`, `api` and `pr checkout`. HOME/gt.json is its configuration:
// { accounts: [{ host, user, active, verified, error?, token }], ssh: { URL: HOST }, default: URL, graphite: true (another program of that name), broken: true }.
const fs = require("node:fs"), http = require("node:http"), path = require("node:path"), { execFileSync } = require("node:child_process"), a = process.argv.slice(2), home = process.env.HOME;
let set = {}; try { set = JSON.parse(fs.readFileSync(path.join(home, "gt.json"), "utf8")); } catch {}
const opt = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a[i + 1]; }, die = (m, code = 1) => { console.error(m); process.exit(code); };
try { fs.appendFileSync(path.join(home, "../gt.log"), JSON.stringify(a) + "\n"); } catch {}
const api = (url, method, token, body, done) => { const u = new URL(url), q = http.request({ host: "127.0.0.1", port: process.env.T3_LAB_NET, path: u.pathname + u.search, method, headers: { "x-lab-host": u.host, authorization: `token ${token}`, ...(body ? { "content-type": "application/json" } : {}) } }, (r) => { const p = []; r.on("data", (d) => p.push(d)); r.on("end", () => done(r, Buffer.concat(p))); }); q.end(body); };
const account = () => (set.accounts ?? []).find((x) => x.host === opt("--host") && (opt("--user") === undefined ? x.active : x.user === opt("--user")));
if (set.graphite) die("ERROR: Unknown command. Run gt --help", 1);
else if (a[0] === "version") console.log("gt version 2.0.1");
else if (a[0] === "auth" && a[1] === "status") { if (set.broken) die("could not read config"); const f = opt("--json").split(","); console.log(JSON.stringify((set.accounts ?? []).map((x) => Object.fromEntries(f.map((k) => [k, x[k] ?? null]))))); }
else if (a[0] === "config" && a[1] === "get") { const v = a[2] === "ssh_host" ? set.ssh?.[opt("--host")] : a[2] === "default_host" ? set.default : undefined; v ? console.log(v) : die(`no such setting: ${a[2]}`); }
else if (a[0] === "api") {
  const who = account(); if (!who?.token) die("not signed in", 4);
  const go = (body) => api(a.at(-1), opt("--method"), who.token, body, (r, out) => { process.stderr.write(`HTTP/1.1 ${r.statusCode} ${r.statusMessage}\n${Object.entries(r.headers).map(([k, v]) => `${k}: ${v}\n`).join("")}\n`); fs.writeSync(1, out); process.exitCode = r.statusCode >= 400 ? 1 : 0; });
  a.includes("--input") ? go(fs.readFileSync(0)) : go();
} else if (a[0] === "pr" && a[1] === "checkout") {
  const who = account(); if (!who) die("not signed in", 4);
  api(`${opt("--host")}/api/v1/repos/${opt("--repo")}/pulls/${a[2]}`, "GET", who.token, undefined, (r, out) => { if (r.statusCode !== 200) die("no such pull request"); const p = JSON.parse(out); try { execFileSync("git", ["fetch", "-q", "origin", `+refs/pull/${a[2]}/head:refs/heads/${p.head.ref}`]); execFileSync("git", ["checkout", "-q", p.head.ref]); } catch (e) { die(String(e)); } });
} else die(`unknown command "${a[0]}" for "gt"`);
