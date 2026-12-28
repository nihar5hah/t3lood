#!/usr/bin/env node
// The labs' `az`: hands its command line, its stdin and the files it was pointed at to harness/net/azure.mjs, and prints what comes back.
import { readFileSync, writeFileSync } from "node:fs";
const argv = process.argv.slice(2), at = (o) => argv[argv.indexOf(o) + 1], read = (f) => (f === "-" ? readFileSync(0, "utf8") : readFileSync(f, "utf8"));
// Names of files mean nothing to the log, only what is in them.
const said = argv.map((a, i) => { if (argv[i - 1] === "--in-file") return JSON.stringify(sorted(JSON.parse(read(a)))); if (argv[i - 1] === "--out-file") return "OUT"; const m = /^(--?[\w-]+=|)@(.+)$/s.exec(a); return m ? `${m[1]}${m[2] === "-" ? "STDIN" : "FILE"}(${read(m[2])})` : a; });
function sorted(x) { return Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x; }
const words = argv.slice(0, argv.findIndex((a) => a.startsWith("-")) >>> 0).join("/") || "az";
const r = await fetch(`http://127.0.0.1:${process.env.T3_LAB_NET}/az/${words}`, { method: "POST", headers: { "x-lab-host": "dev.azure.com", "content-type": "application/json" }, body: JSON.stringify({ argv: said }) }), a = await r.json();
if (a.wait) await new Promise((d) => setTimeout(d, a.wait));
if (a.file !== undefined) writeFileSync(at("--out-file"), Buffer.from(a.file, "base64"));
if (a.err) process.stderr.write(a.err);
process.stdout.write(a.out ?? "", () => process.exit(a.code ?? 0));
