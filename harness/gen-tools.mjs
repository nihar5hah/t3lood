// Writes src/tool_defs.blood: every agent tool as the original lists it, and how it reads the tool's arguments.
//   node harness/gen-tools.mjs LAB PORT      a lab whose original is stopped, and a free port
// It starts that lab's original once with gen-tools-hook.mjs (net-hook.mjs loads it) and stops it again.
import fs from "node:fs"; import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const OUT = process.env.T3_GEN_OUT ?? new URL("../src/tool_defs.blood", import.meta.url).pathname;
// Checks written as code in the original; src/tool_args.blood carries them out under these names.
const OWN = { preview_open: "newTab", preview_navigate: "urlOrTarget", preview_resize: "resize", preview_wait_for: "waitFor", "delegate_task.clientRequestId|": "paired", "schedule_task.schedule|||.runAt": "iso", "schedule_task.schedule|||.dedupe|.replayKey|": "dedupe", "request_secret.fields|": "uniqueNames", t3_thread_update: "rename", "t3_thread_update.clientRequestId|": "paired", "t3_thread_configure.modelSelection|~": "", "t3_mcp_server_update.name": "reserved" };
const TEXT = { "a non-blank string": "nonBlank", "an http(s) URL": "httpUrl", "a non-empty string": "nonEmpty" };
export function dump(T) {
  const named = new Map();
  const encoded = (a) => { while (a.encoding) a = a.encoding[a.encoding.length - 1].to; return a; };
  const name = (a) => { switch (a._tag) { case "Literal": return JSON.stringify(a.literal); case "Arrays": return "array"; case "Undefined": return "null"; case "Objects": return a.propertySignatures.length + a.indexSignatures.length ? "object" : "object | array"; case "Union": return expected(a); default: return a._tag.toLowerCase(); } };
  const expected = (a) => [...new Set(a.types.map((t) => { const e = encoded(t); if (e._tag === "Objects") { const l = e.propertySignatures.filter((p) => p.type._tag === "Literal"); if (l.length) return `{ ${l.map((p) => `${p.type.context?.isMutable ? "" : "readonly "}${JSON.stringify(p.name)}${p.type.context?.isOptional ? "?" : ""}: ${JSON.stringify(p.type.literal)}`).join(", ")}, ... }`; } return name(e); }))].join(" | ");
  const check = (c, at) => { if (c._tag === "FilterGroup") return c.checks.flatMap((x) => check(x, at)); const e = c.annotations?.expected, r = c.annotations?.representation;
    if (e === undefined) { if (!named.has(c)) { if (!(at in OWN)) throw new Error("a new check at " + at); named.set(c, OWN[at]); } return named.get(c) ? [[named.get(c)]] : []; }
    if (!r) { if (!TEXT[e]) throw new Error("a new check: " + e); return [[TEXT[e], e]]; }
    const p = r.payload ?? {}; return [[r.id.split("/").at(-1), e, ...(p.source ? [p.source] : Object.values(p))]]; };
  const by = (t, a, at) => { if (t.decode._tag === "Passthrough") return "same"; if (a._tag === "String") return "trim"; if (a._tag === "Arrays") return "entries"; if (a._tag === "Number" && t.decode._tag === "Transform") return "min" + t.decode.transform(1e9);
    if (t.decode._tag === "TransformOptionalEffect") return a._tag === "Boolean" ? "false" : "one"; if (a._tag === "Union" || /delegate_task.target/.test(at)) return "json"; return "model"; };
  const seen = new Map();
  const tidy = (a, at) => { if (seen.has(a)) return seen.get(a); let o; const links = a.encoding ?? []; const plain = body(a, at); o = plain; seen.set(a, o);
    if (links.length) { let from; for (let i = links.length - 1; i >= 0; i--) { const m = { ...body(links[i].to, at + "~") }; if (from) m.from = from; from = { ...m, by: by(links[i].transformation, a, at) }; } o.from = from; }
    return o; };
  const body = (a, at) => { const o = {}; if (a.context?.isOptional) o.opt = 1; const c = (a.checks ?? []).flatMap((x) => check(x, at)); if (c.length) o.c = c;
    switch (a._tag) {
      case "String": o.k = "s"; break; case "Number": o.k = "n"; break; case "Boolean": o.k = "b"; break; case "Undefined": o.k = "u"; break; case "Null": o.k = "0"; break; case "Never": o.k = "never"; break;
      case "Unknown": case "Any": case "Declaration": o.k = "any"; break; case "Literal": o.k = "l"; o.v = a.literal; break;
      case "Arrays": if (a.elements.length || a.rest.length !== 1) throw new Error("tuple at " + at); o.k = "a"; o.t = tidy(a.rest[0], at + "[]"); break;
      case "Objects": o.k = "o"; if (a.propertySignatures.length) o.p = a.propertySignatures.map((p) => [p.name, tidy(p.type, at + "." + p.name)]); if (a.indexSignatures.length) { const i = a.indexSignatures[0]; o.i = tidy(i.type, at + ".V"); if (i.parameter.checks) o.key = body(i.parameter, at + ".K"); } break;
      case "Union": { const t = a.types; if (t.every((x) => x._tag === "Literal")) { o.k = "e"; o.v = t.map((x) => x.literal); } else { o.k = "|"; o.t = t.map((x) => tidy(x, at + "|")); } o.x = expected(a); if (at.includes("~") && t.at(-1)._tag === "Undefined") o.x = o.x.replace(/null$/, "undefined"); break; }
      default: throw new Error(a._tag + " at " + at); }
    return o; };
  // Who a tool is shown to: the original's EnabledWhen function, told apart by the field it reads.
  const WHO = { subagent: "not a subagent", "background-wait": "can wait", linkedEnvironments: "links on", threadGroups: "groups on", agentFeedback: "feedback on", "forge": "forge", linked: "linked" };
  const who = (a) => { const f = [...(a?.mapUnsafe ?? [])].find(([k]) => String(k).includes("EnabledWhen"))?.[1]; if (!f) return "all"; const s = String(f), k = Object.keys(WHO).find((x) => s.includes(x)); if (k) return WHO[k]; if (!s.includes("thread")) throw new Error("a new EnabledWhen: " + s); return /thread===void 0/.test(s) ? "outside" : "thread"; };
  const lines = T.added.map(({ tool, annotations }) => { const { name: n, title, description, inputSchema, outputSchema, ...rest } = tool, t = T.tools.get(n), cut = (o) => JSON.stringify(o).slice(1, -1);
    const shown = title ?? rest.annotations?.title; return [n, n.startsWith("t3_widget_") ? "widgets on" : who(annotations), `{${cut({ name: n, ...(shown === undefined ? {} : { title: shown }), description, inputSchema })}`, outputSchema === undefined ? "" : `,${cut({ outputSchema })}`, `,${cut(rest)}}`, t ? JSON.stringify(tidy(t.parametersSchema.ast, n)) : ""].join("\t"); });
  const text = lines.join("\n"); if (text.includes('"###') || /[\u0000-\u0008\u000b-\u001f]/.test(text)) throw new Error("cannot stand in a raw string");
  fs.writeFileSync(process.env.T3_GEN_OUT, `/// Generated by harness/gen-tools.mjs from the original server. Do not edit.\nnamespace t3.tool_defs\n\n/// One tool a line, in the original's order: its name, who sees it, how \`tools/list\` shows it
/// (before, in and after \`outputSchema\`), and how its arguments are read (\`t3.tool_args\`).\npub const TEXT: str = r###"${text}"###\n`);
  console.log(lines.length, "tools", text.length, "bytes"); process.exit(0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [lab, port] = process.argv.slice(2), sh = fileURLToPath(new URL("lab.sh", import.meta.url)), before = fs.statSync(OUT, { throwIfNoEntry: false })?.mtimeMs;
  spawnSync(sh, [lab, "orig", port], { stdio: "inherit", env: { ...process.env, T3CODE_FEATURE_FLAGS: "home_widgets", LAB_ENV: `T3_GEN_OUT=${OUT} T3_GEN_DUMP=${fileURLToPath(import.meta.url)}` } });
  for (let i = 0; i < 100 && fs.statSync(OUT, { throwIfNoEntry: false })?.mtimeMs === before; i++) await new Promise((r) => setTimeout(r, 200));
  spawnSync(sh, [lab, "stop", "orig"]); console.log(fs.statSync(OUT).mtimeMs === before ? "failed: see the lab's orig.log" : fs.readFileSync(OUT, "utf8").length + " bytes");
}
