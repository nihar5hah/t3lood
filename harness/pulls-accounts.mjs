// Whose token each request carries for every way to sign in: node harness/pulls-accounts.mjs LAB orig|blood|diff [WORD]
import { connect, labs } from "./t3.mjs"; import { randomUUID as id } from "node:crypto"; import { readFileSync, existsSync } from "node:fs";
const [lab, mode = "diff", word = ""] = process.argv.slice(2), L = `${labs}/${lab}`, P = "00000000-0000-4000-8000-0000000000a1", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), r = (number, o = {}) => ({ projectId: P, repository: "acme/widgets", number, ...o });
const gh = (o) => ({ sourceControlHosts: { github: { hosts: {}, tokens: {}, signIns: {}, ...o } } }), rows = (f) => existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)) : [];
const app = (o) => JSON.stringify({ accessToken: "gho_app", accessTokenExpiresAt: null, refreshToken: "again", refreshTokenExpiresAt: null, ...o });
const cases = [
  ["nothing", {}], ["account robin", { hosts: { "github.com": { account: "robin" } } }], ["account nobody", { hosts: { "github.com": { account: "nobody" } } }],
  ["owner", { hosts: { "github.com": { account: "labby", owners: { acme: "robin" } } } }], ["repository", { hosts: { "github.com": { owners: { acme: "nobody" }, repositories: { "acme/widgets": "robin" } } } }], ["other owner", { hosts: { "github.com": { owners: { other: "robin" } } } }],
  ["token", { tokens: { "github.com": "gho_saved" } }], ["token and account", { tokens: { "github.com": " gho_saved " }, hosts: { "github.com": { account: "robin" } } }], ["refused token", { tokens: { "github.com": "nope" } }], ["unresolved secret", { tokens: { "github.com": { provider: "gone", reference: "op://x/y" } } }],
  ["app", { signIns: { "github.com": app({}) } }], ["app and account", { signIns: { "github.com": app({}) }, hosts: { "github.com": { account: "robin" } } }], ["app and rule", { signIns: { "github.com": app({}) }, hosts: { "github.com": { owners: { acme: "robin" } } } }], ["app and token", { signIns: { "github.com": app({}) }, tokens: { "github.com": "gho_saved" } }],
  ["app to renew", { signIns: { "github.com": app({ accessTokenExpiresAt: Date.now() + 60000 }) } }], ["app over", { signIns: { "github.com": app({ accessTokenExpiresAt: 1000, refreshToken: "over" }) } }], ["app unrenewable", { signIns: { "github.com": app({ accessTokenExpiresAt: 1000, refreshToken: "down" }) } }], ["app refused", { signIns: { "github.com": app({ accessToken: "nope" }) } }],
  ["off", { hosts: { "github.com": { enabled: false } } }], ["back", {}],
];
const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, k === "observedAt" ? 0 : sorted(x[k])])) : x;
async function run(which) {
  const s = await connect(lab, which), out = {}, events = [], net = `${L}/net.${which}.jsonl`, log = `${L}/gh.log`;
  await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Widgets", workspaceRoot: `${L}/proj` });
  s.stream("pullRequests.subscribeRefreshes", { scoped: true }, (v) => events.push([v.reason, v.scope])); await sleep(200);
  for (const [name, github] of cases) {
    if (!name.includes(word)) continue;
    events.length = 0; const u = await s.call("server.updateSettings", { patch: gh(github) }); await sleep(1600); out[`${name}: change`] = { tag: u._tag, ...(u._tag === "Success" ? {} : { u }), events: [...events] };
    for (const [what, tag, input] of [["routing", "routing", r(4)], ["identity", "routingIdentity", { host: "github.com", repository: "acme/widgets" }], ["summary", "summary", r(4)], ["list", "list", { state: "open" }], ["labels", "labelCandidates", r(4)], ["missing", "summary", r(99)], ["preview", "preview", r(4)]]) {
      const a = rows(net).length, b = rows(log).length, exit = await Promise.race([s.call(`pullRequests.${tag}`, input), sleep(15000).then(() => "TIMEOUT")]); await sleep(60);
      out[`${name}: ${what}`] = sorted({ exit, net: rows(net).slice(a).filter((x) => /github/.test(x.host)).map((x) => `${x.headers.authorization} ${x.status} ${(x.body.match(/(?:query|mutation) (\w+)/) ?? [, x.path])[1]}`).sort(), gh: rows(log).slice(b).map((x) => x.join(" ")) });
    }
  }
  await s.call("server.updateSettings", { patch: gh({}) }); s.close(); return out;
}
const lines = (x) => JSON.stringify(x, null, 1).split("\n");
if (mode !== "diff") for (const [k, v] of Object.entries(await run(mode))) console.log(`## ${k}\n${JSON.stringify(v).slice(0, 1500)}`);
else { const a = await run("orig"), b = await run("blood"); let bad = 0; for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { bad++; const p = lines(a[k]), q = lines(b[k]); let i = p.findIndex((l, n) => l !== q[n]); if (i < 0) i = p.length; console.log(`## ${k}\n  orig:  ${p.slice(Math.max(0, i - 2), i + 5).join(" ")}\n  blood: ${q.slice(Math.max(0, i - 2), i + 5).join(" ")}`); } console.log(`${Object.keys(a).length - bad} of ${Object.keys(a).length} the same`); }
process.exit(0);
