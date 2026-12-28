// Upload links on both servers, status and text side by side: node harness/uploads.mjs LAB [big]
import net from "node:net"; import { execFileSync } from "node:child_process"; import { readFileSync, readdirSync } from "node:fs"; import { randomBytes } from "node:crypto";
import { connect, labs } from "./t3.mjs";
const lab = process.argv[2], rows = [];
const raw = (base, path, head, parts, wait = 4000) => new Promise((done) => { const u = new URL(base), s = net.connect(Number(u.port), "127.0.0.1"); let got = ""; s.on("data", (d) => (got += d)); s.on("error", () => done("reset " + got.split("\r\n")[0])); s.on("close", () => done(got.split("\r\n")[0] + " " + (got.split("\r\n\r\n")[1] ?? ""))); s.write(`POST ${path} HTTP/1.1\r\nHost: ${u.host}\r\n${head.map((h) => h + "\r\n").join("")}\r\n`); (async () => { for (const p of parts) { await new Promise((r) => setTimeout(r, 30)); s.write(p); } })(); setTimeout(() => s.destroy(), wait); });
for (const w of ["orig", "blood"]) {
  const s = await connect(lab, w), row = {}; rows.push([w, row]);
  const link = async (sizeBytes, o = {}) => { const x = await s.call("attachments.createUploadUrl", { type: "file", name: "a b.bin", mimeType: "application/octet-stream", sizeBytes, ...o }); if (x._tag !== "Success") return x; return x.value; };
  const put = async (l, body, headers = {}) => { const r = await fetch(s.base + l.relativeUrl, { method: "POST", body, headers, duplex: "half" }); return r.status + " " + (await r.text()) + " " + (r.headers.get("content-type") ?? "-"); };
  let l = await link(5);
  row["ok"] = await put(l, "hello"); row["same again"] = await put(l, "hello"); row["other again"] = await put(l, "jello");
  l = await link(5); row["short, length"] = await put(l, "hell"); row["long, length"] = await put(l, "hello!");
  row["short, chunked"] = await put(l, new ReadableStream({ start(c) { c.enqueue(Buffer.from("he")); c.enqueue(Buffer.from("l")); c.close(); } }));
  row["long, chunked"] = await put(l, new ReadableStream({ start(c) { c.enqueue(Buffer.from("he")); c.enqueue(Buffer.from("llllllo")); c.close(); } }));
  row["chunked"] = await put(l, new ReadableStream({ start(c) { c.enqueue(Buffer.from("he")); c.enqueue(Buffer.from("llo")); c.close(); } }));
  row["bad token"] = await put({ relativeUrl: l.relativeUrl.slice(0, -3) + "aaa" }, "hello"); row["no token"] = await put({ relativeUrl: "/api/attachments/upload/" }, "hello"); row["get"] = (await fetch(s.base + l.relativeUrl)).status;
  row["options"] = (await fetch(s.base + l.relativeUrl, { method: "OPTIONS" })).status; row["put"] = (await fetch(s.base + l.relativeUrl, { method: "PUT", body: "hello" })).status;
  l = await link(5); row["slow parts"] = await raw(s.base, l.relativeUrl, ["Content-Length: 5"], ["he", "l", "lo"]);
  l = await link(5); row["expect 100"] = await raw(s.base, l.relativeUrl, ["Content-Length: 5", "Expect: 100-continue"], ["hello"], 1500);
  l = await link(5); row["cut off"] = await raw(s.base, l.relativeUrl, ["Content-Length: 5"], ["he"], 500);
  const big = 60 * 1024 * 1024, body = randomBytes(big); l = await link(big); row["60 MB"] = await put(l, body); row["60 MB, relayed"] = await put(await link(big), body, { "cf-ray": "1" }).catch((e) => String(e.cause ?? e)); row["other 60 MB"] = await put(l, randomBytes(big));
  row["too large to ask"] = JSON.stringify(await link(2147483649)); row["image"] = await put(await link(5, { type: "image", name: "x.png", mimeType: "image/png" }), "hello"); row["huge, no body"] = JSON.stringify(Object.keys(await link(2147483648)));
  if (process.argv[3] === "big") {
    const pid = readFileSync(`${labs}/${lab}/${w}.pid`, "utf8").trim(), rss = () => Math.round(Number(execFileSync("ps", ["-o", "rss=", "-p", pid], { encoding: "utf8" })) / 1024), size = 1.5 * 1024 ** 3, piece = randomBytes(1 << 20); let left = size / piece.length, peak = 0; const timer = setInterval(() => (peak = Math.max(peak, rss())), 100);
    l = await link(size); let t = performance.now(); const from = rss(); row["1.5 GB"] = await put(l, new ReadableStream({ pull(c) { if (left-- > 0) c.enqueue(piece); else c.close(); } }), { "content-length": String(size) }); row["1.5 GB ms"] = Math.round(performance.now() - t); clearInterval(timer); row["1.5 GB rss"] = `${from} -> ${peak} MB`;
    console.log(w, row["1.5 GB"], row["1.5 GB ms"], row["1.5 GB rss"]);
    const out = await s.call("assets.createUrl", { resource: { _tag: "attachment", attachmentId: l.attachmentId } }); if (out._tag === "Success") { t = performance.now(); let n = 0; peak = 0; const again = setInterval(() => (peak = Math.max(peak, rss())), 100); for await (const c of (await fetch(s.base + out.value.relativeUrl)).body) n += c.length; clearInterval(again); console.log(w, "download", n === size, Math.round(performance.now() - t), "ms", peak, "MB"); } else console.log(JSON.stringify(out).slice(0, 300));
    await s.call("attachments.delete", { attachmentId: l.attachmentId });
  }
  const dir = `${labs}/${lab}/${w}/userdata/attachments`; row["left over"] = readdirSync(dir).filter((f) => f.endsWith(".part")).length;
  s.close();
}
let bad = 0; for (const k of Object.keys(rows[0][1])) { const [a, b] = rows.map((r) => String(r[1][k])); if (a === b) console.log("same", k, a.slice(0, 100)); else { bad++; console.log("DIFF", k, "\n  orig  ", a.slice(0, 300), "\n  blood ", b.slice(0, 300)); } }
process.exit(0);
