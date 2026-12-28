// The stand-in for Antigravity's CLI, used by accounts-fake.mjs: versions, `acp`, `acp --login`, `usage --json`, `update`.
// Its sign-in is a file in the folder it is started with, like the real one's. mode.json's "agy":
// {version, noAcp, login: "bad" | "fail" | "hang", auth: {code, message}, session: {code, message}, prompt: [..], loopback, business, noLogout, noAudio, noAuto, slow: ms, die, usage, usageErr, wrongName}
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import { createInterface } from "node:readline"; import { createServer } from "node:http"; import { randomUUID } from "node:crypto";
export async function agy(argv, mode, now, log, plain) {
  const version = process.env.T3FAKE_VERSION ?? mode.version ?? "1.6.0", at = (k) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv[i + 1]; };
  if (argv[0] === "--version") { console.log(version); process.exit(mode.dead ? 3 : 0); }
  if (argv[0] === "acp" && argv.includes("--help")) process.exit(mode.noAcp ? 2 : 0);
  if (argv[0] === "update") { log({}); console.log("Updated"); process.exit(0); }
  if (argv.includes("usage")) {
    const dir = `${process.env.HOME}/.gemini/antigravity-cli`; log({ home: { real: process.env.HOME.includes("t3-agy-usage-"), token: existsSync(`${dir}/antigravity-oauth-token`) } });
    if (mode.usageErr) { console.error(mode.usageErr); process.exit(1); }
    if (!existsSync(`${dir}/antigravity-oauth-token`)) { console.error("Please sign in"); process.exit(1); }
    writeFileSync(at("--log-file"), "I0101 server_oauth.go:42] applyAuthResult: email=lab@example.invalid, authMethod=oauth\n");
    console.log(JSON.stringify(mode.usage ?? { status: "SUCCESS", command: { name: "usage", data: { groups: [
      { name: "Gemini Models", buckets: [{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.75, reset_time: "2099-01-01T00:00:00Z" }, { id: "gemini-5h", window: "5h", remaining_fraction: 0.5, reset_time: "2099-01-01T00:00:00Z" }] },
      { name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 1 }, { id: "3p-x", window: "monthly", name: "Credits", remaining_fraction: 0.1 }] }] } } })); process.exit(0);
  }
  if (argv[0] !== "acp") process.exit(2);
  const home = `${at("--gemini-dir")}/${at("--app-data-dir")}`, token = `${home}/antigravity-oauth-token`, sign = () => { mkdirSync(home, { recursive: true }); writeFileSync(token, JSON.stringify({ made: "up", id_token_email: "file@example.invalid" }), { mode: 0o600 }); };
  const settings = () => { try { return JSON.parse(readFileSync(`${home}/settings.json`, "utf8")); } catch { return null; } };
  if (argv.includes("--login")) {
    const state = `st${process.pid}`; console.log("Sign in:");
    if (mode.login === "fail") process.exit(4);
    console.log(mode.login === "bad" ? "https://accounts.google.com/o/oauth2/auth?x=1" : `https://accounts.google.com/o/oauth2/auth?client_id=made-up&state=${state}&response_type=code&redirect_uri=${encodeURIComponent("https://antigravity.google/oauth-callback")}`);
    let said = ""; for await (const l of createInterface({ input: process.stdin })) { said = l; break; }
    log({ said: said.replace(state, "STATE"), settings: settings() }); if (mode.login === "hang") await new Promise(() => setInterval(() => {}, 1000));
    if (!said || said === "wrong") process.exit(5); sign(); process.exit(0);
  }
  if (mode.die) { console.error("boom"); process.exit(7); }
  const said = [], send = (m) => process.stdout.write(JSON.stringify(m) + "\n"), session = randomUUID(), key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY; let signed = existsSync(token) || !!key;
  const levels = { "gemini-3-pro": ["low", "high"], "gemini-3-flash": null, "claude-sonnet": ["none", "max"] }; let current = "gemini-3-pro", level = "low";
  const opts = () => [{ id: "model", name: "Model", category: "model", type: "select", currentValue: current, options: Object.keys(levels).map((value) => ({ value, name: value.toUpperCase() })) }, ...(levels[current] ? [{ id: "thinking", name: "Thinking", category: "thought_level", type: "select", currentValue: level, options: levels[current].map((value) => ({ value, name: value })) }] : [])];
  const up = (update) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: session, update } });
  const end = () => { log({ said, settings: settings() }); process.exit(0); };
  const lines = createInterface({ input: process.stdin }); lines.on("close", end); process.on("SIGTERM", end);
  lines.on("line", async (l) => {
    const m = JSON.parse(l); said.push(m); const ok = (result) => send({ jsonrpc: "2.0", id: m.id, result }), no = (e) => send({ jsonrpc: "2.0", id: m.id, error: e });
    if (mode.slow) await new Promise((r) => setTimeout(r, mode.slow));
    if (m.method === "initialize") return ok({ protocolVersion: 1, agentInfo: { name: mode.wrongName ?? "Antigravity ACP Server", version }, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, promptCapabilities: mode.noAudio ? {} : { audio: true }, ...(mode.noLogout ? {} : { auth: { logout: {} } }) }, authMethods: [{ id: "oauth-personal", name: "Google" }, ...(mode.business ? [{ id: "oauth-business", name: "Business" }] : []), { id: "gemini-api-key", name: "Key" }, { id: "agent-platform", name: "Platform" }] });
    if (m.method === "authenticate") {
      if (mode.auth) return no(mode.auth);
      if (!signed && mode.loopback) {
        const state = "loop1", server = createServer((q, r) => { const u = new URL(q.url, "http://x"); r.end("done"); if (u.searchParams.get("state") !== state) return; server.close(); if (u.searchParams.get("error")) return no({ code: -32603, message: "access_denied" }); sign(); signed = true; ok({}); });
        return server.listen(0, "127.0.0.1", () => console.error(`Open the following link to authenticate the ACP server: https://accounts.google.com/o/oauth2/v2/auth?state=${state}&response_type=code&redirect_uri=${encodeURIComponent(`http://127.0.0.1:${server.address().port}/`)}`));
      }
      return signed ? ok({}) : no({ code: -32000, message: "Authentication required" });
    }
    if (m.method === "session/new") {
      if (mode.session) return no(mode.session); if (!signed) return no({ code: -32000, message: "Authentication required" });
      ok({ sessionId: session, configOptions: opts(), modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }, ...(mode.noAuto ? [] : [{ id: "auto", name: "Auto" }])] } });
      mkdirSync(`${home}/conversations`, { recursive: true }); writeFileSync(`${home}/conversations/${session}.meta`, JSON.stringify({ cwd: m.params.cwd })); writeFileSync(`${home}/conversations/${session}.db`, "x");
      return up({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "review", description: "Review the changes", input: { hint: "what" } }, { name: "helper", description: " " }] });
    }
    if (m.method === "session/set_config_option") {
      if (now().refuse) return no({ code: -32602, message: "no" });
      if (m.params.configId === "model") { current = m.params.value; level = levels[current]?.at(-1) ?? ""; } else level = m.params.value; return ok({ configOptions: opts() });
    }
    if (m.method === "session/set_mode") { ok({}); return up({ sessionUpdate: "current_mode_update", currentModeId: m.params.modeId }); }
    if (m.method === "logout") { rmSync(token, { force: true }); signed = false; return mode.logout ? no(mode.logout) : ok({}); }
    if (m.method === "session/prompt") {
      const o = mode.text ?? {}; if (o.error) return no(o.error); if (o.write) writeFileSync(`${process.cwd()}/left.txt`, "x");
      if (o.tool) up({ sessionUpdate: "tool_call", toolCallId: "t", title: "x", kind: "read", status: "pending" });
      if (o.permission) send({ jsonrpc: "2.0", id: 900, method: "session/request_permission", params: { sessionId: session, toolCall: { toolCallId: "t" }, options: [{ optionId: "a", name: "Allow", kind: "allow_once" }] } });
      if (!o.empty) for (const part of (o.long ? "x".repeat(130000) : plain(m.params.prompt[0].text)).match(/.{1,4000}/gs)) up({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: part } });
      return setTimeout(() => ok({ stopReason: o.stop ?? "end_turn" }), 50);
    }
    if (m.id !== undefined && m.method) ok({});
  });
  await new Promise(() => {});
}
