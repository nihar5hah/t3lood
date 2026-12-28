// npm's registry, for a machine without npm: answers with LABDIR/npm.json ({ status, body }), else 404.
import { readFileSync } from "node:fs"; import { join } from "node:path";
export default { hosts: ["registry.npmjs.org"], handle() { try { return JSON.parse(readFileSync(join(process.argv[2], "npm.json"), "utf8")); } catch { return { status: 404, body: { error: "Not found" } }; } } };
