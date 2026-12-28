// Guest links on both lab servers: node harness/guest.mjs diff|orig|blood
// Needs `node harness/fake-cloudflared.mjs install LAB` while both servers are stopped.
import { both, sleep, until } from "./flows.mjs"; import { mkdirSync, readdirSync, writeFileSync } from "node:fs"; import { randomUUID } from "node:crypto";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
await both(process.env.LAB ?? "flows", async (w, say) => {
  const flag = (on) => w.call("server.updateSettings", { patch: { guestSharingEnabled: on } });
  const headers = (r) => Object.fromEntries(["cache-control", "content-type", "content-disposition", "content-security-policy", "x-content-type-options", "x-accel-buffering", "accept-ranges", "content-length", "etag", "last-modified", "transfer-encoding"].map((k) => [k, r.headers.get(k)]).map(([k, v]) => [k, k === "content-length" && v > 300 ? "n" : v]).filter(([, v]) => v).map(([k, v]) => [k, k === "etag" || k === "last-modified" ? v.replace(/[0-9a-f]{6,}/g, "<h>").replace(/\w{3}, .*GMT/, "<date>") : v]));
  let share = "", cookie = "";
  const get = async (path, more = {}) => { const r = await fetch(`${w.base}/api/guest/${path}${path.includes("?") ? "&" : "?"}share=${more.share ?? share}`, { redirect: "manual", ...more, headers: { cookie: more.cookie ?? cookie, ...more.headers } }); const b = Buffer.from(await r.arrayBuffer()).toString().replace(/x{100,}/g, "<x>"); return [r.status, headers(r), b.length > 200000 ? `${b.length} characters` : b.startsWith("{\"item") || b.startsWith("{\"snap") ? JSON.parse(b) : b]; };
  const json = (path, body, more = {}) => get(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), ...more, headers: { "content-type": "application/json", ...more.headers } });
  const form = (parts, more = {}) => { const f = new FormData(); for (const [k, v, n] of parts) n === undefined ? f.append(k, v) : f.append(k, v, n); return get("messages", { method: "POST", body: f, ...more }); };
  // A live stream: `next(f)` waits for the event `f` picks and gives every event up to it.
  const live = async (path) => {
    const stop = new AbortController(), r = await fetch(`${w.base}/api/guest/${path}${path.includes("?") ? "&" : "?"}share=${share}`, { headers: { cookie }, signal: stop.signal }), events = [], s = { r, events, pings: 0, done: false, close: () => stop.abort() };
    (async () => { let t = ""; try { for await (const c of r.body) { t += Buffer.from(c).toString(); let i; while ((i = t.indexOf("\n\n")) >= 0) { const l = t.slice(0, i); t = t.slice(i + 2); if (l.startsWith("data: ")) events.push(JSON.parse(l.slice(6))); else if (l === ": ping") s.pings++; else events.push({ odd: l }); } } } catch {} s.done = true; })();
    let at = 0; s.next = async (what, f, ms) => { const i = await until(what, () => { const k = events.findIndex((e, j) => j >= at && f(e)); return k < 0 ? 0 : k + 1; }, ms); const got = events.slice(at, i || events.length); at = i || events.length; return got; };
    return s;
  };
  await flag(false);
  const t = await w.launch("bash"); await w.idle(t, 1); await sleep(1500);
  const create = async (threadId = t) => { const r = await w.call("guestShare.create", { threadId }); if (r.value) { const c = r.value.url.split("#")[1]; share = c.split(".")[0]; return [c, { ...r.value, url: r.value.url.replace(c, "<c>"), share: { ...r.value.share, id: "<share>" } }]; } return [null, r]; };
  say("off", (await create())[1]); say("off session", await get("session"));
  await flag(true);
  say("no thread", (await create("nope"))[1]); say("no input", await w.call("guestShare.create", {}, 1500));
  let [credential, made] = await create(); const first = share; say("created", made); say("link", [credential.length, share.length, credential.split(".").length]);
  // Joining
  say("session before", await get("session")); say("bad cookie", await get("session", { cookie: `t3_guest_${share}=a.b` }));
  for (const [k, b] of Object.entries({ empty: {}, text: "{", blank: { credential, name: "  " }, long: { credential, name: "x".repeat(41) }, control: { credential, name: "a\u202eb" }, line: { credential, name: "a\u2028b" }, wrong: { credential: credential + "x", name: "G" }, half: { credential: "abc", name: "G" }, three: { credential: credential + ".x", name: "G" }, big: { credential, name: "x".repeat(70000) }, type: { credential, name: 3 } })) say(`redeem ${k}`, await json("redeem", b));
  const join = async (name) => { const r = await fetch(`${w.base}/api/guest/redeem`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential, name }) }); const c = r.headers.get("set-cookie") ?? ""; if (c) cookie = c.split(";")[0]; return [r.status, headers(r), c.replaceAll(share, "<share>").replace(/=[\w.-]+;/, "=<token>;"), JSON.parse(Buffer.from(c.split("=")[1]?.split(".")[0] ?? "", "base64url").toString().replaceAll(share, "<share>") || "null"), await r.text()]; };
  say("joined", await join("  Guest One ")); say("again", (await join("Two"))); say("session", await get("session")); say("post session", (await get("session", { method: "POST" })).slice(0, 1)); say("get redeem", (await get("redeem")).slice(0, 1)); say("head", (await get("session", { method: "HEAD" })));
  say("other share", await get("session", { share: "x" })); say("unknown path", (await get("nothing")).slice(0, 1));
  // The stream
  const names = (e) => JSON.parse(JSON.stringify(e).replaceAll(share, "<share>").replaceAll(first, "<first>"));
  const s = await live("stream?compactTurnItems=1&dedupeBodies=1&compactIds=1&textDeltas=1&compactItemBodies=1&pruneOffWindowMessages=1");
  say("stream", [s.r.status, headers(s.r)]); say("opening", names(await s.next("the snapshot", (e) => e.item?.kind === "snapshot"))); await sleep(200); say("pings", s.pings);
  const plain = await live("stream"); say("plain opening", names(await plain.next("the snapshot", (e) => e.item?.kind === "snapshot")));
  // Messages
  for (const [k, b] of Object.entries({ none: {}, blank: { shareId: share, text: "  " }, long: { shareId: share, text: "x".repeat(4001) }, other: { shareId: "x", text: "hi" }, type: { shareId: share, text: 1 }, broken: "{", big: { shareId: share, text: "x".repeat(66000) } })) say(`send ${k}`, await json("messages", b));
  say("send without cookie", await json("messages", { shareId: share, text: "x" }, { cookie: "" }));
  say("sent", await json("messages", { shareId: share, text: " Hello\nthere " })); say("view", names(await s.next("the message", (e) => e.type === "view" && e.view.messages.length === 1))); say("plain view", names(await plain.next("the message", (e) => e.type === "view" && e.view.messages.length === 1)));
  const file = (text, type) => new Blob([text], { type });
  say("files 5", await form([["shareId", share], ["text", ""], ...[1, 2, 3, 4, 5].map((i) => ["file", file("a", "text/plain"), `${i}.txt`])]));
  say("parts 9", await form([["shareId", share], ["text", ""], ...[1, 2, 3, 4, 5, 6, 7].map((i) => ["file", file("a", "text/plain"), `${i}.txt`])]));
  say("empty file", await form([["shareId", share], ["text", "x"], ["file", file("", "text/plain"), "a.txt"]]));
  say("fake png", await form([["shareId", share], ["text", "x"], ["file", file("<html>", "image/png"), "a.png"]])); say("svg", await form([["shareId", share], ["text", "x"], ["file", file("<svg/>", "image/svg+xml"), "a.svg"]]));
  say("big file", await form([["shareId", share], ["text", "x"], ["file", file("x".repeat(10485761), "text/plain"), "a.txt"]])); say("big files", await form([["shareId", share], ["text", "x"], ...[1, 2].map((i) => ["file", file("x".repeat(5242880 + i), "text/plain"), "a.txt"])]));
  say("twice", await form([["shareId", share], ["text", "x"], ["text", "y"]])); say("no share", await form([["text", "x"]])); say("no text", await form([["shareId", share]])); say("text as file", await form([["shareId", share], ["text", file("a", "text/plain"), "a.txt"]]));
  say("bad form", await get("messages", { method: "POST", body: "hello", headers: { "content-type": "multipart/form-data; boundary=x" } })); say("no boundary", await get("messages", { method: "POST", body: "hello", headers: { "content-type": "multipart/form-data" } }));
  const stored = () => { try { return readdirSync(`${w.dir}/userdata/attachments`).filter((n) => n.startsWith(t)).length; } catch { return 0; } };
  say("stored before", stored());
  say("with files", await form([["shareId", share], ["text", "two\r\nlines"], ["file", file(png, "image/png"), "p\u202e/ic.png"], ["file", file("<b>hi</b>", "text/html"), "pa\"ge.html"]]));
  const view = await s.next("the files", (e) => e.type === "view" && e.view.messages.length === 2); say("view with files", names(view)); say("stored", stored());
  const files = view.at(-1).view.messages[1].attachments;
  for (const f of files) say(`attachment ${f.type}`, await get(`attachment?id=${f.id}`));
  say("attachment unknown", await get("attachment?id=nope")); say("attachment none", await get("attachment")); say("attachment without cookie", await get(`attachment?id=${files[0].id}`, { cookie: "" })); say("attachment again", (await get(`attachment?id=${files[0].id}`, { headers: { "if-none-match": "*", range: "bytes=0-3" } })).slice(0, 2));
  say("third", await json("messages", { shareId: share, text: "third" })); say("fourth", await json("messages", { shareId: share, text: "fourth" })); say("replace while waiting", (await create())[1]); share = first;
  const waiting = w.threadRow(t).guestShare.messages;
  await s.next("the third", (e) => e.type === "view" && e.view.messages.length === 3);
  say("dismiss", await w.cmd("thread.guest-message.dismiss", { threadId: t, guestMessageId: waiting[1].id })); say("dismissed", names(await s.next("dismissed", (e) => e.type === "view"))); await until("files gone", () => stored() === 0, 5000); say("files gone", [stored(), await get(`attachment?id=${files[0].id}`)]);
  // Sent on by the owner: the guest follows the turn, streamed text and changes without their text.
  const until2 = (n) => (e) => e.item?.event?.type === "run.updated" && e.item.event.payload.ordinal === n && e.item.event.payload.status === "completed";
  const turn = async (n, text, more = {}) => { await w.cmd("message.dispatch", { threadId: t, messageId: randomUUID(), text, attachments: [], dispatchMode: { type: "start_immediately" }, createdBy: "user", creationSource: "web", ...more }); await w.idle(t, n); await s.next("the turn", until2(n)); return plain.next("the turn", until2(n)); };
  const kinds = (es) => es.map((e) => (e.type === "thread" ? `${e.item.kind}:${e.item.event?.type ?? ""}` : e.type)).filter((k, i, a) => k !== a[i - 1]);
  await turn(2, "hello", { guestMessageId: waiting[0].id }); const own = await turn(3, "edit"); say("turn", kinds(own).filter((k) => !/provider|node|checkpoint|attempt|text-delta|run\./.test(k)));
  const edit = w.items(t, "file_change")[0]; say("change in the stream", own.filter((e) => e.item?.event?.payload?.id === edit.id).map((e) => Object.keys(e.item.event.payload).sort()).at(-1)); say("change", await get(`item?item=${encodeURIComponent(edit.id)}`));
  const sh = w.items(t, "command_execution")[0]; say("command", await get(`item?item=${encodeURIComponent(sh.id)}`)); say("no item", await get("item?item=nope")); say("item none", await get("item"));
  const cmd = await live(`command-output?item=${encodeURIComponent(sh.id)}`); say("output", [cmd.r.status, headers(cmd.r)]); await until("the end", () => cmd.done, 5000); say("output frames", [cmd.done, cmd.events]); say("output of a change", await get(`command-output?item=${encodeURIComponent(edit.id)}`)); say("output none", await get("command-output"));
  // Pages and pictures
  const dir = `${w.dir}/pics`; mkdirSync(dir, { recursive: true }); for (const n of ["a b.png", "c.png", "hidden.png", "fake.png"]) writeFileSync(`${dir}/${n}`, n === "fake.png" ? "<html>" : png);
  await turn(4, `say Look ![x](${dir}/a%20b.png) and <img src="file://${dir}/c.png"> but \`![x](${dir}/hidden.png)\` ![f](${dir}/fake.png)`);
  for (const p of ["a b.png", "c.png", "hidden.png", "fake.png", "gone.png", "../orig.log"]) say(`media ${p}`, (await get(`media?path=${encodeURIComponent(`${dir}/${p}`)}`)).slice(0, p.endsWith("b.png") ? 2 : 3)); say("media relative", await get("media?path=a.png")); say("media none", await get("media"));
  const page = `${t}-${randomUUID()}-html`; writeFileSync(`${w.dir}/userdata/attachments/${page}.html`, "<h1>Hi</h1>"); const ref = { attachmentId: page, title: "A page", height: 200 };
  await turn(5, `call ${JSON.stringify({ name: "mcp__t3-code__html_render", input: { title: "A page" }, content: [{ type: "text", text: JSON.stringify({ htmlRender: ref }) }] })}`);
  const html = w.items(t, "dynamic_tool").at(-1); say("render", await get(`render?item=${encodeURIComponent(html?.id)}`)); say("render of a command", await get(`render?item=${encodeURIComponent(sh.id)}`)); say("render none", await get("render"));
  const strange = { ...ref, attachmentId: `other-${randomUUID()}-html` }; await turn(6, `call ${JSON.stringify({ name: "mcp__t3-code__html_render", input: {}, content: [{ type: "text", text: JSON.stringify({ htmlRender: strange }) }] })}`); say("render of another thread's", await get(`render?item=${encodeURIComponent(w.items(t, "dynamic_tool").at(-1)?.id)}`));
  say("history bad", await get("history?cursor=x")); say("history none", await get("history"));
  // Owner's changes, then the end
  await w.cmd("thread.metadata.update", { threadId: t, title: "Renamed" }); say("renamed", names((await s.next("the title", (e) => e.type === "view" && e.view.title === "Renamed")).at(-1)));
  await flag(false); say("turned off", [await get("session"), await json("messages", { shareId: share, text: "x" })]); await flag(true); say("back on", (await get("session"))[0]);
  const old = cookie; await json("messages", { shareId: share, text: "x" }).catch(() => 0); for (const m of w.threadRow(t).guestShare.messages.filter((m) => m.status === "pending")) await w.cmd("thread.guest-message.dismiss", { threadId: t, guestMessageId: m.id });
  const [c2] = await create(); credential = c2; say("ended", (await s.next("the end", (e) => e.type === "ended")).at(-1)); await sleep(300); say("closed", [s.done, plain.done]); say("old session", await get("session", { share: first, cookie: old })); say("old name with new share", await get("session", { cookie: old }));
  await join("Second"); const s2 = await live("stream"); await s2.next("the snapshot", (e) => e.item?.kind === "snapshot"); say("closed by the owner", await w.cmd("thread.guest-share.close", { threadId: t })); say("ended too", (await s2.next("the end", (e) => e.type === "ended")).at(-1)); say("after", await get("session"));
  [credential] = await create(); await join("Third"); const s3 = await live("stream"); await s3.next("the snapshot", (e) => e.item?.kind === "snapshot"); await w.cmd("thread.archive", { threadId: t }); say("archived", (await s3.next("the end", (e) => e.type === "ended")).at(-1)); say("archived session", await get("session")); say("share an archived one", (await create())[1]);
  // A fork shows its source's items; a long thread pages back through what the stream left out.
  const src = await w.launch("bash"); await w.idle(src, 1); await w.send(src, "edit"); await w.idle(src, 2); await w.send(src, `say ![x](${dir}/a%20b.png)`); await w.idle(src, 3);
  const f = randomUUID(); await w.cmd("thread.fork", { createdBy: "user", creationSource: "web", sourceThreadId: src, targetThreadId: f, sourcePoint: { type: "latest_stable" } }); await w.send(f, "hello"); await w.idle(f, 1); await sleep(1500);
  [credential] = await create(f); await join("Fork"); const s4 = await live("stream"); say("fork", names(await s4.next("the snapshot", (e) => e.item?.kind === "snapshot"))); s4.close();
  const fe = w.items(src, "file_change")[0], fs = w.items(src, "command_execution").at(-1); say("fork change", await get(`item?item=${encodeURIComponent(fe.id)}`)); say("fork output", (await get(`command-output?item=${encodeURIComponent(fs.id)}`)).slice(0, 1).concat("ok")); say("fork picture", (await get(`media?path=${encodeURIComponent(`${dir}/a b.png`)}`))[0]);
  const big = `say ${"x".repeat(60000)}`, long = await w.launch("edit"); for (let i = 2; i <= 12; i++) { await w.idle(long, i - 1); await w.send(long, i % 4 ? big : "edit"); } await w.idle(long, 12);
  [credential] = await create(long); await join("Long"); const s5 = await live("stream"); const [snap] = (await s5.next("the snapshot", (e) => e.item?.kind === "snapshot")).slice(-1); const cursor = snap.item.historyCursor; say("cursor", Boolean(cursor));
  say("history", await get(`history?cursor=${encodeURIComponent(cursor)}`)); say("history compact", await get(`history?cursor=${encodeURIComponent(cursor)}&compactIds=1&compactItemBodies=1`)); s5.close();
  // A command that runs while the guest watches it
  const slow = await w.launch("slowtool"); await until("the command", () => w.items(slow, "command_execution").some((i) => i.input === "sleep 60")); [credential] = await create(slow); await join("Slow");
  const sc = w.items(slow, "command_execution").find((i) => i.input === "sleep 60"), o = await live(`command-output?item=${encodeURIComponent(sc.id)}`); await sleep(500); say("running output", o.events); await w.cmd("thread.guest-share.close", { threadId: slow }); await until("the output's end", () => o.done, 5000); say("output ends with the share", o.done);
  await w.cmd("run.interrupt", { threadId: slow, runId: w.runs(slow).at(-1).id });
});
