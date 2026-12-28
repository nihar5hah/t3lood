#!/usr/bin/env node
// `codex exec` for harness/voice-tidy.mjs (which model is chosen is src/textgen.blood's matter, not compared): writes down what it was asked and answers as DIR/tidy.json says; everything else goes to fake-codex.mjs.
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
const dir = new URL("../native/", "file://" + process.env.VOICE_BIN), argv = process.argv.slice(2);
if (argv.includes("mcp")) { console.log("[]"); process.exit(0); }
if (!argv.includes("exec")) await import("../fake-codex.mjs");
else {
  let prompt = ""; for await (const c of process.stdin) prompt += c;
  const at = (n) => argv[argv.indexOf(n) + 1], m = existsSync(new URL("tidy.json", dir)) ? JSON.parse(readFileSync(new URL("tidy.json", dir), "utf8")) : {};
  const args = argv.map((a, i) => (/^--output/.test(argv[i - 1] ?? "") ? "FILE" : argv[i - 1] === "--model" ? "MODEL" : a === process.cwd() || /t3-voice-cleanup-/.test(a) ? "CWD" : a));
  appendFileSync(new URL("tidy.log", dir), JSON.stringify({ prompt, schema: JSON.parse(readFileSync(at("--output-schema"), "utf8")), args, cwd: /\/t3-voice-cleanup-[^/]+$/.test(process.cwd()), files: readdirSync(process.cwd()) }) + "\n");
  if (m.wait) await new Promise((ok) => setTimeout(ok, m.wait));
  if (m.answer !== undefined) writeFileSync(at("--output-last-message"), m.raw ? m.answer : JSON.stringify({ transcription: m.answer }));
  if (m.error) console.error(m.error);
  process.exit(m.code ?? 0);
}
