// Writes messages with the text the original's find sees in them, for src/markup_tests.blood:
//   node harness/store-markup.mjs FILE PATH-TO/server/dist/threadFindText-*.mjs [SEED] [COUNT] [MARKDOWN-FILE...]
//   T3B_MARKUP=FILE blood test -k "same text"
// The messages are made up from COUNT random mixes, and the paragraphs of the Markdown files given.
import * as fs from 'node:fs'; import * as path from 'node:path'; import { pathToFileURL } from 'node:url';
const [file, source, seed, count, ...docs] = process.argv.slice(2);
const { searchableMessageSegments: read, searchablePlanSegments: plan } = await import(pathToFileURL(path.resolve(source)));
let state = +(seed ?? 1); const N = +(count ?? 400);
const rnd = (n) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return (state >> 8) % n; };
const pick = (a) => a[rnd(a.length)];
const W = ['word','the','fix','日本語','é','a_b','snake_case_name','2 * 3','x*y','C:','etc.','(maybe)','"quoted"','100%','$review','$review.','($review)','$HOME','$20k','&amp;','&copy;','&bogus;','a < b','a > b','<br>','<b>','</b>','<details>','<!-- note -->','<Foo />','https://x.test/a_b_c','www.x.test/_y_','me@x.test','<https://x.test/q>','\\*not\\*','\\_','★','😀','#tag','1.','-','+','!','…','—','~/a','~x~','~~gone~~','/tmp/a.md','/Users/x/b.ts:12','/api/users.json','/usr/bin/env','(/tmp/c/d.ts)','/tmp/z.','/tmp/a.md—the','src/a.ts'];
const F = ['src/a/b.ts','src/a/b.ts:4','src/c/b.ts:4:2','./run.sh','../up.md','~/notes.md','/tmp/x/y.log','/tmp/x','README','docs/README','Makefile:3','a.ts','a.ts:9-12','src/a.ts#L4-L9','.env','cfg/.env','node-24.2','v1.2/x','example.com/a.html','example.com:80','127.0.0.1:41','npm run x','a/b','a/b/','x.y.z','foo()','@scope/pkg/index.js','(group)/[id]/+page.svelte','src/...','src/…/x.ts','$HOME/.zshrc','/Users/x/My Files/a b.md','/usr/bin/node server.js','a&&b/c.ts','I/W217:220','日本/語.md'];
const span = (d = 0) => { const k = rnd(d > 2 ? 8 : 17);
  if (k < 6) return pick(W); if (k < 8) return '`' + pick(F) + '`';
  const s = () => line(1 + rnd(3), d + 1);
  if (k === 8) return `*${s()}*`; if (k === 9) return `**${s()}**`; if (k === 10) return `_${s()}_`; if (k === 11) return `***${s()}***`;
  if (k === 12) return `[${s()}](${pick(['https://x.test/a', '/tmp/p/src/a.ts', 'src/a.ts:3', '<a b.md>', '#top', 'mailto:a@x.test', 'https://x.test "t"'])})`;
  if (k === 13) { const f = pick(F); return `[${f}](${f.replaceAll(' ', '%20')})`; }
  if (k === 14) return pick(['[ref]', '[text][ref]', '[none]', '[x', 'y]', '![alt](a.png)', '![alt](a.pdf)', '[^1]', '``a`b``', '`un', '**x', '*x', '__x__', '[`src/a.ts`](src/a.ts)', '[a [b](c) d](e)', '![](x.svg)']);
  if (k === 15) return `~~${s()}~~`;
  return pick(W) + pick(['*', '**', '_', '`', '', ',', ':']) + pick(W); };
const line = (n, d = 0) => Array.from({ length: n }, () => span(d)).join(rnd(12) ? ' ' : '');
const para = () => Array.from({ length: 1 + rnd(3) }, () => line(1 + rnd(6)) + pick(['', '', '', '  ', '\\'])).join('\n');
const pad = (s, p) => s.split('\n').map((l, i) => (i ? ' '.repeat(p) : '') + l).join('\n');
const block = (d = 0) => { const k = rnd(d > 2 ? 6 : 16);
  if (k < 5) return para(); if (k === 5) return '#'.repeat(1 + rnd(6)) + ' ' + line(1 + rnd(4)) + pick(['', ' #', ' ##']);
  if (k === 6) return pick(['```', '~~~', '````']) .replace(/.+/, (f) => `${f}${pick(['', 'ts', 'sh title'])}\nlet a = *1*\n\n  b <c>\n${f}`);
  if (k < 10) { const m = pick(['- ', '* ', '1. ', '2) ', '-   ']), loose = rnd(3) === 0; return Array.from({ length: 1 + rnd(3) }, () => m + pick(['', '', '', '[ ] ', '[x] ']) + pad(rnd(3) ? para() : block(d + 1) + '\n\n' + block(d + 1), m.length)).join(loose ? '\n\n' : '\n'); }
  if (k === 10) return block(d + 1).split('\n').map((l) => '> ' + l).join('\n') + pick(['', '\nlazy line']);
  if (k === 11) { const n = 1 + rnd(3), row = () => '| ' + Array.from({ length: n }, () => span(2).replaceAll('|', '')).join(' | ') + ' |'; return [row(), '|' + ' --- |'.repeat(n), row(), row()].join('\n'); }
  if (k === 12) return pick(['---', '***', 'Title\n===', 'Sub *x*\n---', '    code here\n    more', '> [!NOTE]\n> Mind this', '>[!tip]\n> a']);
  if (k === 13) return pick(['<details>\n<summary>More</summary>\n\ninside *it*\n\n</details>', '<div align="center">hi <b>x</b></div>', '<!-- hidden -->', '<p>a\nb</p>', '<pre>x\n y</pre>', '<img src="a.png" alt="z">', '<center>c</center> after']);
  if (k === 14) return pick(['[ref]: https://x.test/ref "T"', '[ref]: <a b>', '[^1]: The note *here*', '[^1]: One\n    two']);
  return para() + '\n' + pick(['- a\n- b', '1. a', '2. b', '# h', '> q', '---', '```\nx\n```', '| a |\n| - |', '\t- tabbed']); };
const texts = [];
for (let i = 0; i < N; i++) texts.push(rnd(2) ? line(1 + rnd(8)) : Array.from({ length: 1 + rnd(4) }, () => block()).join(pick(['\n\n', '\n\n', '\n'])));
for (const f of docs) { const all = fs.readFileSync(f, 'utf8').split(/\n(?=#+ )/); for (const t of all) texts.push(t.slice(0, 6000)); }
let n = 0;
fs.writeFileSync(file, texts.flatMap((text) => ['assistant', 'user', 'plan'].map((role) => {
  const q = { n: n++, role, text, cwd: '/tmp/p', home: '/Users/x' };
  q.segments = role === 'plan' ? plan(text, q.cwd, undefined, false, q.home) : read({ role, text, streaming: false, context: { version: 1, records: [] } }, q.cwd, [{ name: 'review', displayName: 'Review it' }], undefined, false, q.home);
  return JSON.stringify(q);
})).join('\n') + '\n');
console.log(n, 'messages');
