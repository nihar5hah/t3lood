// File search on both servers, answers and times: node harness/finder.mjs LAB FOLDER [entries|contents] [ROUNDS] [verbose]
import { connect } from "./t3.mjs";
const [lab, cwd, what = "entries", rounds = 3, verbose] = process.argv.slice(2);
const entries = ["server", "SUB", "index.ts", "readme", "src/app", "wsrpc", "contracts settings", "a", "te", "terminal manager", "*.md docs", "package.json", "/", "src/", "servre", "orchestraton", "useThreadSelecton", "effect sql migration", "Button.tsx", "theme css", "!test server", "zzzzqqq", "apps/web/src/main.tsx", "x y", "tsconfig", "lib rs", "Dockerfile", ".gitignore", "provider codex adapter test", "imgae"].map((query) => ({ query, limit: 80 }));
entries.push({ query: "icon", limit: 50, imageOnly: true }, { query: "src", limit: 50, kind: "directory" }, { query: "server", limit: 200, kind: "file" }, { query: "", limit: 20 });
const contents = [{ query: "useEffect" }, { query: "createServer" }, { query: "TODO" }, { query: "the" }, { query: "e" }, { query: "zzqqxx_none" }, { query: "Managed Policy", caseSensitive: true }, { query: "user", wholeWord: true }, { query: "import .* from \"effect", useRegex: true }, { query: "\\bfoo\\w+", useRegex: true }, { query: "[0-9]{4}-[0-9]{2}-[0-9]{2}", useRegex: true }, { query: "server *.md" }, { query: "function src/" }, { query: "(unclosed", useRegex: true }, { query: "class|struct", useRegex: true, wholeWord: true }, { query: "\u00fcber" }, { query: "return new Error(" }].map((q) => ({ caseSensitive: false, wholeWord: false, useRegex: false, limit: 200, ...q }));
const list = what === "entries" ? entries : contents, tag = what === "entries" ? "projects.searchEntries" : "projects.searchContents", got = {};
for (const w of ["orig", "blood"]) {
  const s = await connect(lab, w); await s.call(tag, { cwd, ...list[0] }); await new Promise((r) => setTimeout(r, 6000)); await s.call(tag, { cwd, ...list[0] });
  got[w] = list.map(() => ({ t: [], v: null }));
  for (let r = 0; r < Number(rounds); r++) for (const [i, q] of list.entries()) { const t = performance.now(); const x = await s.call(tag, { cwd, ...q }); got[w][i].t.push(performance.now() - t); got[w][i].v = x; }
  s.close();
}
const med = (a) => a.toSorted((x, y) => x - y)[a.length >> 1], sum = { orig: 0, blood: 0 }; let same = 0, slower = 0;
for (const [i, q] of list.entries()) {
  const [a, b] = ["orig", "blood"].map((w) => got[w][i]), ta = med(a.t), tb = med(b.t); sum.orig += ta; sum.blood += tb;
  const A = JSON.stringify(a.v), B = JSON.stringify(b.v), ok = A === B; same += ok; slower += tb > ta;
  const keys = (v) => (v.value?.entries ?? v.value?.matches ?? []).map((e) => e.path + (e.lineNumber ?? "")), ka = keys(a.v), kb = keys(b.v), at = ka.findIndex((k, j) => k !== kb[j]);
  console.log(ok ? "same" : ka.toSorted().join() === kb.toSorted().join() ? "ORDER" : "DIFF ", JSON.stringify(q).slice(0, 90).padEnd(70), ta.toFixed(1).padStart(7), tb.toFixed(1).padStart(7), ok ? "" : `n ${ka.length}/${kb.length} first ${at} trunc ${a.v.value?.truncated}/${b.v.value?.truncated}`);
  if (!ok && verbose) console.log(ka.slice(Math.max(0, at - 1), at + 6), kb.slice(Math.max(0, at - 1), at + 6), a.v.value?.regexFallbackError ?? "", b.v.value?.regexFallbackError ?? "");
}
console.log(`${same} of ${list.length} same; mean ms orig ${(sum.orig / list.length).toFixed(1)} blood ${(sum.blood / list.length).toFixed(1)}; slower ${slower}`);
process.exit(0);
