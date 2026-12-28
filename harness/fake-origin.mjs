#!/usr/bin/env node
// The `origin` command line tool of the labs' made-up Cursor Origin (net/origin.mjs, which answers for it, so that each server of a
// lab has a session of its own and every call is in the log of requests). Only `pr checkout` does something here: with git.
import { execFileSync } from "node:child_process"; import http from "node:http";
const args = process.argv.slice(2), body = JSON.stringify({ args });
if (args[0] === "--version") { console.log("origin 0.9.1 (lab)"); process.exit(0); }
const q = http.request({ port: Number(process.env.T3_LAB_NET), host: "127.0.0.1", method: "POST", path: `/${args.slice(0, 2).join("/")}`, headers: { "x-lab-host": "origin-tool.invalid", "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (r) => {
  const parts = []; r.on("data", (d) => parts.push(d)); r.on("end", () => {
    const { code = 0, out = "", err = "", git = [] } = JSON.parse(Buffer.concat(parts).toString("utf8"));
    for (const a of git) try { execFileSync("git", a, { stdio: ["ignore", "ignore", "pipe"], timeout: 20000 }); } catch (e) { console.error(`Error: ${String(e.stderr).trim()}`); process.exit(1); }
    if (out) process.stdout.write(`${out}\n`); if (err) process.stderr.write(`${err}\n`); process.exitCode = code;
  });
});
q.on("error", (e) => { console.error(`Error: ${e.message}`); process.exit(1); }); q.end(body);
