#!/usr/bin/env node
// A GitCafe CLI for the labs: `--version`, `auth status --json` and `auth http credential get`. HOME/cafe.json changes it:
// { signedOut: true }, { token: "TOKEN" }, { exit: N } fails without a word, { broken: true } refuses `--version`.
const fs = require("node:fs"), path = require("node:path"), a = process.argv.slice(2), home = process.env.HOME;
const set = (() => { try { return JSON.parse(fs.readFileSync(path.join(home, "cafe.json"), "utf8")); } catch { return {}; } })(), asked = a.join(" ");
try { fs.appendFileSync(path.join(home, "../cafe.log"), JSON.stringify([process.env.CAFE_NO_UPDATE_CHECK ?? "", process.env.CAFE_TOKEN ? "with a token" : "", ...a]) + "\n"); } catch {}
if (asked === "--version") { if (set.broken) process.exit(3); console.log("cafe 1.4.0"); process.exit(0); }
if (set.exit) process.exit(set.exit);
const signedOut = set.signedOut && !process.env.CAFE_TOKEN;
if (/^--host https:\/\/git\.cafe\/api --no-input --no-update-check auth status --json$/.test(asked)) {
  if (signedOut) { console.error("Checking…\n" + JSON.stringify({ schemaVersion: 1, error: { code: "AUTHENTICATION_REQUIRED", message: "Sign in with `cafe auth login`.", status: null } })); process.exit(1); }
  console.log(JSON.stringify({ schemaVersion: 1, data: { host: "https://git.cafe/api", username: "labby" } }));
} else if (/^auth http credential --host https:\/\/[a-z.]+\/api get$/.test(asked)) {
  const input = fs.readFileSync(0, "utf8"), host = /^protocol=https\nhost=([a-z.]+)\n\n$/.exec(input)?.[1];
  if (!host || a[4] !== `https://${host}/api`) { console.error("unexpected input"); process.exit(2); }
  if (signedOut) process.exit(1);
  console.log(`protocol=https\nhost=${host}\nusername=labby\npassword=${set.token ?? "cafe_lab"}\n`);
} else { console.error(`unknown command: ${asked}`); process.exit(2); }
