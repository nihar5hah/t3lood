// Signs in to Grok Build in the browser way on both servers of the lab "accounts" and compares states and requests.
//   node harness/accounts-cursor.mjs [mode]     mode: ok | team | gone | slow   (harness/net/cursor.mjs reads it from the lab's mode.json)
import { readFileSync, writeFileSync } from "node:fs"; import { connect, labs } from "./t3.mjs";
const L = `${labs}/${process.env.LAB ?? "accounts"}`, mode = process.argv[2] ?? "ok", out = {}, wait = (ms) => new Promise((r) => setTimeout(r, ms));
writeFileSync(`${L}/mode.json`, JSON.stringify({ cursorLogin: mode }));
for (const w of process.argv[3] ? [process.argv[3]] : ["orig", "blood"]) {
  const s = await connect(process.env.LAB ?? "accounts", w), seen = [], lines = () => readFileSync(`${L}/net.${w}.jsonl`, "utf8").trim().split("\n");
  await s.call("server.updateSettings", { patch: { providerInstances: { cursor: { driver: "cursor", enabled: true, config: {} } } } }); await wait(1500);
  const before = lines().length;
  const sub = s.stream("provider.auth.subscribe", { instanceId: "cursor" }, (v) => seen.push(v)); await wait(500);
  const first = await s.call("provider.auth.start", { instanceId: "cursor" });
  for (let i = 0; i < 100 && !/succeeded|failed/.test(seen.at(-1)?.phase); i++) await wait(200);
  await wait(2500);
  const asked = lines().slice(before).map((l) => JSON.parse(l)).filter((x) => /cursor/.test(x.host));
  const done = await s.call("provider.auth.logout", { instanceId: "cursor" });
  await wait(400);
  const clean = (x) => JSON.stringify(x, null, 1).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "UUID").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/(R3JvayBCdWlsZB)[\w+\/=]+/g, "$1TIME").replace(/challenge=[\w-]+/g, "challenge=C").replace(/Bearer h\.\w+\.s/g, "Bearer MADE").replace(/(verifier\W+)[\w-]{20,}/g, "$1V");
  out[w] = clean({ first, seen, asked: asked.map(({ at, headers: h, b64, body, ...x }) => ({ ...x, body: b64 ?? body, headers: ["authorization", "content-type", "connect-protocol-version", "x-cursor-client-type"].map((k) => h[k]) })), done });
  (await import("node:fs")).mkdirSync("/tmp/t3b-accounts", { recursive: true }); writeFileSync(`/tmp/t3b-accounts/cursor-${mode}.${w}.json`, out[w] + "\n"); s.close();
}
console.log(out.orig === out.blood ? "same" : "differ", mode); process.exit(0);
