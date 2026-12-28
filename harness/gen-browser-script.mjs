// Writes src/browser_script.blood: what the server's browser runs inside its pages, in a world the page cannot reach.
//   node harness/gen-browser-script.mjs <t3code checkout> <installed t3 app>
// It is Playwright's injected script with the parts of Playwright's own process that need no browser (selectors, keys,
// YAML), the original's page scripts, and the small functions `t3.browser_page` calls. Playwright is Apache-2.0,
// copyright Microsoft Corporation.
import { readFileSync, writeFileSync } from "node:fs"; import { stripTypeScriptTypes } from "node:module"; import { join } from "node:path";
const [checkout, app] = process.argv.slice(2);
const core = readFileSync(join(app, "node_modules/playwright-core/lib/coreBundle.js"), "utf8");
const page = readFileSync(join(checkout, "apps/server/src/preview/ServerBrowserPage.ts"), "utf8"), server = readFileSync(join(checkout, "apps/server/src/preview/ServerBrowser.ts"), "utf8");
const cut = (text, from, to, after = "") => { const i = text.indexOf(from), j = text.indexOf(to, i + from.length); if (i < 0 || j < 0) throw new Error(`gone: ${from}`); return text.slice(i, j) + after; };
const injected = (0, eval)(cut(core, "source5 = '", "';\n", "'").slice(10));
const fn = (name) => cut(core, `\nfunction ${name}(`, "\n}\n", "\n}").slice(1);
const ts = (text) => stripTypeScriptTypes(text, { mode: "strip" });
const template = (name, text = server, scope = {}) => new Function(...Object.keys(scope), `return ${cut(text, `const ${name} = \``, "`;\n", "`").slice(`const ${name} = `.length)}`)(...Object.values(scope));
const keys = `const assert = () => {};
const aliases = new Map([["ShiftLeft", ["Shift"]], ["ControlLeft", ["Control"]], ["AltLeft", ["Alt"]], ["MetaLeft", ["Meta"]], ["Enter", ["\\n", "\\r"]]]);
${fn("buildLayoutClosure")}
const layout = buildLayoutClosure(${cut(core, "    USKeyboardLayout = {", "\n    };", "\n    }").slice("    USKeyboardLayout = ".length)});
const commands = ${cut(core, "    macEditingCommands = {", "\n    };", "\n    }").slice("    macEditingCommands = ".length)};
const MAC = /Mac/.test(navigator.platform), MODIFIERS = ["Alt", "Control", "Meta", "Shift"], BITS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
// The Input.dispatchKeyEvent parameters that press "Shift+a" and the like.
const press = (combo) => {
  const names = []; let building = "";
  for (const c of combo) { if (c === "+" && building) { names.push(building); building = ""; } else building += c; }
  names.push(building);
  const held = new Set(), out = [], mask = () => [...held].reduce((sum, name) => sum | BITS[name], 0);
  const of = (name) => {
    const key = name === "ControlOrMeta" ? (MAC ? "Meta" : "Control") : name; let d = layout.get(key);
    if (!d) throw injectedError('Unknown key: "' + key + '"');
    if (held.has("Shift") && d.shifted) d = d.shifted;
    return held.size > 1 || (!held.has("Shift") && held.size === 1) ? { ...d, text: "" } : d;
  };
  const down = (name) => {
    const d = of(name); if (MODIFIERS.includes(d.key)) held.add(d.key);
    let found = MAC && commands[["Shift", "Control", "Alt", "Meta"].filter((m) => held.has(m)).concat(d.code).join("+")] || []; if (typeof found === "string") found = [found];
    out.push({ type: d.text ? "keyDown" : "rawKeyDown", modifiers: mask(), windowsVirtualKeyCode: d.keyCodeWithoutLocation, code: d.code, commands: found.filter((x) => !x.startsWith("insert")).map((x) => x.slice(0, -1)), key: d.key, text: d.text, unmodifiedText: d.text, autoRepeat: false, location: d.location, isKeypad: d.location === 3 });
  };
  const up = (name) => { const d = of(name); held.delete(d.key); out.push({ type: "keyUp", modifiers: mask(), key: d.key, windowsVirtualKeyCode: d.keyCodeWithoutLocation, code: d.code, location: d.location, isKeypad: d.location === 3 }); };
  names.forEach(down); up(names.at(-1)); names.slice(0, -1).reverse().forEach(up);
  return out;
};`;
// maskTree and what it needs, with the shapes the original's tests rely on.
const mask = ts([cut(page, "const MASKED_VALUE", ";\n", ";\n"), cut(page, "export const withoutDataPayload", "\n};\n", "\n};\n").replace("export ", ""), cut(page, "const withoutTreeDataPayloads", '.join("\\n");\n', '.join("\\n");\n'), cut(page, "const dottedPattern", "\n};\n", "\n};\n"), cut(page, "const TREE_LINE", "/;\n", "/;\n"), cut(page, "const maskTree", '    .join("\\n");\n', '    .join("\\n");\n')].join("\n")).replace(/throw new ServerBrowserOperationError\(\{[\s\S]*?\}\);/, "throw injectedError(VALUE_TOO_LONG);");
const typing = ts(["textTarget", "guardTyping"].map((name) => cut(page, `const ${name} =`, "\n};\n", "\n};\n")).join("\n"));
const glue = `(frameSeq) => {
const injectedError = (message) => { const error = new Error(message); error.stack = "Error: " + message; return error; };
const VALUE_TOO_LONG = ${JSON.stringify(/VALUE_TOO_LONG = "([^"]+)"/.exec(page)[1])};
const module = {};
(() => {
${injected}
})();
const injected = new (module.exports.InjectedScript())(globalThis, { isUnderTest: false, sdkLanguage: "javascript", frameSeq, testIdAttributeName: "data-testid", stableRafCount: 1, browserName: "chromium", shouldPrependErrorPrefix: true, isUtilityWorld: true, customEngines: [] });
const parseSelector = (selector) => injected.parseSelector(selector), InvalidSelectorError = function (message) { return injectedError(message); };
${fn("stringifySelector")}
${fn("splitSelectorByFrame")}
${["yamlEscapeKeyIfNeeded", "yamlEscapeValueIfNeeded", "yamlStringNeedsQuotes", "indent", "renderAriaSnapshotAsYaml"].map(fn).join("\n")}
${keys}
${mask}
${typing}
const DOTTED = ${JSON.stringify(template("DOTTED_SCRIPT", page))};
const els = new Map(); let last = 0, hit = null, guard = null;
const keep = (el) => { els.set(++last, el); if (els.size > 500) els.delete(els.keys().next().value); return last; };
const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
const all = (selector, strict) => { const parsed = parseSelector(selector), found = injected.querySelectorAll(parsed, document); if (strict && found.length > 1) throw injected.strictModeViolationError(parsed, found); return found; };
return {
  el: (id) => els.get(id),
  keep,
  // A selector's parts between frames.
  chunks: (selector) => { const { anyFrame, chunks } = splitSelectorByFrame(selector); return { anyFrame, chunks: chunks.map((chunk) => stringifySelector(chunk)) }; },
  count: (selector) => all(selector, false).length,
  find: (selector) => { const [el] = all(selector, true); return el ? { id: keep(el) } : null; },
  frame: (selector) => {
    const found = all(selector, true); if (!found.length) return null;
    for (const el of found) if (el.nodeName !== "IFRAME" && el.nodeName !== "FRAME") throw injected.createStacklessError('Selector "' + selector + '" resolved to ' + injected.previewNode(el) + ", <iframe> was expected");
    return { id: keep(found[0]), visible: injected.utils.isElementVisible(found[0]) };
  },
  states: (id, states, frameVisible) => injected.checkElementStates(els.get(id), states, frameVisible),
  scrollTo: (id, options) => { const el = els.get(id); if (el.nodeType === 1) el.scrollIntoView({ ...options, behavior: "instant" }); return "done"; },
  intercept: (id, action, point) => { const r = injected.setupHitTargetInterceptor(els.get(id), action, point, false); if (typeof r === "string") return { error: r }; hit = r; return {}; },
  release: () => { const h = hit; hit = null; return h ? h.stop() : "done"; },
  frameStyle: (id) => injected.describeIFrameStyle(els.get(id)),
  hits: (id, point) => injected.expectHitTarget(point, els.get(id)),
  size: () => ({ width: innerWidth, height: innerHeight }),
  fill: async (id, value, frameVisible) => { const el = els.get(id), bad = await injected.checkElementStates(el, ["visible", "enabled", "editable"], frameVisible); return bad ?? injected.fill(el, value); },
  options: (id) => { const el = els.get(id); return el.tagName === "SELECT" ? Array.from(el.options, ({ value, label }) => ({ value, label })) : null; },
  select: async (id, wanted, frameVisible) => { const el = els.get(id), bad = await injected.checkElementStates(el, ["visible", "enabled"], frameVisible); return bad ?? injected.selectOptions(el, wanted); },
  fileInput: (id) => { const el = injected.retarget(els.get(id), "follow-label"); if (!el) return "error:notconnected"; if (el.tagName !== "INPUT") throw injected.createStacklessError("Node is not an HTMLInputElement"); return { id: keep(el), multiple: el.multiple, folder: el.webkitdirectory }; },
  accept: (id) => ({ accept: els.get(id)?.getAttribute("accept") ?? "", multiple: !!els.get(id)?.multiple }),
  aria: (options, root) => { const el = root === undefined ? all("body,frameset", false)[0] : els.get(root); if (!el) return null; const r = injected.ariaSnapshotJSON(el, options); return { json: r.json, refs: r.iframeRefs.filter((ref) => ref in r.iframeDepths) }; },
  // One frame's tree with its frames' trees put in: \`{ json, children: { ref: the same } }\`.
  yaml: (s) => {
    const merge = ({ json, children }) => { const put = (node) => { if (typeof node === "string") return; if (node.role === "iframe" && typeof node.ref === "string") { const child = children[node.ref]; if (child?.json.length) node.children = merge(child); return; } (node.children || []).forEach(put); }; json.forEach(put); return json; };
    return renderAriaSnapshotAsYaml(merge(s));
  },
  dotted: () => (0, eval)(DOTTED),
  // The original's last steps of a snapshot, in its order: payloads, masks, cuts, then refs.
  finish: (tree, text, values, limit, generation) => {
    const dotted = dottedPattern(values), bare = withoutTreeDataPayloads(tree), refs = [];
    return { visibleText: (dotted ? text.replace(dotted, MASKED_VALUE) : text).slice(0, limit), accessibilityTree: (dotted ? maskTree(bare, dotted) : bare).slice(0, limit).replace(/\\[ref=((?:f\\d+)?e\\d+)\\]/g, (_match, ref) => { refs.push(ref); return "[ref=t3-" + generation + "-" + ref + "]"; }), refs };
  },
  press,
  // What typing each character sends: text for insertText, or key events.
  typed: (text) => [...text.matchAll(/[\\r\\n]+|./gsu)].map(([key]) => (key[0] === "\\r" || key[0] === "\\n" ? { text: key } : layout.has(key) ? { keys: press(key), text: key } : { text: key })),
  target: (id, fill) => { const el = textTarget(id === null ? null : els.get(id), fill); return el ? { id: keep(el), tag: el.tagName, type: el.type ?? "" } : null; },
  guard: (id, timeout) => { guard = guardTyping(els.get(id), timeout); guard.lost.then(() => { if (guard) guard.gone = true; }); return true; },
  ready: () => !!guard && !guard.gone && guard.ready(),
  unguard: () => { const g = guard; guard = null; return g ? g.stop() : false; },
  active: () => document.activeElement?.tagName ?? null,
  saveFocus: () => { const s = getSelection(); els.set("focus", { element: document.activeElement, range: s && s.rangeCount > 0 ? s.getRangeAt(0).cloneRange() : null }); },
  restoreFocus: () => { const f = els.get("focus"), s = getSelection(); f?.element?.focus?.(); if (!f?.range || !s) return; s.removeAllRanges(); s.addRange(f.range); },
  focus: (id) => { const el = els.get(id); if (el.ownerDocument.activeElement === el) return false; el.focus?.(); return true; },
  dragWatch: () => {
    let started = Promise.resolve(false), event = null; const listener = (e) => (event = e);
    const mouse = () => { started = new Promise((done) => { addEventListener("dragstart", listener, { once: true, capture: true }); setTimeout(() => done(event ? !event.defaultPrevented : false), 0); }); };
    addEventListener("mousemove", mouse, { once: true, capture: true });
    globalThis.__t3drag = async () => { const value = await started; removeEventListener("mousemove", mouse, { capture: true }); removeEventListener("dragstart", listener, { capture: true }); delete globalThis.__t3drag; return value; };
  },
  dragged: () => globalThis.__t3drag?.() ?? false,
};
}`;
new Function(`return ${glue}`); // fails here, not in a page, when a part is missing
const TITLE_LIMIT = 512, shared = { PREVIEW_TITLE_MAX_LENGTH: TITLE_LIMIT, TITLE_BINDING: "__t3PreviewTitleChanged", CLIPBOARD_TEXT_LIMIT: 1024 * 1024 };
const title = new Function(...Object.keys(shared), "reported", `return ${cut(server, "const titleChange = (reported: string) => `", "`;\n", "`").replace("const titleChange = (reported: string) => ", "").replace("JSON.stringify(reported)", '"REPORTED"')}`)(...Object.values(shared), "");
const recorder = new Function("frameRate", "RECORDING_CURSOR_GLIDE_MS", "PROVIDER_SEND_TURN_MAX_FILE_BYTES", `return ${cut(page, "export const recordingEncoderScript = (frameRate: BrowserRecordingFrameRate) => `", "`;", "`").replace("export const recordingEncoderScript = (frameRate: BrowserRecordingFrameRate) => ", "")}`)("FRAME_RATE", 300, 50 * 1024 * 1024);
const values = {
  PAGE: glue,
  TITLE: title,
  CLIPBOARD: template("CLIPBOARD_SCRIPT", server, shared),
  EDITABLE: template("EDITABLE_AT_POINT_SCRIPT"), GUARD_SELECT: template("GUARD_SELECT_AT_POINT_SCRIPT"), OFFER_SELECT: template("OFFER_SELECT_MENU_SCRIPT"), CHOOSE_SELECT: template("CHOOSE_SELECT_OPTION_SCRIPT"),
  SHRINK: template("SHRINK_IMAGE", page),
  RECORDER: recorder,
};
let out = "/// Generated by harness/gen-browser-script.mjs from Playwright (Apache-2.0, copyright Microsoft Corporation) and the original's page scripts. Do not edit.\nnamespace t3.browser_script\n";
for (const [name, value] of Object.entries(values)) { if (value.includes('"####')) throw new Error(`${name} needs a longer delimiter`); out += `\npub const ${name}: str = r####"${value}"####\n`; }
writeFileSync(new URL("../src/browser_script.blood", import.meta.url), out);
console.log(`${out.length} characters`);
