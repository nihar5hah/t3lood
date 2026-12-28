// Writes made-up command outputs with what the original's terminal makes of them, for src/screen_tests.blood:
//   node harness/store-screen.mjs FILE PATH-TO/packages/shared/src/terminalOutput.ts PATH-TO/get-east-asian-width/index.js [SEED] [COUNT]
//   T3B_SCREENS=FILE blood test -k "same screens"
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
const [file, source, widths, seed, count] = process.argv.slice(2);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3b-screen-'));
fs.writeFileSync(path.join(dir, 'original.ts'), fs.readFileSync(source, 'utf8').replace('"get-east-asian-width"', JSON.stringify(path.resolve(widths))));
const { appendTerminalOutputScreen: app, formatTerminalOutput: fmt, terminalOutputResumeText: res, EMPTY_TERMINAL_OUTPUT_SCREEN: E } = await import(path.join(dir, 'original.ts'));
fs.rmSync(dir, { recursive: true });
let state = +(seed ?? 1); const N = +(count ?? 400);
const rnd = (n) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return (state >> 8) % n; };
const pick = (a) => a[rnd(a.length)];
const G = ['a','bc','hello world','日本','語','é','e\u0301','👩‍👩‍👧','👍🏽','🇮🇳','🇺🇸🇫','️','\u200d','\u0301','x\ty','\t','\t\tq','한국','🏽','─│','Ａ','­','ß'];
const C = ['m','0m','1m','31m','1;32m','38;5;200m','48;2;1;2;3m','38:2::9:8:7m','38;2:255:0:0m','4:3m','4:0m','58;5;3m','7m','27m','22m','39;49m','100m','97m','9m','29m','K','1K','2K','J','1J','2J','3J','A','3A','B','70B','C','5C','D','20D','E','2F','G','10G','200G','H','3;4H','70;2H','2;H','I','3I','Z','2Z','d','5d','@','4@','b','3b','X','3X','M','2M','L','3L','S','2S','T','3T','1;2T','s','u','?25l','?25h','999999999C','r','5n','0`','1;1f','3a','2e',':5A'];
const S = ['\x1b7','\x1b8','\x1bM','\x1bE','\x1bD','\x1bc','\x1b(B','\x1b]0;title\x07','\x1b]8;;http://x\x1b\\','\x1bPq#0\x1b\\','\x1b]unfinished\nnext','\x1b]long' + 'z'.repeat(80),'\x1b','\x1b[','\x1b[3','\x1b[1\x18','\x1b[2\n;3H','\x9b31m','\x9d0;t\x9c','\x85','\x84','\x8d','\x90a\x9c','\x80','\x7f','\0','\x07','\b','\b\b\b','\v','\f','\r','\r\n','\n','\n\n','\x1b#8','\x1b \0F','\x1b\0[1m','\x1b\x1b[4m','\x1b[1日','\x1b_app','\x1b日','\x1b(\n'];
const token = () => { const k = rnd(20); if (k < 8) return pick(G); if (k < 10) return pick(G) + '\n'; if (k < 15) return '\x1b[' + pick(C); if (k < 19) return pick(S); return 'line ' + rnd(1000) + '\n'; };
const big = () => { const k = rnd(9), n = 200 + rnd(5000); let s = '';
  if (k === 0) for (let i = 0; i < n; i++) s += `\x1b[3${i % 8}m${pick(G)}`;
  else if (k === 1) for (let i = 0; i < n; i++) s += `row ${i} ${'x'.repeat(rnd(60))}\n`;
  else if (k === 2) s = 'y'.repeat(70000 + rnd(70000));
  else if (k === 3) for (let i = 0; i < n; i++) s += `\r\x1b[K\x1b[32m${i}%\x1b[0m done`;
  else if (k === 4) for (let i = 0; i < n * 6; i++) s += pick(G);
  else if (k === 5) for (let i = 0; i < 60; i++) s += 'w'.repeat(1500 + rnd(500)) + '\n';
  else if (k === 6) s = '\n'.repeat(5000);
  else if (k === 7) for (let i = 0; i < n; i++) s += `\x1b[1;3${i % 8}m${'👍🏽e\u0301'.repeat(3)}\t\x1b[0mz\n`;
  else s = 'k'.repeat(66000) + '\x1b[5A' + 'q'.repeat(66000) + '\n' + 'r'.repeat(66000);
  return s; };
const out = []; let ms = 0;
for (let i = 0; i < N; i++) {
  const chunks = []; const parts = 1 + rnd(6);
  for (let c = 0; c < parts; c++) { let s = ''; const n = rnd(25); for (let k = 0; k < n; k++) s += token(); if (rnd(12) === 0) s += big(); chunks.push(s); }
  let st = E; const t = performance.now(); for (const c of chunks) st = app(st, c); const f = fmt(st), r = res(st); ms += performance.now() - t;
  out.push(JSON.stringify({ n: i, chunks, text: f.text, cut: f.truncated, resume: r }));
}
fs.writeFileSync(file, out.join('\n') + '\n'); console.log(N, 'cases', ms.toFixed(0), 'ms');
