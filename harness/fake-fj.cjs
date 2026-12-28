#!/usr/bin/env node
// A Forgejo CLI for the labs: what the servers run of it is `version`, `auth list` and `--host URL whoami`. HOME/fj.json changes it:
// { broken: true } refuses `version`, { renew: "TOKEN" } writes a new token as fj does for an OAuth sign-in, { error: "TEXT" } fails whoami.
const fs = require("node:fs"), path = require("node:path"), a = process.argv.slice(2), home = process.env.HOME;
const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(home, f), "utf8")); } catch { return {}; } }, set = read("fj.json"), KEYS = "Library/Application Support/forgejo-cli.forgejo-cli/keys.json";
const die = (m, code = 1) => { console.error(m); process.exit(code); };
try { fs.appendFileSync(path.join(home, "../fj.log"), JSON.stringify([process.cwd(), ...a]) + "\n"); } catch {}
if (a[0] === "version") set.broken ? die("fj: cannot start", 3) : console.log("fj v0.6.0");
else if (a[0] === "auth" && a[1] === "list") { const l = Object.keys(read(KEYS).hosts ?? {}); console.log(l.length ? l.join("\n") : "No logins."); }
else if (a[0] === "--host" && a[2] === "whoami") {
  if (process.cwd() !== fs.realpathSync(home)) die("error: could not read the repository");
  if (set.error) die(set.error);
  if (set.renew) { const k = read(KEYS), h = a[1].replace(/^\w+:\/\//, ""); k.hosts[h].token = set.renew; fs.writeFileSync(path.join(home, KEYS), JSON.stringify(k)); }
  console.log("currently signed in");
} else die(`error: unrecognized subcommand '${a.join(" ")}'`, 2);
