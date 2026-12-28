// Both servers against real code hosts, only reading, on public projects:
//   node harness/real-hosts.mjs gitlab|bitbucket LAB PORT [WORD]      PORT for the original, PORT+1 for ours; WORD picks steps by name. Answers stay in LAB/answers-*.json
// gitlab: with this Mac's own glab sign-in behind real-guard.mjs. Run `glab auth status` first, so that no sign-in is renewed in between.
// bitbucket: signed in nowhere, which Bitbucket allows 60 requests an hour, both servers together; hence so few steps.
//   AGAIN=1 asks ours only and compares with what the original answered last time.
import { execFileSync, spawnSync } from "node:child_process"; import { randomUUID as id } from "node:crypto"; import fs from "node:fs"; import path from "node:path"; import { connect, labs } from "./t3.mjs"; import { agent } from "./tool.mjs";
const [site, lab, port, word = ""] = process.argv.slice(2), L = `${labs}/${lab}`, here = import.meta.dirname, D = `${L}/checkout`, real = fs.realpathSync("/opt/homebrew/bin/glab"), gitlab = site === "gitlab";
const { REPO, HOST, MR, asks, issues, sb, open } = { gitlab: { REPO: "gitlab-org/cli", HOST: "gitlab.com", MR: [4698, 4757, 3256, 4823, 4791, 99999999], asks: ["summary", "stack", "preview", "detail", "checks", "activity", "filesViewed", "changeBreakdown", "labelCandidates"], issues: ["8891", "8874", "8895", "99999999"], sb: `(allow process-exec (with no-sandbox) (literal "${real}"))` },
  bitbucket: { REPO: "atlassianlabs/atlascode", HOST: "bitbucket.org", MR: [1100, 99999999], asks: ["detail", "checks", "activity"], issues: [], sb: '(allow network-outbound (remote ip "*:*"))', open: "T3_LAB_OPEN=api.bitbucket.org" } }[site];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
