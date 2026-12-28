// Google's download of Chromium, never the real one. The file `chrome-download` in the lab's folder says how it answers:
// `404`, `small`, `large`, `wrong`, `slow`, or the path of an archive. Without the file: 404.
import { existsSync, readFileSync } from "node:fs"; import { join } from "node:path";
const BYTES = 105_060_087;
export default { hosts: ["storage.googleapis.com"], async handle() {
  const file = join(process.argv[2], "chrome-download"), how = existsSync(file) ? readFileSync(file, "utf8").trim() : "404", type = { "content-type": "application/zip" };
  if (how === "small") return { headers: type, body: Buffer.alloc(1000) };
  if (how === "large") return { headers: type, body: Buffer.alloc(BYTES + 5) };
  if (how === "wrong") return { headers: type, body: Buffer.alloc(BYTES) };
  if (how === "slow") { await new Promise((r) => setTimeout(r, 60000)); return { status: 404 }; }
  if (how.startsWith("/")) return { headers: type, body: readFileSync(how) };
  return { status: 404, body: "gone" };
} };
