// Compares sending uploaded files on both servers: node harness/uploads.mjs LAB
import { connect } from "./t3.mjs"; import { randomUUID as u } from "node:crypto"; import { mkdirSync } from "node:fs";
const [lab] = process.argv.slice(2), root = `/private/tmp/t3b-${lab}/uploads-${Date.now()}`, png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
mkdirSync(root, { recursive: true });
const model = { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}, tag = u();
for (const which of ["orig", "blood"]) {
  const s = await connect(lab, which), log = [], project = u(), ids = [], seen = new Map();
  const brief = (r) => r._tag === 'Success' ? 'Success' : r;
  const plain = (v) => JSON.stringify(v ?? null).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (x) => { if (!seen.has(x)) seen.set(x, `#${seen.size}`); return seen.get(x); }).replace(/\/[^"\\]*userdata/g, "STATE").replace(/"\d{4}-\d\d-\d\dT[^"]*"/g, '"T"');
  const say = (n, v) => log.push(`${n}: ${plain(v)}`);
  const upload = async (type, name, mimeType, bytes, size = bytes.length) => {
    const r = await s.call("attachments.createUploadUrl", { type, name, mimeType, sizeBytes: bytes.length });
    const p = await fetch(s.base + r.exit?.value?.relativeUrl || s.base + r.value.relativeUrl, { method: "PUT", headers: { cookie: s.cookie, "content-type": mimeType }, body: bytes }).catch((e) => e);
    if (!p.ok) { const q = await fetch(s.base + (r.value ?? r.exit.value).relativeUrl, { method: "POST", headers: { cookie: s.cookie, "content-type": mimeType }, body: bytes }); if (!q.ok) log.push(`upload ${q.status} ${await q.text()}`); }
    return { type, id: (r.value ?? r.exit.value).attachmentId, name, mimeType, sizeBytes: size };
  };
  const made = await s.call("projects.mutate", { type: "project.create", commandId: u(), projectId: project, title: "Uploads", workspaceRoot: root, createdAt: new Date().toISOString() });
  plain(tag); if (made._tag !== "Success") console.log(which, JSON.stringify(made));
  const send = (threadId, attachments, more = {}) => s.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: u(), threadId, messageId: u(), createdBy: "user", creationSource: "web", text: "echo look", attachments, dispatchMode: { type: "queue_after_active" }, ...more });
  const thread = async (id) => (await new Promise((ok) => { const x = s.stream("orchestration.subscribeThread", { threadId: id }, (v) => { if (v.kind === "snapshot") { x.stop(); ok(v.snapshot ?? v); } }); setTimeout(() => ok(null), 4000); }));
  const users = async (n, id) => { const t = await thread(id), m = (t?.projection?.messages ?? t?.messages ?? []).filter((x) => x.role === "user"); say(n, m.map((x) => [x.text, x.attachments, x.context])); };
  const launch = (attachments, more = {}) => s.call("orchestration.launchThread", { commandId: u(), threadId: u(), projectId: project, title: "Look", modelSelection: model, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: u(), text: "hello", attachments, ...more } });
  const img = await upload("image", "a.PNG", "image/png", png), file = await upload("file", "notes.txt", "text/plain", Buffer.from("hi")), svg = await upload("file", "drawing", "image/svg+xml", Buffer.from("<svg/>"));
  const id = u(); ids.push(id);
  say("launch", brief(await s.call("orchestration.launchThread", { commandId: u(), threadId: id, projectId: project, title: "Look", modelSelection: model, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { messageId: u(), text: "hello", attachments: [img, file], context: { version: 1, records: [{ version: 1, contextId: "c1", label: "a", kind: "image", attachmentId: img.id, name: "a", mimeType: "image/png", sizeBytes: png.length }] } } })));
  await wait(2500); await users("launched", id);
  say("send", (await send(id, [img, svg]))._tag); await wait(2500); await users("sent", id);
  say("no thread id", await s.call("orchestration.launchThread", { commandId: tag, projectId: project, title: "Look", modelSelection: model, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "root" }, initialMessage: { text: "hello", attachments: [img] } }));
  say("gone", await send(id, [{ ...img, id: "pending-00000000-0000-4000-8000-000000000000" }], { commandId: tag, messageId: "m" }));
  say("size", await send(id, [{ ...img, sizeBytes: 3 }], { commandId: tag, messageId: "m" }));
  say("type", await send(id, [{ ...img, type: "file", name: "a.txt", mimeType: "text/plain" }], { commandId: tag, messageId: "m" }));
  say("twice", await send(id, [img, img], { commandId: tag, messageId: "m" }));
  say("many", await send(id, Array.from({ length: 101 }, (_, i) => ({ ...img, id: `x-${i}` })), { commandId: tag, messageId: "m" }));
  const again = { commandId: u(), messageId: u() }; await send(id, [file], again); await s.call("attachments.delete", { attachmentId: file.id }); say("repeat", (await send(id, [file], again))._tag);
  await wait(2500); await users("after", id);
  await s.call("orchestration.dispatchCommand", { type: "thread.delete", commandId: u(), threadId: id }); const gone = await s.call("projects.mutate", { type: "project.delete", commandId: u(), projectId: project, force: true }); if (gone._tag !== "Success") console.log(which, JSON.stringify(gone));
  out[which] = log; s.close();
}
for (let i = 0; i < Math.max(out.orig.length, out.blood.length); i++) console.log(out.orig[i] === out.blood[i] ? `SAME ${out.orig[i]?.slice(0, 200)}` : `DIFF\n  orig  ${out.orig[i]}\n  blood ${out.blood[i]}`);
process.exit(0);
