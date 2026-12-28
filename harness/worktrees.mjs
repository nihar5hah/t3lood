// Fast worktree checkouts on both servers: the same steps in a copy of a repository for each, what came out, and how long it took.
//   node harness/worktrees.mjs LAB REPOSITORY [ROUNDS]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect, labs } from "./t3.mjs";
const [lab, source, rounds = "5"] = process.argv.slice(2), sleep = (ms) => new Promise((f) => setTimeout(f, ms));
const median = (l) => l.toSorted((a, b) => a - b)[l.length >> 1];
const run = async (which) => {
  const s = await connect(lab, which), dir = `${labs}/${lab}/fast-${which}`, cache = `${labs}/${lab}/${which}/caches/worktree-checkouts`, out = [];
  const env = { PATH: process.env.PATH, HOME: `${labs}/${lab}/home` }, git = (at, ...a) => execFileSync("git", ["-C", at, ...a], { encoding: "utf8", env, maxBuffer: 1 << 28 });
  if (!existsSync(dir)) execFileSync("git", ["clone", "-q", "--no-hardlinks", source, dir], { env });
  git(dir, "checkout", "-q", "-B", "main");
  const set = (on) => s.call("server.updateSettings", { patch: { fastWorktreeCheckout: on } });
  const kept = () => existsSync(cache) ? readdirSync(cache).filter((b) => !b.includes(".trash-")).flatMap((b) => readdirSync(join(cache, b)).filter((n) => !n.startsWith(".") && !n.includes(".trash-")).map((n) => join(cache, b, n))) : [];
  // Until the background is done: nothing half built and the same for a second.
  const settled = async () => { for (let last = "", same = 0; same < 4;) { await sleep(250); const now = existsSync(cache) ? readdirSync(cache).flatMap((b) => [b, ...readdirSync(join(cache, b))]).join() : ""; same = now === last && !now.includes(".staging-") && !now.includes(".trash-") ? same + 1 : 0; last = now; } };
  let n = 0;
  // What Git and the disk say about a new worktree: its files, whether Git finds it clean and trusts its index, and whether it was cloned.
  const make = async (name, { ref = "main", look = true } = {}) => {
    const began = performance.now(), branch = `t-${process.pid}-${n++}`, r = await s.call("vcs.createWorktree", { cwd: dir, refName: ref, newRefName: branch, path: null }), ms = performance.now() - began;
    const v = r.value?.worktree ?? r.exit?.value?.worktree;
    if (!v) { out.push([name, "failed: " + JSON.stringify(r).match(/"detail":"([^"]*)/)?.[1], kept().length]); await settled(); return ms; }
    if (look) {
      const files = git(v.path, "ls-files", "-z").split("\0").filter(Boolean), h = createHash("sha256"), old = new Set(kept().flatMap((k) => files.slice(0, 50).map((f) => { try { return f + lstatSync(join(k, "files", f), { bigint: true }).mtimeNs; } catch { return ""; } })));
      for (const f of files) { const st = lstatSync(join(v.path, f)); h.update(`${f}\0${st.mode}\0`).update(st.isSymbolicLink() ? readlinkSync(join(v.path, f)) : st.isFile() ? readFileSync(join(v.path, f)) : ""); }
      const cloned = files.slice(0, 50).filter((f) => old.has(f + lstatSync(join(v.path, f), { bigint: true }).mtimeNs)).length > 25;
      out.push([name, cloned ? "cloned" : "written", files.length, h.digest("hex").slice(0, 12), "raw:" + git(v.path, "diff-files", "--name-only").split("\n").length, "status:" + git(v.path, "status", "--porcelain", "--ignored").trim().slice(0, 80), git(dir, "worktree", "list", "--porcelain").split("\n\n").find((x) => x.includes(branch))?.includes("locked") ? "locked" : "free"]);
    }
    await settled();
    if (look) out.at(-1).push("kept:" + kept().length);
    return ms;
  };
  const commit = (m) => { git(dir, "add", "-A"); git(dir, "commit", "-qm", m); };
  const times = {};
  const several = async (name, before = () => {}) => { const l = []; for (let i = 0; i < +rounds; i++) { before(i); l.push(await make(name, { look: i === 0 })); } times[name] = l; };
  await set(false); await sleep(500);
  await several("off");
  await set(true);
  await make("on, nothing cached");
  await several("on, same tree");
  await several("on, one file more", (i) => { writeFileSync(join(dir, `more-${process.pid}-${i}.txt`), "x\n"); commit("more"); });
  // Each of these leaves something behind for the next.
  for (let i = 0; i < 600; i++) writeFileSync(join(dir, `many-${i}.txt`), `${i}\n`); commit("many"); await make("600 files more"); await make("again");
  const hook = (name, body) => { writeFileSync(join(dir, ".git/hooks", name), "#!/bin/sh\n" + body); chmodSync(join(dir, ".git/hooks", name), 0o755); }, still = (name) => chmodSync(join(dir, ".git/hooks", name), 0o644);
  hook("post-checkout", 'echo "$@" | cut -c1-41 > hooked.txt\n'); await make("a hook that writes a file");
  hook("post-checkout", "exit 3\n"); await make("a hook that fails"); hook("post-checkout", "exit 0\n");
  git(dir, "config", "core.autocrlf", "true"); await make("line ends of another kind"); await make("again"); git(dir, "config", "--unset", "core.autocrlf");
  writeFileSync(join(dir, "MANY-7.TXT.new"), "7\n"); git(dir, "mv", "many-7.txt", "MANY-7.txt"); commit("case"); await make("a name in capitals");
  appendFileSync(join(dir, ".gitattributes"), "\n*.txt text eol=crlf\n"); commit("attributes"); await make("new attributes"); await make("again");
  git(dir, "config", "filter.loud.smudge", "tr a-z A-Z"); git(dir, "config", "filter.loud.clean", "tr A-Z a-z"); appendFileSync(join(dir, ".gitattributes"), "loud.md filter=loud\n"); writeFileSync(join(dir, "loud.md"), "loud\n"); commit("filter"); await make("a filter"); await make("again");
  git(dir, "tag", "main", "main~3"); await make("a tag named like the branch"); git(dir, "tag", "main2", "main~5"); await make("a tag", { ref: "main2" });
  for (const k of kept()) writeFileSync(join(k, "files", "stray.txt"), "stray\n"); await make("a tampered cache", { ref: "main2" }); await make("again", { ref: "main2" });
  await make("a ref that is not there", { ref: "nowhere" });
  hook("post-index-change", "exit 0\n"); await make("a hook on the index", { ref: "main2" }); void still;
  await set(false); await sleep(1500); await settled(); out.push(["off again", "kept:" + kept().length, "folder:" + existsSync(cache)]);
  s.close();
  return { out, times };
};
const got = {}; for (const w of ["orig", "blood"]) got[w] = await run(w);
let bad = 0;
got.orig.out.forEach((o, i) => { const a = JSON.stringify(o), b = JSON.stringify(got.blood.out[i]); if (a === b) console.log("SAME", a); else { bad++; console.log("DIFF\n  orig ", a, "\n  blood", b); } });
for (const k of Object.keys(got.orig.times)) console.log(k.padEnd(22), ...["orig", "blood"].map((w) => `${w} ${median(got[w].times[k]).toFixed(0)} ms (${got[w].times[k].map((x) => x.toFixed(0)).join(" ")})  `));
console.log(bad ? `${bad} differ` : "all the same"); process.exit(bad ? 1 : 0);
