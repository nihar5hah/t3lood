// server.prepareTriage on both lab servers: node harness/triage.mjs diff|orig|blood
// The lab's git config sends https://github.com/pingdotgg/t3code to the small repository <lab>/remotes/pingdotgg/t3code.
import { both, sleep, until } from "./flows.mjs"; import { labs } from "./t3.mjs";
import { existsSync, readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process";
{ // The repository and the setting, when the lab has none yet.
  const L = `${labs}/${process.env.LAB ?? "flows"}`, at = `${L}/remotes/pingdotgg/t3code`, git = (...a) => execFileSync("git", ["-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a], { env: { ...process.env, HOME: `${L}/home` } });
  if (!existsSync(at)) { mkdirSync(at, { recursive: true }); git("-C", at, "init", "-qb", "main"); writeFileSync(`${at}/README.md`, "1\n"); git("-C", at, "add", "-A"); git("-C", at, "commit", "-qm", "one"); }
  git("config", "--global", `url.${at}.insteadOf`, "https://github.com/pingdotgg/t3code");
}
await both(process.env.LAB ?? "flows", async (w, say) => {
  const repo = `${labs}/${process.env.LAB ?? "flows"}/remotes/pingdotgg/t3code`, cache = `${w.dir}/source`, git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=lab", "-c", "user.email=lab@example.invalid", ...a], { cwd, encoding: "utf8" }).trim();
  rmSync(cache, { recursive: true, force: true });
  const tidy = (x) => (typeof x === "string" ? x : JSON.stringify(x)).replace(/20\d\d-\d\d-\d\dT\d\d-\d\d-\d\d-\d+Z/g, "<session>").replace(/pid \d+/g, "pid N").replace(/- Node: .*/g, "- Node: N").replace(/\b[0-9a-f]{40}\b/g, (c) => (c === head() ? "<head>" : "<older>"));
  const head = () => git(repo, "rev-parse", "main");
  const files = (r) => { const p = decodeURI(r.value?.prompt.match(/\((.*)\)/)[1] ?? ""); return [readFileSync(p.replace("triage-playbook.md", "context.md"), "utf8"), readFileSync(p, "utf8")]; };
  const go = async (label, client) => { const r = await w.call("server.prepareTriage", { client }); say(label, tidy(r)); if (r._tag !== "Success") return; const [c, p] = files(r); say(`${label} context`, tidy(c)); say(`${label} playbook`, tidy(p)); };
  await go("first", { label: " My Mac ", os: "macOS", browser: "Chrome", appVersion: "1.2", webDeployment: "hosted", deviceType: "desktop", surface: "web", osMajorVersion: 15 });
  await until("the clone", () => existsSync(`${cache}/${head()}`)); say("clone", tidy(git(`${cache}/${head()}`, "log", "--format=%H")));
  await go("again", {});
  await w.call("server.prepareTriage", { client: {} });
  const old = head(); git(repo, "commit", "-q", "--allow-empty", "-m", `next ${w.which}`);
  await go("main moved", { label: "x" }); await until("the old clone's end", () => !existsSync(`${cache}/${old}`)); await until("the new clone", () => existsSync(`${cache}/${head()}`)); say("cache", readdirSync(cache).length);
  writeFileSync(`${cache}/${head()}/mine.txt`, "work"); const mine = head(); git(repo, "commit", "-q", "--allow-empty", "-m", `more ${w.which}`);
  await w.call("server.prepareTriage", { client: {} }); await until("the third clone", () => existsSync(`${cache}/${head()}`)); await sleep(1500); say("a clone with work stays", existsSync(`${cache}/${mine}`));
  git(repo, "commit", "-q", "--allow-empty", "-m", `half ${w.which}`); mkdirSync(`${cache}/${head()}`); await go("half a folder", {});
  say("bad client", (await w.call("server.prepareTriage", { client: { surface: "tv" } }))._tag); say("empty label", (await w.call("server.prepareTriage", { client: { label: " " } }))._tag); say("no client", (await w.call("server.prepareTriage", {}))._tag);
  say("staging", existsSync(`${cache}-staging`) ? readdirSync(`${cache}-staging`).length : 0);
});
