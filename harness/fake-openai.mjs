// A stand-in model for the REAL Codex program, so that both servers can be compared with it without an account:
//   node harness/fake-openai.mjs LAB PORT     before LAB's servers start: puts the real codex in the lab, points it at PORT and serves there
// Then: node harness/agents.mjs LAB diff codex "say:pong" "say:make"      ("make" has the model run a command that writes made.txt)
import { createServer } from "node:http"; import { mkdirSync, writeFileSync, rmSync, appendFileSync } from "node:fs"; import { homedir } from "node:os"; import { labs } from "./t3.mjs";
const [lab, port] = process.argv.slice(2), L = `${labs}/${lab}`, bin = `${L}/bin/codex`;
mkdirSync(`${L}/bin`, { recursive: true }); mkdirSync(`${L}/home/.codex`, { recursive: true }); rmSync(bin, { force: true });
writeFileSync(bin, `#!/bin/sh\nexec ${homedir()}/.local/bin/codex "$@"\n`, { mode: 0o755 });
writeFileSync(`${L}/home/.codex/config.toml`, `model = "gpt-5.4"\nmodel_provider = "stub"\ncheck_for_update_on_startup = false\n[model_providers.stub]\nname = "Stub"\nbase_url = "http://127.0.0.1:${port}/v1"\nwire_api = "responses"\nsupports_websockets = false\n`);
let n = 0;
createServer((req, res) => {
  let body = ""; req.on("data", (d) => body += d); req.on("end", () => {
    appendFileSync(`${L}/openai.log`, `${req.method} ${req.url} ${body.length}\n`);
    if (!req.url.endsWith("/responses")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"object":"list","data":[],"models":[]}'); }
    const ask = JSON.parse(body), last = ask.input.at(-1), id = `resp_${++n}`, tools = (ask.tools ?? []).map((t) => t.name);
    const said = ask.input.filter((x) => x.role === "user").at(-1)?.content?.map((c) => c.text).join(" ") ?? "";
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
    ev("response.created", { response: { id } });
    if (/\bmake\b/.test(said) && !String(last.type).endsWith("_output")) {
      const name = ["exec_command", "shell_command", "shell"].find((t) => tools.includes(t)) ?? tools[0], cmd = "printf 'one\\n' > made.txt && echo made";
      appendFileSync(`${L}/openai.log`, `tools ${tools}\n`);
      ev("response.output_item.done", { output_index: 0, item: { type: "function_call", id: `fc_${n}`, call_id: `call_${n}`, name, arguments: JSON.stringify(name === "exec_command" ? { cmd } : { command: name === "shell" ? ["bash", "-lc", cmd] : cmd }) } });
    } else {
      const text = /\bmake\b/.test(said) ? "Made it." : "pong", item = { type: "message", id: `msg_${n}`, role: "assistant", content: [{ type: "output_text", text: "" }] };
      ev("response.output_item.added", { output_index: 0, item }); ev("response.output_text.delta", { item_id: item.id, output_index: 0, content_index: 0, delta: text });
      ev("response.output_item.done", { output_index: 0, item: { ...item, content: [{ type: "output_text", text }] } });
    }
    ev("response.completed", { response: { id, usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 105 } } }); res.end();
  });
}).listen(Number(port), "127.0.0.1");
