// Compares which scope a request is refused for, when it depends on what is asked: node harness/scopes.mjs LAB
import { session } from "./t3.mjs";
const lab = process.argv[2], ref = { provider: "p", reference: "op://a/b/c" };
const asks = [
  ["server.retryResourceTelemetry", {}], ["server.checkSecretSource", { source: ref }], ["guestShare.create", { threadId: "t" }],
  ["assets.createUrl", { resource: { _tag: "workspace-file", threadId: "t", path: "a" } }], ["assets.createUrl", { resource: { _tag: "attachment", attachmentId: "a" } }],
  ["server.listTextGeneratorModels", { id: "g", config: { kind: "anthropic", baseUrl: "https://a.invalid", apiKey: ref } }], ["server.listTextGeneratorModels", { id: "g" }],
  ["secrets.answerRequest", { threadId: "t", turnItemId: "r", answer: { type: "reference", reference: ref } }], ["secrets.answerRequest", { threadId: "t", turnItemId: "r", answer: { type: "decline" } }],
  ["projects.mutate", { type: "project.delete", commandId: "c", projectId: "p" }], ["projects.mutate", { type: "project.update", commandId: "c", projectId: "p", scripts: [] }],
  ["git.preparePullRequestThread", { cwd: "/x", reference: "1", mode: "worktree", threadId: "t" }], ["git.preparePullRequestThread", { cwd: "/x", reference: "1", mode: "local" }],
  ["git.runStackedAction", { actionId: "a", cwd: "/x", action: "create_pr", threadId: "t" }], ["git.runStackedAction", { actionId: "a", cwd: "/x", action: "push" }],
  ["peerLinks.pairLink", { access: "read-only", environmentId: "e" }], ["peerLinks.pairLink", { access: "full-access", environmentId: "e" }], ["peerLinks.pairLink", { access: "auto", environmentId: "e" }],
  ["orchestration.dispatchCommand", { type: "message.dispatch", commandId: "c", threadId: "t", messageId: "m", text: " /Logout ", attachments: [], dispatchMode: { type: "start_immediately" }, createdBy: "user", creationSource: "web" }],
  ["orchestration.dispatchCommand", { type: "thread.archive", commandId: "c", threadId: "t" }], ["orchestration.dispatchCommand", { type: "queued-run.edit", commandId: "c", threadId: "t", runId: "r", text: "/logout", attachments: [] }],
  ["device.easAccount", { accessToken: ref }], ["server.getSettings", {}],
];
const sets = [["orchestration:read"], ["access:write"], ["access:write", "orchestration:read"], ["orchestration:operate"], ["settings:write"], ["source-control:write"], ["diagnostics:read"], ["access:write", "orchestration:read", "orchestration:operate"]];
const all = {};
for (const who of ["orig", "blood"]) {
  const { base, cookie } = await session(lab, who); all[who] = [];
  for (const scopes of sets) {
    const post = (path, json, headers = {}) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(json) });
    const { credential } = await (await post("/api/auth/pairing-token", { scopes }, { cookie })).json();
    const mine = (await post("/api/auth/browser-session", { credential })).headers.get("set-cookie").split(";")[0];
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws?orchestrationProtocol=2`, { headers: { cookie: mine } }); await new Promise((r) => (ws.onopen = r));
    let n = 0; const wait = new Map(); ws.onmessage = (e) => { for (const m of [JSON.parse(e.data)].flat()) if (m._tag === "Exit") wait.get(m.requestId)?.(m.exit); else if (m._tag === "Chunk") wait.get(m.requestId)?.({ _tag: "Chunk" }); };
    for (const [tag, payload] of asks) {
      const id = n++; const exit = await new Promise((done) => { wait.set(id, done); ws.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] })); setTimeout(() => done({ _tag: "slow" }), 4000); });
      const c = exit.cause?.[0], e = c?.error; all[who].push([`${scopes} ${tag} ${JSON.stringify(payload).slice(0, 70)}`, e?._tag === "EnvironmentAuthorizationError" ? e.requiredScope ?? e.message : c?._tag === "Die" ? "die " + String(c.defect?.message ?? c.defect).slice(0, 80) : "let in"]);
    }
    ws.close();
  }
}
for (const [w, a] of all.orig.slice(0, asks.length)) if (a.startsWith("die")) console.log("invalid", w, a);
let same = 0; all.orig.forEach(([what, a], i) => { const b = all.blood[i][1]; if (a === b) same++; else console.log(`DIFFERS ${what}\n  orig  ${a}\n  blood ${b}`); });
console.log(`${same} of ${all.orig.length} same; refused ${all.orig.filter((x) => x[1].includes(":")).length}, invalid ${all.orig.filter((x) => x[1].startsWith("die")).length}`);
