// Runs the same preview calls on both servers, with a client watching the events, and prints what differs.
//   T3_CHECK=1 node harness/preview-manager.mjs LAB [orig|blood]      one server's answers instead
import { connect } from "./t3.mjs";
const [lab, only] = process.argv.slice(2), T = "t-preview", bigUrl = "http://localhost/" + "a".repeat(2040);
const urls = ["localhost:5173", "example.invalid", "HTTP://Example.INVALID:80/a b?q=é#x", "ftp://x.invalid", "about:blank", "http://", "   ", "javascript:alert(1)", "[::1]:3000/x", "0.0.0.0:8080", "app.localhost:3000", "https:/x.invalid", "127.0.0.1", "foo bar", "user@host.invalid", "std::vector", "localhost:443", "app.localhost:443", "mailto:a@b.invalid", "http:x.invalid", "HTTP:80", "[::]:80", "1.1:90", "10.1:3000", "ws://localhost:1", "x-y:foo", "http://a b.invalid", "https://exa%20mple.invalid", "//x.invalid/a", "http://localhost:99999", "192.168.1.5:3000", "http://münchen.invalid/ü", "a\tb.invalid"];
const steps = [
  ["preview.list", { threadId: T }], ["preview.open", { threadId: T }], ...urls.map((url) => ["preview.open", { threadId: "t-urls", url }]), ["preview.open", { threadId: T, url: bigUrl }],
  ["preview.open", { threadId: T, url: "localhost:3000/a", viewport: { _tag: "preset", width: 375, height: 667, presetId: "iphone-se" }, profileId: "work", runtime: "desktop", colorScheme: "dark", zoomFactor: 1.25, reveal: false, extra: 1 }],
  ["preview.open", { threadId: T, viewport: { _tag: "freeform", width: 3840, height: 3840 } }], ["preview.open", { threadId: T, viewport: { _tag: "freeform", width: 800, height: 600 } }], ["preview.open", { threadId: T, zoomFactor: 1 }],
  ["preview.list", { threadId: T }], ["preview.list", { threadId: "t-urls" }],
  ["preview.resize", { threadId: T, tabId: "$0", viewport: { _tag: "fill" } }], ["preview.resize", { threadId: T, tabId: "nope", viewport: { _tag: "fill" } }],
  ["preview.adjust", { threadId: T, tabId: "$0", colorScheme: "light", zoomFactor: 0.33 }], ["preview.adjust", { threadId: T, tabId: "$0", hardReload: true, clear: "cookies" }], ["preview.adjust", { threadId: T, tabId: "$0", hardReload: false, clear: "cache" }], ["preview.adjust", { threadId: T, tabId: "$0", hardReload: false }], ["preview.adjust", { threadId: T, tabId: "nope" }],
  ...[{ _tag: "Loading", url: "http://localhost/", title: "" }, { _tag: "Success", url: " http://localhost/ ", title: " Hi " }, { _tag: "LoadFailed", url: "http://localhost/", title: "x", code: -102, description: "ERR" }, { _tag: "LoadFailed", url: "http://localhost/", title: "x", code: -3, description: "ERR", download: { id: "1", fileName: "f" } }, { _tag: "Idle" }].map((navStatus) => ["preview.reportStatus", { threadId: T, tabId: "$0", navStatus, canGoBack: true, canGoForward: false }]),
  ["preview.reportStatus", { threadId: T, tabId: "nope", navStatus: { _tag: "Idle" }, canGoBack: true, canGoForward: false }], ["preview.list", { threadId: T }],
  ["preview.reportProfiles", { profiles: [{ id: "work", name: "Work", kind: "persistent" }], defaultProfileId: "work" }], ["preview.clearProfile", { profileId: "gone" }], ["preview.clearProfile", { profileId: "../../x" }],
  ["preview.open", { threadId: T, runtime: "server", colorScheme: "dark" }], ["preview.reportStatus", { threadId: T, tabId: "$last", navStatus: { _tag: "Idle" }, canGoBack: true, canGoForward: false }], ["preview.adjust", { threadId: T, tabId: "$last", zoomFactor: 2 }], ["preview.close", { threadId: T, tabId: "$last" }],
  ["preview.close", { threadId: T, tabId: "$0" }], ["preview.close", { threadId: T, tabId: "$0" }], ["preview.close", { threadId: T }], ["preview.close", { threadId: "t-urls" }], ["preview.close", { threadId: "none" }], ["preview.list", { threadId: T }],
];
const run = async (w) => {
  const s = await connect(lab, w), out = [], events = [], ids = new Map(), tabs = [], mask = (v) => JSON.stringify(v).replace(/"stack":"(?:[^"\\]|\\.)*"/g, '"stack":"*"').replace(/tab_[0-9a-z]+(_[0-9a-f-]{36})?/g, (m, server) => { if (!ids.has(m)) ids.set(m, `tab${ids.size}${server ? "S" : ""}`); return ids.get(m); }).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/"serverEpoch":"[^"]+"/g, '"serverEpoch":"E"');
  let base; const rev = (t) => t.replace(/"revision":(\d+)/g, (_, n) => { base ??= +n; return `"revision":+${n - base}`; });
  s.stream("subscribePreviewEvents", {}, (v) => events.push(rev(mask(v)))); await new Promise((r) => setTimeout(r, 300));
  for (const [tag, p] of steps) {
    const payload = JSON.parse(JSON.stringify(p).replace("$0", tabs[0]).replace("$last", tabs.at(-1)));
    const r = await Promise.race([s.call(tag, payload), new Promise((r) => setTimeout(r, 5000, "no answer"))]);
    if (tag === "preview.open" && r.value && p.threadId === T) tabs.push(r.value.tabId);
    out.push(`${tag} ${JSON.stringify(p).slice(0, 160)}\n   => ${rev(mask(r))}`);
    await new Promise((r) => setTimeout(r, 4)); // times order the list
  }
  await new Promise((r) => setTimeout(r, 500)); s.close(); return [...out, ...events.map((e) => `event ${e}`)];
};
if (only) { console.log((await run(only)).join("\n")); process.exit(0); }
const [a, b] = [await run("orig"), await run("blood")]; let bad = 0;
for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { bad++; console.log(`orig  ${a[i]}\nblood ${b[i]}\n`); }
console.log(`${a.length} compared, ${bad} differ`); process.exit(bad ? 1 : 0);
