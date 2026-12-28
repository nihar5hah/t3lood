// Claude's banked limit resets (claude-resets.mjs). The token says how a claim ends: `lab-RESULT`, or `lab-STATUS`.
const grants = (left) => [
  { id: "g1", resets_left: left, usable_now: true, clears: ["five_hour"], ends_at: "2027-06-01T00:00:00+02:00" },
  { id: "g2", resets_left: 1, usable_now: true, type: "weekly" }, { id: "g3", resets_left: 3, usable_now: true, clears: ["five_hour", "seven_day"] },
  { id: "g4", resets_left: 1, usable_now: true, clears: ["seven_day"], gives_back_weekly: true }, { id: "g5", resets_left: 1, usable_now: true, paused: true },
  { id: "Not one", resets_left: 1, usable_now: true }, { id: "g6", resets_left: -1, usable_now: true }, { id: "g7", resets_left: 1, usable_now: true, ends_at: "2020-01-01T00:00:00Z" }, 7];
export default {
  hosts: ["api.anthropic.com"],
  handle(q, state) {
    const word = (q.headers.authorization ?? "").replace(/^Bearer lab-/, "");
    if (q.path === "/api/oauth/usage") return word === "none" ? { status: 200, body: { cedar_ember: { eligible: false } } } : word === "gone" ? { status: 500, body: {} } : { status: 200, body: { cedar_ember: { eligible: true, next_grant_id: word === "nonext" ? null : "g1", grants: grants(2 - (state.spent ?? 0)) } } };
    if (!q.path.endsWith("/reset_rate_limits")) return;
    if (/^\d+$/.test(word)) return { status: Number(word), body: {} };
    if (word === "reset") state.spent = 1;
    return { status: 200, body: { result: word } };
  },
};
