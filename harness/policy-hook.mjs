// Loaded into the original with NODE_OPTIONS=--import: it finds the lab's policy.json where the machine's would be.
import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const HERE = "/Library/Application Support/T3Code/policy.json", own = process.env.T3CODE_DEV_MANAGED_POLICY_PATH;
if (own) { for (const k of Object.keys(fs)) { const f = fs[k]; if (typeof f === "function" && /^(access|stat|lstat|readFile|open|exists)(Sync)?$/.test(k)) fs[k] = Object.assign((p, ...a) => f(p === HERE ? own : p, ...a), f); } syncBuiltinESMExports(); }
