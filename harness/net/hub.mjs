// A made-up CLIProxyAPI hub (hub.invalid) and an address that answers with quotas (quota.invalid). LABDIR/mode.json's "hub" picks what goes wrong.
import { readFileSync } from "node:fs";
const mode = () => { try { return JSON.parse(readFileSync(`${process.argv[2]}/mode.json`, "utf8")).hub ?? "ok"; } catch { return "ok"; } };
const T = 1893456000; // 2030-01-01
const files = [
  { id: "codex-a.json", auth_index: "0", provider: "codex", email: "a@example.invalid", id_token: { chatgpt_account_id: " ws-1 ", plan_type: "plus" } },
  { id: "claude b.json", auth_index: "1", provider: "claude", email: "b@example.invalid" },
  { id: "xai-c.json", auth_index: "2", provider: "xai", email: "c@example.invalid" },
  { id: "off.json", auth_index: "3", provider: "codex", disabled: true }, { id: "z", auth_index: "4", provider: "qwen" }, { id: "y", auth_index: "5", provider: " gemini " }, { id: "x", auth_index: "6", provider: "qwen" },
];
const wrap = (body, status_code = 200) => ({ body: { status_code, body: typeof body === "string" ? body : JSON.stringify(body) } });
export default { hosts: ["hub.invalid", "quota.invalid"], handle(q) {
  const m = mode();
  if (q.host === "quota.invalid") {
    if (m === "quotaBad") return { body: { version: 1, accounts: [{ id: "a", label: "A", windows: [{ id: "w", kind: "weekly", label: "W", usedPercent: 101 }] }] } };
    if (m === "quotaMoved") return { status: 302, headers: { location: "https://quota.invalid/other" }, body: {} };
    return m === "quota500" ? { status: 500, body: {} } : { body: { version: 1, more: true, accounts: [{ id: " a ", label: "A", extra: 1, providerInstanceId: "codex", windows: [{ id: "w", kind: "weekly", label: "Weekly", usedPercent: 12.5, resetsAt: "2030-01-01T00:00:00Z", extra: 1 }, { id: "m", kind: "other", label: "M", usedPercent: 0 }] }] } };
  }
  const path = q.path.replace(/^.*\/v0\/management\//, "");
  if (m === "denied") return { status: 401, body: { error: "no" } };
  if (m === "moved") return { status: 302, headers: { location: "https://hub.invalid/x" }, body: {} };
  if (m === "html") return { headers: { "content-type": "text/html" }, body: "<html>" };
  if (path.startsWith("auth-files/models")) return m === "old" ? { status: 404, body: {} } : { body: { models: q.query.get("name").startsWith("codex") ? [{ id: " gpt-5.2 " }, { id: "" }] : [{ id: "claude-opus-4-5" }] } };
  if (path.startsWith("auth-files")) return m === "odd" ? { body: { files: [{ id: 7 }] } } : { body: { files } };
  if (path === "reset-quota") return m === "stuck" ? { status: 500, body: {} } : { body: { status: "ok" } };
  if (path !== "api-call") return { status: 404, body: {} };
  const j = q.json(), u = j.url;
  if (m === "refused") return wrap("no", 429);
  if (m === "strange") return wrap("not json");
  if (u.endsWith("/consume")) return wrap(m === "consumeOdd" ? { code: "what" } : { code: { none: "no_credit", again: "already_redeemed", nothing: "nothing_to_reset" }[m] ?? "reset" });
  if (u.endsWith("/rate-limit-reset-credits")) return m === "old" ? wrap("x", 404) : wrap({ credits: [{ id: "c2", status: "available", reset_type: "codex_rate_limits", expires_at: "2031-01-01T00:00:00Z" }, { id: "c1", status: "available", reset_type: "codex_rate_limits", expires_at: "2030-06-01T00:00:00Z" }, { id: "c0", status: "used", reset_type: "codex_rate_limits", expires_at: "2030-02-01T00:00:00Z" }, { id: "cx", status: "available", reset_type: "codex_rate_limits", expires_at: "2020-02-01T00:00:00Z" }] });
  if (u.includes("/wham/usage")) return wrap(m === "old" ? { rate_limit: { primary_window: { used_percent: 3 }, secondary_window: null } } : { plan_type: "pro", rate_limit: { primary_window: { used_percent: 42.5, reset_at: T, limit_window_seconds: 18000 }, secondary_window: { used_percent: 100, reset_at: T + 86400, limit_window_seconds: 604800 } } });
  if (u.includes("anthropic") && m === "full") return wrap({ five_hour: { utilization: 100, resets_at: "2030-01-01T00:00:00Z" } });
  if (u.includes("anthropic")) return wrap(m === "old" ? { five_hour: { utilization: null, resets_at: null } } : { five_hour: { utilization: 10, resets_at: "2030-01-01T00:00:00.123+00:00" }, seven_day: { utilization: 20, resets_at: null }, extra_usage: { is_enabled: true, monthly_limit: 100, used_credits: 25, utilization: null }, limits: [{ kind: "weekly_scoped", percent: 55, resets_at: "2030-01-02T00:00:00Z", scope: { model: { display_name: "Opus 4.5" } } }, { kind: "session", percent: 1 }] });
  return wrap(m === "old" ? { config: { creditUsagePercent: 130 } } : { config: { currentPeriod: { type: "USAGE_PERIOD_TYPE_WEEKLY", start: "2030-01-01T00:00:00Z", end: "2030-01-08T00:00:00Z" } } });
} };