fs.mkdirSync(`${L}/bin`, { recursive: true }); fs.writeFileSync(`${L}/bin/glab`, `#!/bin/sh\nunset NODE_OPTIONS\nexec ${process.execPath} ${here}/real-guard.mjs ${L} ${real} "$@"\n`, { mode: 0o755 });
if (!fs.existsSync(D)) execFileSync("git", ["clone", "-q", "--depth", "30", `https://${HOST}/${REPO}.git`, D]);
const env = { ...process.env, LAB_SB: sb, LAB_ENV: open ?? "" }, sh = (...a) => spawnSync(`${here}/lab.sh`, [lab, ...a], { env, stdio: "ignore" });
const pr = (m) => `pullRequests.${m}`;
async function run(w, at) {
  fs.rmSync(`${L}/${w}`, { recursive: true, force: true }); fs.rmSync(`${L}/${w}.cookie`, { force: true }); fs.rmSync(`${L}/asked.jsonl`, { force: true }); sh(w, String(at));
  let s; for (let i = 0; i < 100 && !s; i++) { await sleep(200); if ((await fetch(`http://127.0.0.1:${at}/.well-known/t3/environment`).catch(() => null))?.ok) s = await connect(lab, w); }
  const P = id(), out = {}, mine = (n) => ({ projectId: P, host: HOST, repository: REPO, number: n });
  const plain = (v) => JSON.stringify(sorted(v), (k, x) => (k === "cause" && !Array.isArray(x)) || k === "observedAt" || k === "refsDigest" || k === "durationMs" || k === "retryAt" ? undefined : x)?.replaceAll(P, "PROJECT").replaceAll(s.base, "BASE").replaceAll(`/${w}/`, "/SIDE/") ?? "none";
  const step = async (name, f) => { if (!name.includes(word)) return; const from = Date.now(); let v; try { v = await Promise.race([f(), sleep(60000).then(() => "TIMEOUT")]); } catch (e) { v = `THREW ${e.message}`; } out[name] = { v: JSON.parse(plain(v) === "none" ? "null" : plain(v)), ms: Date.now() - from }; };
  const call = (tag, i, name = JSON.stringify(i.number ?? i.key ?? i).replaceAll(P, "PROJECT")) => step(`${tag} ${name}`, () => s.call(tag, i));
  await s.call("projects.mutate", { type: "project.create", commandId: id(), projectId: P, title: "Cli", workspaceRoot: D }); await sleep(1500);
  await step("discovery", async () => (await s.call("server.discoverSourceControl", {})).value?.sourceControlProviders.filter((x) => x.kind === site));
  for (const repository of [REPO, `${REPO.split("/")[0]}/there-is-no-such-thing`]) await call("sourceControl.lookupRepository", { provider: site, repository, cwd: D });
  for (const q of [{ state: "merged", limit: 5 }, { state: "all", limit: 5, query: "completion" }, { state: "closed", limit: 5 }, { state: "open", limit: 5, filters: { draft: "only" } }].slice(0, gitlab ? 4 : 1)) await call(pr("list"), { ...q, projectId: P });
  if (gitlab) for (const kind of ["labels", "references"]) await call(pr("filterOptions"), { kind, projectId: P });
  if (gitlab) await call(pr("listStats"), { refs: [mine(MR[0]), mine(MR[1])] }, "two"); await call(pr("routingIdentity"), { host: HOST });
  for (const m of asks) for (const n of MR) await call(pr(m), mine(n));
  for (const n of MR) await step(`diff ${n}`, async () => { const r = await fetch(`${s.base}/api/pull-requests/diff`, { method: "POST", headers: { cookie: s.cookie, "content-type": "application/json" }, body: JSON.stringify(mine(n)) }); return { status: r.status, body: await r.text() }; });
  const t = { projectId: P, tracker: site, host: HOST, scope: REPO };
  if (issues.length) for (const q of [{ state: "closed", limit: 5 }, { state: "all", limit: 5, query: "completion" }]) await call("issues.list", { projectId: P, ...q });
  for (const key of issues) await call("issues.detail", { ...t, key }); if (issues.length) { await call("issues.summaries", { ...t, keys: issues.slice(0, 2) }, "two"); await call("issues.templates", t, "all"); }
  if (gitlab) { let g; const tool = (name, args) => step(`${name} ${JSON.stringify(args)}`, async () => { const x = await (g ??= await agent(lab, w)).tool(name, args); return x.structuredContent ?? x; });
    await tool("pull_request_list", { state: "merged", limit: 3 }); for (const number of [4757, 99999999]) await tool("pull_request_read", { number, include: ["body", "checks", "comments", "threads", "diff"] }); await tool("ci_logs", { number: 4757 }); await tool("list_issues", { state: "closed", limit: 3 }); await tool("read_issue", { key: "8874" }); }
  s.close(); sh("stop", w); await sleep(800); fs.writeFileSync(`${L}/answers-${w}.json`, JSON.stringify(out, null, 1)); if (fs.existsSync(`${L}/asked.jsonl`)) fs.renameSync(`${L}/asked.jsonl`, `${L}/asked-${w}.jsonl`); return out;
}
fs.rmSync(`${L}/refused.jsonl`, { force: true });
const a = process.env.AGAIN ? JSON.parse(fs.readFileSync(`${L}/answers-orig.json`, "utf8")) : await run("orig", Number(port)), b = await run("blood", Number(port) + 1); let same = 0, bad = 0;
const walk = (x, y, at, say) => { if (JSON.stringify(x) === JSON.stringify(y)) return; if (x && y && typeof x === "object" && typeof y === "object" && Array.isArray(x) === Array.isArray(y)) { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${at}.${k}`, say); return; } say(`    ${at}: ${JSON.stringify(x)?.slice(0, 160)}  |  ${JSON.stringify(y)?.slice(0, 160)}`); };
for (const k of Object.keys(a)) { if (JSON.stringify(a[k].v) === JSON.stringify(b[k].v)) { same++; console.log(`same ${k}  ${JSON.stringify(a[k].v).length} bytes  ${a[k].v?._tag ?? a[k].v?.status ?? ""}  ${a[k].ms}/${b[k].ms} ms`); continue; } bad++; console.log(`DIFF ${k}`); let n = 0; walk(a[k].v, b[k].v, "", (l) => n++ < 6 && console.log(l)); }
sh("down"); console.log(`${same} same, ${bad} differ; refused as writing: ${fs.existsSync(`${L}/refused.jsonl`) ? fs.readFileSync(`${L}/refused.jsonl`, "utf8") : "none"}`); process.exit(0);
