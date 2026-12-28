// The public price table of models. LABDIR/litellm.json replaces it; LABDIR/litellm.down makes it fail, holding "main" or "all".
import { readFileSync, existsSync } from "node:fs"; import { join } from "node:path";
const lab = process.argv[2], M = 1e-6, p = (i, o, r, w, more = {}) => ({ input_cost_per_token: i * M, output_cost_per_token: o * M, ...(r == null ? {} : { cache_read_input_token_cost: r * M }), ...(w == null ? {} : { cache_creation_input_token_cost: w * M }), ...more });
export const prices = {
  sample_spec: { input_cost_per_token: "text", litellm_provider: "one of" },
  "claude-sonnet-4-6": p(3, 15, 0.3, 3.75, { cache_creation_input_token_cost_above_1hr: 6 * M, input_cost_per_token_above_200k_tokens: 6 * M, output_cost_per_token_above_200k_tokens: 22.5 * M, cache_read_input_token_cost_above_200k_tokens: 0.6 * M, cache_creation_input_token_cost_above_200k_tokens: 7.5 * M }),
  "claude-opus-4-8": p(5, 25, 0.5, 6.25, { cache_creation_input_token_cost_above_1hr: 10 * M, provider_specific_entry: { fast: 6 } }), "anthropic.claude-haiku-4-5": p(1, 5, 0.1, 1.25), "bedrock/us/claude-haiku-4-5": p(2, 9),
  "gpt-5.2-codex": p(1.75, 14, 0.175, null, { input_cost_per_token_priority: 3.5 * M, output_cost_per_token_priority: 28 * M, cache_read_input_token_cost_priority: 0.35 * M }), "gpt-5.4": p(2.5, 15, 0.25, null, { input_cost_per_token_above_272k_tokens: 5 * M, output_cost_per_token_above_272k_tokens: 22.5 * M, input_cost_per_token_ultrafast: 7 * M, output_cost_per_token_ultrafast: 40 * M, input_cost_per_token_above_272k_tokens_priority: 10 * M }),
  "xai/grok-4": p(3, 15, 0.75), "xai/grok-code-fast-1": p(0.2, 1.5, 0.02), "azure_ai/grok-4": p(4, 20), "openai/gpt-5-mini": p(0.25, 2, 0.025), "azure/gpt-5-mini": p(0.5, 4), "azure/gpt-5-nano": p(0.05, 0.4, 0.005), "openrouter/openai/gpt-5-nano": p(0.05, 0.4, 0.005), "reseller/odd-model": p(1, 2), "other/odd-model": p(3, 4),
  "gemini/gemini-3-pro-preview": p(2, 12, 0.2), "gemini-3-pro-preview": p(2, 12, 0.2), "gemini/gemini-3-flash": p(0.5, 3, 0.05), "moonshot/kimi-k2.5": p(0.6, 3, 0.1), "zai/glm-5": p(1, 3.2, 0.2), "minimax/minimax-m2": p(0.3, 1.2, 0.03), "opencode_go/glm-5": p(0.9, 3), "deepseek/deepseek-v4": p(0.3, 0.45, 0.03),
  "anthropic/claude-latest": { alias_of: "claude-opus-4-8" }, "mistral/loop-a": { alias_of: "mistral/loop-b" }, "mistral/loop-b": { alias_of: "mistral/loop-a" }, "meta/muse-spark": p(0.2, 0.8, 0.02), "free-model": p(0, 0, 0, 0), "no-output": { input_cost_per_token: 1 * M }, "openai/gpt-5.6-codex": p(2, 16, 0.2), "embedding-small": p(0.02, 0),
};
const down = () => { try { return readFileSync(join(lab, "litellm.down"), "utf8").trim(); } catch { return ""; } }, own = () => existsSync(join(lab, "litellm.json")) ? readFileSync(join(lab, "litellm.json"), "utf8") : prices;
export default { rest: [
  ["GET", /^\/BerriAI\/litellm\/main\/model_prices_and_context_window\.json$/, () => down() ? { status: 503, body: "busy" } : { status: 200, body: own() }],
  ["GET", /^\/repos\/BerriAI\/litellm\/contents\/model_prices_and_context_window\.json$/, () => down() === "all" ? { status: 503, body: "busy" } : { status: 200, body: own() }],
] };
