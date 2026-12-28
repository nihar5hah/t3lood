// Loaded into the original by gen-tools.mjs: its server module, patched in memory only, hands over each tool it registers.
import { registerHooks } from "node:module"; import fs from "node:fs";
const T = (globalThis.__T = { tools: new Map(), added: [], add(r) { T.added.push(r); clearTimeout(T.t); T.t = setTimeout(() => import(process.env.T3_GEN_DUMP).then((m) => m.dump(T)), 3000); }, tool(t) { T.tools.set(t.name, t); } });
registerHooks({ load(url, ctx, next) {
  const r = next(url, ctx); if (!/\/dist\/server-[^/]*\.mjs$/.test(url)) return r;
  let s = String(r.source); const swap = (a, b) => { if (s.split(a).length !== 2) throw new Error("the bundle changed: " + a); s = s.replace(a, () => b); };
  swap("advertisedJsonSchema=e=>{", "advertisedJsonSchema=e=>{globalThis.__T.tool(e);"); const at = s.match(/addTool:U\(function\*\((\w+)\)\{let/); swap(at[0], at[0].replace("{let", `{globalThis.__T.add(${at[1]});let`));
  return { ...r, source: s };
} });
