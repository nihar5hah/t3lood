// A made-up Cursor account's history. The key says how it goes: key-one, key-same (one account, one team), key-many (many pages that
// overlap), key-refused (401), key-broken (nonsense), key-short (fewer than promised), key-large (only narrow windows are answered).
const DAY = 86400000, start = Math.floor(Date.now() / DAY) * DAY, b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const rnd = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const made = (seed, n) => { const r = rnd(seed), models = ["claude-sonnet-4-6-thinking-high", "gpt-5.4-fast", "cursor-grok-4", "claude-opus-4-8", "auto"]; const out = []; for (let i = 0; i < n; i++) { const at = Math.floor(start - (i * 25 * DAY) / n), e = { timestamp: i % 9 ? String(at) : at, model: models[Math.floor(r() * 5)], conversationId: `c${Math.floor(i / 7)}`, kind: "x" }; if (i % 11) { e.tokenUsage = { inputTokens: Math.floor(r() * 9e4), outputTokens: Math.floor(r() * 4e3), cacheReadTokens: Math.floor(r() * 9e4), ...(i % 3 ? { cacheWriteTokens: 5, totalCents: r() * 50 } : {}) }; } out.push(e); if (i % 13 === 0) out.push(structuredClone(e)); } return out; };
const history = {};
export default { hosts: ["api2.cursor.sh"], handle(q) {
  const key = (q.headers.authorization ?? "").replace("Bearer ", "");
  if (q.path === "/auth/exchange_user_api_key") return key === "key-broken" ? { body: { accessToken: "nonsense" } } : { body: { accessToken: `h.${b64({ sub: key === "key-same" ? "auth0|key-one" : `auth0|${key}`, exp: Math.floor(Date.now() / 1000) + 3600 })}.s` } };
  const who = (() => { try { return JSON.parse(Buffer.from(key.split(".")[1], "base64url")).sub.replace("auth0|", ""); } catch { return ""; } })(), method = q.path.split("/").at(-1);
  if (method === "GetTeams") return { body: who === "key-many" ? {} : { teams: [{ id: 7, name: "made up" }] } };
  if (method === "GetMe") return { body: { userId: 42 } };
  if (method !== "GetFilteredUsageEvents") return undefined;
  if (who === "key-refused") return { status: 401, body: {} };
  const { page, pageSize, startDate, endDate, teamId } = q.json(), all = (history[`${who}${teamId ?? ""}`] ??= made(who.length * 7 + (teamId ?? 0), who === "key-many" ? 5200 : teamId ? 30 : 140)).filter((e) => Number(e.timestamp) >= Number(startDate) && Number(e.timestamp) <= Number(endDate));
  if (who === "key-large" && Number(endDate) - Number(startDate) > 400 * DAY) return { status: 500, body: {} };
  if (who === "key-short") return { body: { totalUsageEventsCount: all.length + 3, usageEventsDisplay: all } };
  if (who === "key-many") { const step = pageSize - 2, list = all.slice((page - 1) * step, (page - 1) * step + pageSize), pages = Math.max(1, Math.ceil((all.length - 2) / step)); return { body: { totalUsageEventsCount: all.length, usageEventsDisplay: list, ...(pages ? {} : {}) } }; }
  return { body: { ...(all.length ? { totalUsageEventsCount: all.length, usageEventsDisplay: all.slice((page - 1) * pageSize, page * pageSize) } : {}) } };
} };
