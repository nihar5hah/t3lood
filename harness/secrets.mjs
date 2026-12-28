// Secret cards on both lab servers: node harness/secrets.mjs diff|orig|blood
import { both, sleep, until } from "./flows.mjs"; import { readFileSync, statSync, readdirSync } from "node:fs";
await both(process.env.LAB ?? "flows", async (w, said) => {
  // Each lab keeps its files in a folder of its own.
  const say = (label, x) => said(label, x === undefined ? x : JSON.parse(JSON.stringify(x).replaceAll(w.dir, "<lab>")));
  const a = await w.agent("long"), t = a.thread;
  const pending = () => until("a card", () => w.items(t, "secret_request").find((i) => i.secretStatus === "pending"));
  const answer = (id, answer) => w.call("secrets.answerRequest", { threadId: t, turnItemId: id, answer });
  const ask = async (args, answers) => { const r = a.tool("request_secret", args); const card = await pending(); say("card", card); for (const x of answers) say(`answer ${JSON.stringify(x)}`, await answer(card.id, x)); const res = await r; say(`result ${args.label}`, res); say("card after", w.item(card.id)); return res; };
  const show = (f) => { const s = statSync(f); return `${(s.mode & 0o777).toString(8)} ${readFileSync(f, "utf8")}`; };
  await ask({ label: "Token", reason: "For it", clientRequestId: "one" }, [{ type: "save", values: { a: "x" } }, { type: "save", secret: "  s3cret " }, { type: "save", secret: "again" }]);
  say("repeat", await a.tool("request_secret", { label: "Token", reason: "For it", clientRequestId: "one" }));
  await ask({ label: "Declined", reason: "r", url: "https://x.invalid/a", placeholder: "ph" }, [{ type: "decline" }]);
  const f = await ask({ label: "File", reason: "r", delivery: "file", clientRequestId: "f" }, [{ type: "save", secret: "filed" }]);
  say("file", show(f.file));
  const f2 = await a.tool("request_secret", { label: "File", reason: "r", delivery: "file", clientRequestId: "f" }); say("file again", [f2, f2.file === f.file]);
  const m = await ask({ label: "Many", reason: "r", fields: [{ name: "email", label: "Email", secret: false }, { name: "pass", label: "Password" }, { name: "otp", label: "Code", optional: true }] }, [{ type: "save", secret: "x" }, { type: "save", values: { email: "a@b" } }, { type: "save", values: { email: "a", pass: "b", nope: "c" } }, { type: "save", values: { email: "a@b.invalid", pass: "p w" } }]);
  for (const [k, v] of Object.entries(m.files ?? {})) say(k, show(v));
  const p = await a.tool("request_secret", { label: "L", reason: "R", value: " pasted ", clientRequestId: "k1" }); say("pasted", [p, show(p.file)]);
  const p2 = await a.tool("request_secret", { label: "L", reason: "R", value: "other", clientRequestId: "k1" }); say("pasted again", [p2.file === p.file, show(p2.file)]);
  say("both", await a.tool("request_secret", { label: "L", reason: "R", value: "x", delivery: "secretRef" }));
  say("fields and value", await a.tool("request_secret", { label: "L", reason: "R", value: "x", fields: [{ name: "a", label: "A" }] }));
  const late = a.tool("request_secret", { label: "Late", reason: "R", timeoutMs: 1000 }); const card = await pending(); say("timeout", await late); say("late answer", await answer(card.id, { type: "save", secret: "x" })); say("late card", w.item(card.id));
  say("reference", await (async () => { const r = a.tool("request_secret", { label: "Ref", reason: "R" }); const c = await pending(); const x = await answer(c.id, { type: "reference", reference: { provider: "vault", reference: "op://a/b/c" } }); await answer(c.id, { type: "decline" }); return [x, await r]; })());
  say("unknown item", await answer("nope", { type: "decline" }));
  say("unknown thread", await w.call("secrets.answerRequest", { threadId: "nope", turnItemId: "x", answer: { type: "decline" } }));
  const sp = await w.call("secrets.storePasted", { threadId: t, value: "  key  " }); say("storePasted", [sp._tag, show(sp.value.file)]);
  say("storePasted reference", await w.call("secrets.storePasted", { threadId: t, reference: { provider: "vault", reference: "op://a/b/c" } }));
  say("storePasted long", await w.call("secrets.storePasted", { threadId: t, value: "x".repeat(4097) }, 1500));
  say("storePasted blank", await w.call("secrets.storePasted", { threadId: t, value: "  " }, 1500));
  // A stop closes the card.
  const cut = a.tool("request_secret", { label: "Cut", reason: "R" }); const c = await pending();
  await w.cmd("run.interrupt", { threadId: t, runId: w.runs(t).at(-1).id }); say("interrupted", await cut); say("cut answer", await answer(c.id, { type: "save", secret: "x" })); say("cut card", w.item(c.id)?.secretStatus);
  say("no run", await a.tool("request_secret", { label: "Idle", reason: "R" }));
  await sleep(200); say("store", readdirSync(`${w.dir}/userdata/secrets`).filter((n) => n.startsWith("secret-request-")).length);
  say("events hold no values", ["s3cret", "filed", "p w", "pasted"].map((v) => w.rows("select count(*) n from orchestration_events where payload_json like ?", `%${v}%`)[0].n));
});
