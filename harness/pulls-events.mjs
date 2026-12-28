// GitHub's event streams for watched pull requests, which only the app's sign-in uses: what is asked at each step.
//   LAB_ENV="T3CODE_FEATURE_FLAGS=github_app_client_id=lab" for both freshly started servers, then (4 minutes): node harness/pulls-events.mjs LAB orig|blood|diff
import { connect, labs } from "./t3.mjs"; import { randomUUID as id } from "node:crypto"; import { readFileSync } from "node:fs"; import http from "node:http";
const [lab, mode = "diff"] = process.argv.slice(2), L = `${labs}/${lab}`, P = "00000000-0000-4000-8000-0000000000a1", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const seen = (which) => readFileSync(`${L}/net.${which}.jsonl`, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.path.startsWith("/event-subscriptions")).map((x) => `${x.method} ${x.path} ${x.headers.authorization} ${x.headers.accept} ${x.status} ${x.body}`);
const poke = (which, body) => new Promise((ok, no) => { const q = http.request({ host: "127.0.0.1", port: readFileSync(`${L}/net.${which}.port`, "utf8"), path: "/lab/event", method: "POST", headers: { "x-lab-host": "github.com" } }, (r) => { let t = ""; r.on("data", (d) => t += d); r.on("end", () => ok(JSON.parse(t).open)); }); q.on("error", no); q.end(JSON.stringify(body)); });
async function run(which) {
  const s = await connect(lab, which), out = {}; let mark = 0;
  const step = async (name, f, ms = 5000) => { await f(); await sleep(ms); const all = seen(which); out[name] = { asked: all.slice(mark), open: await poke(which, {}) }; mark = all.length; };
  await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Widgets", workspaceRoot: `${L}/proj` });
  await s.call("server.updateSettings", { patch: { sourceControlHosts: { github: { hosts: {}, tokens: {}, signIns: { "github.com": JSON.stringify({ accessToken: "gho_app", accessTokenExpiresAt: null, refreshToken: "again", refreshTokenExpiresAt: null }) } } } } }); await sleep(1500);
  const T = id(), by = { createdBy: "user", creationSource: "web" }, pr = { host: "github.com", repository: "acme/widgets", number: 4 }, does = async (type, o) => { const r = await s.call("orchestration.dispatchCommand", { type, commandId: id(), threadId: T, ...o }); if (r._tag !== "Success") throw new Error(JSON.stringify(r).slice(0, 500)); };
  mark = seen(which).length;
  await does("thread.create", { ...by, projectId: P, title: "Watch", modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-4-6" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null }); await does("thread.pull-request.link", { ...pr, url: "https://github.com/acme/widgets/pull/4", source: "manual" });
  const watch = (on) => does("thread.pull-request.watch", { ...pr, watching: on });
  await step("watch", () => watch(true), 8000);
  await step("an event", () => poke(which, { event: "com.github.pull_request.state.changed.v1", data: { x: 1 } }));
  await step("the stream drops", () => poke(which, { event: "close" }));
  await step("GitHub ends the stream", () => poke(which, { event: "github.stream.end", data: { outcome: "time_limit" } }));
  await step("the subscription is over", () => poke(which, { event: "github.stream.end", data: { outcome: "subscription_ended" } }));
  await step("the app is refused", async () => { await poke(which, { deny: "gho_app" }); await poke(which, { event: "close" }); });
  await step("nobody watches", () => watch(false), 70000); // the original notices on its next sweep
  await step("refused altogether", async () => { await poke(which, { refuse: 403 }); await watch(true); }, 70000);
  await watch(false); await does("thread.delete", {}); await s.call("server.updateSettings", { patch: { sourceControlHosts: { github: { signIns: {} } } } }); s.close(); return out;
}
if (mode !== "diff") console.log(JSON.stringify(await run(mode), null, 1));
else { const [a, b] = await Promise.all([run("orig"), run("blood")]); let bad = 0; for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { bad++; console.log(`## ${k}\n orig:  ${JSON.stringify(a[k])}\n blood: ${JSON.stringify(b[k])}`); } console.log(`${Object.keys(a).length - bad} of ${Object.keys(a).length} the same`); if (process.env.SHOW) console.log(JSON.stringify(a, null, 1)); }
process.exit(0);
