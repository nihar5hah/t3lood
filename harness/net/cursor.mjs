// Cursor's web API for the labs: any key is an account with three models. LABDIR/mode.json's "cursorLogin" picks how a browser sign-in ends.
import { readFileSync } from "node:fs";
const items = [
  { id: "composer-2.5", displayName: "Composer 2.5", aliases: ["composer"], parameters: [{ id: "fast", displayName: "Fast", values: [{ value: "false" }, { value: "true" }] }, { id: "effort", displayName: "Effort", values: [{ value: "low", displayName: "Low" }, { value: "high", displayName: "High" }] }, { id: "context", displayName: "Context", values: [{ value: "200k" }, { value: "1m" }] }],
    variants: [{ params: [{ id: "fast", value: "false" }, { id: "effort", value: "high" }, { id: "context", value: "200k" }], displayName: "Default", isDefault: true }, { params: [{ id: "fast", value: "false" }, { id: "effort", value: "low" }, { id: "context", value: "1m" }], displayName: "Max", isMaxMode: true }] },
  { id: "auto", displayName: "Auto", variants: [] }, { id: "nope", displayName: "Nope", variants: [] },
];
const mode = () => { try { return JSON.parse(readFileSync(`${process.argv[2]}/mode.json`, "utf8")).cursorLogin ?? "ok"; } catch { return "ok"; } };
const field = (n, s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([n * 8 + 2, b.length]), b]); };
const proto = (body, status = 200) => ({ status, headers: { "content-type": "application/proto" }, body });
export default { hosts: ["api.cursor.com", "api2.cursor.sh"], async handle(q, state) {
  if (q.path === "/v1/me") return { body: { apiKeyName: "Lab", userEmail: "lab@example.invalid", createdAt: "2026-01-01T00:00:00.000Z" } };
  if (q.path === "/v1/models") return { body: { items } };
  const m = mode(), binary = /proto/.test(q.headers["content-type"] ?? "");
  if (q.path === "/auth/poll") {
    const n = (state[q.query.get("uuid") ?? q.json().uuid] ??= { n: 0 }); n.n++;
    if (m === "gone") return { status: 500, body: {} };
    if (m === "get" && q.method === "POST") return { status: 405, body: {} };
    return n.n < 3 ? { status: 404, body: {} } : { body: { accessToken: "lab-access", refreshToken: "lab-refresh" } };
  }
  if (q.path === "/auth/exchange_user_api_key") return { body: { accessToken: "lab-access" } };
  if (q.path.endsWith("/CreateUserApiKey")) return m === "team" ? { status: 403, body: { code: "permission_denied", message: "no" } } : binary ? proto(field(1, "lab-made-key")) : { body: { apiKey: "lab-made-key" } };
  if (q.path.endsWith("/GetMe")) return binary ? proto(Buffer.concat([field(1, "auth0|lab"), field(3, "lab@example.invalid")])) : { body: { userId: 7, email: "lab@example.invalid" } };
  if (q.path.endsWith("/GetCurrentPeriodUsage")) return { body: { billingCycleStart: "1766000000000", billingCycleEnd: "1768600000000", planUsage: { totalPercentUsed: 25, autoPercentUsed: 10, apiPercentUsed: 40 } } };
} };
