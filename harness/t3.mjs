// Talks to a lab server like the web client does.
//   node harness/t3.mjs LAB orig|blood call TAG '{"json":1}'          one method, prints its exit
//   node harness/t3.mjs LAB orig|blood stream TAG '{"json":1}' [MS]   prints values for MS (default 1500)
//   node harness/t3.mjs LAB orig|blood get /path                      an authenticated GET
//   node harness/t3.mjs LAB diff TAG '{"json":1}'                     both servers' results, side by side
// As a library: const s = await connect("LAB", "blood"); await s.call(tag, payload); s.stream(tag, payload, onValue)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
// T3_CHECK=1: complain about whatever the web client would reject.
const { wrong } = process.env.T3_CHECK ? await import("./valid.mjs") : { wrong: () => "" };
const check = (tag, what, json) => { const w = wrong(tag, what, json); if (w) console.log(`REJECTED ${tag} ${what}: ${w}\n   ${JSON.stringify(json).slice(0, 600)}`); };
export const labs = readFileSync(join(here, "lab.env"), "utf8").match(/^W=(.*)$/m)[1] + "/run/labs";
export async function session(lab, which) {
  const port = readFileSync(`${labs}/${lab}/${which}.port`, "utf8").trim(), base = `http://127.0.0.1:${port}`, jar = `${labs}/${lab}/${which}.cookie`;
  if (existsSync(jar)) {
    const cookie = readFileSync(jar, "utf8");
    if ((await (await fetch(base + "/api/auth/session", { headers: { cookie } })).json()).authenticated) return { base, cookie };
  }
  const out = execFileSync(join(here, "lab.sh"), [lab, `pair-${which}`], { encoding: "utf8" });
  const credential = which === "orig" ? JSON.parse(out.slice(out.indexOf("{"))).credential ?? out.match(/[2-9A-HJ-NP-Z]{12}/)[0] : out.match(/token=(\w+)/)[1];
  const res = await fetch(base + "/api/auth/browser-session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential }) });
  if (!res.ok) throw new Error(`pairing ${which}: ${res.status} ${await res.text()}`);
  const cookie = res.headers.get("set-cookie").split(";")[0];
  writeFileSync(jar, cookie);
  return { base, cookie };
}
export async function connect(lab, which, { window = 4 } = {}) {
  const { base, cookie } = await session(lab, which);
  const url = `${base.replace("http", "ws")}/ws?orchestrationProtocol=2&ackWindow=${window}&clientSurface=web&clientCapabilities=settingsSecretReferences%2ChttpUsageLimitSources`;
  const ws = new WebSocket(url, { headers: { cookie } });
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = (e) => bad(new Error("socket refused: " + (e.message ?? ""))); });
  let next = 0; const waiting = new Map(), seen = new Map();
  // Like the web client: one Ack per window of chunks, except on a terminal, which acks every chunk.
  const ack = (id, tag) => { const n = (seen.get(id) ?? 0) + 1; if (n < window && tag !== "terminal.attach" && tag !== "terminal.observe") return seen.set(id, n); seen.set(id, 0); ws.send(JSON.stringify({ _tag: "Ack", requestId: id })); };
  let parts = "";
  ws.onmessage = (e) => {
    if (e.data[0] === "\u001e") { parts += e.data.slice(1); return; }
    const text = parts + e.data; parts = "";
    for (const m of [JSON.parse(text)].flat()) {
      const w = waiting.get(m.requestId);
      if (m._tag === "Chunk") { for (const v of m.values) { if (w) check(w.tag, "value", v); w?.onValue?.(v); } ack(m.requestId, w?.tag); }
      if (m._tag === "Exit") { waiting.delete(m.requestId); if (w && m.exit._tag === "Success") check(w.tag, "ok", m.exit.value); if (w && m.exit._tag === "Failure") for (const c of m.exit.cause) if (c._tag === "Fail") check(w.tag, "error", c.error); w?.done(m.exit); }
    }
  };
  const send = (tag, payload, onValue) => {
    const id = next++;
    const done = new Promise((done) => waiting.set(id, { tag, onValue, done }));
    ws.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] }));
    return { id, done, stop: () => ws.send(JSON.stringify({ _tag: "Interrupt", requestId: id })) };
  };
  return { ws, base, cookie, call: (tag, payload = {}) => send(tag, payload).done, stream: send, close: () => ws.close() };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [lab, which, verb, tag, json, ms] = process.argv[3] === "diff" ? [process.argv[2], "both", "call", process.argv[4], process.argv[5]] : process.argv.slice(2);
  for (const w of which === "both" ? ["orig", "blood"] : [which]) {
    if (which === "both") console.log(`--- ${w}`);
    if (verb === "get") {
      const { base, cookie } = await session(lab, w), r = await fetch(base + tag, { headers: { cookie } });
      console.log(r.status, r.headers.get("content-type")); console.log(await r.text()); continue;
    }
    const s = await connect(lab, w), payload = JSON.parse(json ?? "{}");
    if (verb === "stream") { s.stream(tag, payload, (v) => console.log(JSON.stringify(v))).done.then((x) => console.log("EXIT", JSON.stringify(x))); await new Promise((r) => setTimeout(r, Number(ms ?? 1500))); }
    else console.log(JSON.stringify(await Promise.race([s.call(tag, payload), new Promise((r) => setTimeout(r, Number(ms ?? 15000), "no answer in time"))]), null, 1));
    s.close();
  }
  process.exit(0);
}
