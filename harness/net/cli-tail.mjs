// The lab's tailnet: NAME.tail.invalid leads to the server that harness/cli-serve.mjs runs, whose port is in LAB/serve/SIDE/port.
import { readFileSync } from "node:fs"; import { join } from "node:path";
export default { hosts: ["*.tail.invalid", "*.tail.invalid:8443"], async handle(q) {
  let port; try { port = readFileSync(join(process.argv[2], "serve", q.side, "port"), "utf8"); } catch { return { status: 502, body: "" }; }
  const r = await fetch(`http://127.0.0.1:${port}${q.path}`); return { status: r.status, body: await r.text(), headers: { "content-type": r.headers.get("content-type") ?? "text/plain" } };
} };
