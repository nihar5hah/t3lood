// The command lines harness/cli-all.mjs compares beyond help and wrong flags. Each group starts from
// fresh folders where it writes; both sides get the same files.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export default ({ compare, fresh, root, pool, live, words, run, L }) => {

const SIDES = ['orig', 'blood']
/** Writes a file for both sides, below their own root. */
const both = (file, text, mode) => { for (const s of SIDES) { const f = path.join(root(s), file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof text === 'function' ? text(s) : text); if (mode) fs.chmodSync(f, mode) } }
const gone = (file) => { for (const s of SIDES) fs.rmSync(path.join(root(s), file), { recursive: true, force: true }) }
const read = (s, file) => { try { return fs.readFileSync(path.join(root(s), file), 'utf8') } catch { return null } }
/** Compares what a command left behind. */
const left = (file, note = file) => {
  const [x, y] = SIDES.map((s) => read(s, file)?.replaceAll(root(s), 'ROOT').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'DATE') ?? null)
  if (x !== y) { process.exitCode = 1; console.log(`DIFF  file ${note}\n    orig:  ${JSON.stringify(x)?.slice(0, 700)}\n    blood: ${JSON.stringify(y)?.slice(0, 700)}`) } else console.log(`same  file ${note}`)
}
const start = () => SIDES.forEach(fresh)

/** Fresh roots with a launchctl that knows whether the service is loaded, and the version the original would have downloaded. */
const VERSION = /const VERSION: str = "(.*)"/m.exec(fs.readFileSync(new URL('../src/core.blood', import.meta.url), 'utf8'))[1]
const serviced = () => {
  start()
  both('bin/launchctl', `#!/bin/sh
d=$(dirname "$0")/..; echo "launchctl $*" >> $d/calls
[ -e $d/fail-$1 ] && exit 5
case "$1" in print) [ -e $d/loaded ];; bootstrap) touch $d/loaded;; bootout) [ -e $d/loaded ] && rm $d/loaded;; esac
`, 0o755)
  both('other/runtime/kept', '')
  for (const b of ['base', 'other']) {
    const dir = `${root('orig')}/${b}/runtime/versions/${VERSION}`
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(`${dir}/t3`, `#!/bin/sh\n[ "$1" = __service-preflight ] && echo '{"status":"ready","version":"${VERSION}","launcherProtocol":4}'\n`, { mode: 0o755 }); fs.writeFileSync(`${dir}/.install-complete`, `${VERSION}\n`)
  }
}

const theme = (over = {}) => JSON.stringify({ name: 'Night', appearance: 'dark', canvas: '#101010', accent: '#ff8800', ...over })
const span = (o) => JSON.stringify({ name: 'a', durationMs: 5, endTimeUnixNano: '1790000000000000000', ...o })

const FEEDBACK = `CREATE TABLE agent_feedback (id TEXT PRIMARY KEY, thread_id TEXT, run_id TEXT, created_at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, expected TEXT NOT NULL, actual TEXT NOT NULL, workaround TEXT NOT NULL, user_requested INTEGER NOT NULL DEFAULT 0, trace TEXT, source TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, error_code TEXT);
INSERT INTO agent_feedback VALUES ('one', NULL, NULL, '2026-01-02T03:04:05.000Z', 'bug', '', 'more', 'less', '', 0, NULL, 'cli', 0, NULL), ('two', 'thread-2', 'run', '2026-01-03T03:04:05.000Z', 'confusing', 'cli', 'a', 'b' || char(10) || 'c', 'none', 1, '{"turns":2,"textTurns":1,"truncated":false,"entries":[{"turn":1,"type":"tool","tool":"x","outcome":"ok","durationMs":5}],"more":1}', 'mcp', 1, NULL);`

return {
  theme: async () => {
    start()
    both('work/night.json', theme()); both('work/plain.json', '{"name":"x","appearance":"dark"}'); both('work/bad.json', '{"name":1}'); both('work/no.json', 'nope')
    both('work/system.json', theme()); both('work/big.json', ' '.repeat(616_390)); both('work/css.json', theme({ css: '@import "x";' })); both('work/Up Case.json', theme())
    both('work/two.json', theme({ name: 'Two' })); both('work/grove', theme())
    for (const c of [['show'], ['set', 'ocean'], ['show'], ['set', 'nope'], ['set', 'Bad Id'], ['set', 'system'], ['set', 't3-code'], ['set', ''], ['set', '  '], ['set', 'grove'], ['set', 'ocean', '--id', 'x'], ['set', './missing.json'], ['set', '~/x.json'],
      ['set', './night.json'], ['show'], ['set', 'night'], ['set', 'night.json', '--id', 'other'], ['set', 'night.json', '--id', 'Bad'], ['set', 'plain.json'], ['set', 'bad.json'], ['set', 'no.json'], ['set', 'system.json'], ['set', 'big.json'], ['set', 'css.json'], ['set', 'Up Case.json'],
      ['set', './grove'], ['set', '.'], ['set', '$ROOT/work'], ['set', ' ./two.json '], ['clear'], ['show'], ['clear'], ['set', 'iris', '--base-dir', '$ROOT/elsewhere'], ['set', '', '--base-dir', '$ROOT/else where']]) await compare(['theme', ...c])
    left('base/userdata/settings.json'); left('base/userdata/themes/night.json'); left('elsewhere/userdata/settings.json')
    for (const s of SIDES) fs.mkdirSync(`${root(s)}/base/userdata/themes/dir.json`)
    both('base/userdata/themes/a.json', '{"name":1}'); both('base/userdata/themes/b.json', 'no'); both('base/userdata/themes/c.json', '{"name":"x","appearance":"dark"}'); both('base/userdata/themes/d.json', '{"appearance":"dark"}')
    await compare(['theme', 'set', 'night.json', '--id', 'dir'])
    both('base/userdata/settings.json', '// mine\n{"defaultTheme":"iris","environmentName":"box","x":{"a":1,"b":[]},}\n')
    await compare(['theme', 'show']); await compare(['theme', 'clear']); left('base/userdata/settings.json', 'settings with comments')
    both('base/userdata/settings.json', '[1]'); await compare(['theme', 'set', 'ocean']); await compare(['theme', 'show']); await compare(['theme', 'set', 'night.json'])
    both('base/userdata/settings.json', '{"a"'); await compare(['theme', 'clear'])
    both('base/userdata/settings.json', '{}', 0o000); await compare(['theme', 'show'])
  },
  environment: async () => {
    start()
    for (const c of [['name'], ['name', 'Box one'], ['name'], ['name', '--reset'], ['name'], ['name', ''], ['name', 'x'.repeat(65)], ['name', 'é'.repeat(64)], ['name', 'a', '--reset'], ['list'], ['list', '--json'], ['link'], ['link', 'http://127.0.0.1:1'], ['link', '--from', './nope'], ['link', '--from', './empty'], ['link', '--from', 'x', '--pairing-code', 'y'], ['unlink', 'nope'], ['unlink', '']]) await compare(['environment', ...c])
    await compare(['environment', 'link', '--from', '-'], { input: '# a comment\n\n' })
    await compare(['environment', 'link', '--from', '-'], { input: 'just-one\nhttp://127.0.0.1:9 a b\n' })
    left('base/userdata/settings.json')
  },
  /** The same steps with no server, then against the lab's running ones. */
  project: async () => {
    for (const on of [false, true]) {
      start()
      for (const s of SIDES) { for (const d of ['one', 'two', 'three/inner/.git', 'ends ', 'extra', 'other']) fs.mkdirSync(`${root(s)}/work/${d}`, { recursive: true }); fs.symlinkSync(`${root(s)}/work/one`, `${root(s)}/work/link`); fs.writeFileSync(`${root(s)}/work/file`, '') }
      const opt = on ? { ...live, note: 'running' } : {}
      const go = (...c) => compare(['project', ...c], opt)
      for (const c of [['add', '/nope/x'], ['add', ''], ['add', './file'], ['add', './ends '], ['add', './one', '--title', '  '], ['add', './one', '--track', ''], ['add', './one'], ['add', './one'], ['add', 'one/'], ['add', './two', '--title', 'Second', '--track', './extra', '--track', './extra/'], ['add', './three'], ['add', './other', '--track', './other'], ['add', './other', '--track', './file'],
        ['rename', './one', ' First '], ['rename', './link', 'Linked'], ['rename', './one', 'Linked'], ['rename', './one', ''], ['rename', 'nope', 'x'], ['rename', '', 'x'], ['remove', './nope'], ['remove', '  '], ['remove', './two'], ['remove', './one', '--force'], ['remove', './three/'], ['add', './one']]) await go(...c)
      await go('remove', './one')
    }
  },
  /** Both programs ask the original's running server, each about its own project and threads. */
  thread: async () => {
    start()
    for (const c of [['list'], ['show', 'x'], ['send', 'x', 'hello'], ['start', '.', 'hello']]) await compare(['thread', ...c])
    const at = { orig: live.orig, blood: live.orig, note: 'running' }
    for (const s of SIDES) {
      const d = `${root(s)}/work`, git = (...a) => execFileSync('git', ['-C', `${d}/repo`, '-c', 'user.name=lab', '-c', 'user.email=lab@example.invalid', ...a], { stdio: 'ignore' })
      for (const n of ['repo/src', 'plain', 'tracked', 'twice', 'a', 'b']) fs.mkdirSync(`${d}/${n}`, { recursive: true })
      git('init', '-b', 'main'); fs.writeFileSync(`${d}/repo/src/a.ts`, 'export const a = 1;\n'); git('add', '.'); git('commit', '-m', 'one'); git('worktree', 'add', `${d}/side`)
      fs.symlinkSync(`${d}/repo`, `${d}/link`)
      for (const [n, ...t] of [['repo'], ['a', '--track', './tracked', '--track', './twice'], ['b', '--track', './twice']]) { await run(s, ['project', 'remove', `./${n}`, '--force'], live.orig); const r = await run(s, ['project', 'add', `./${n}`, '--title', n, ...t.flatMap((x) => x)], live.orig); if (r.code) throw new Error(r.err) }
    }
    both('work/schema.json', '{"type":"object","properties":{"a":{"type":"string"}}}'); both('work/list.json', '[1]'); both('work/message', 'hello from a file\nmore')
    const ids = { orig: {}, blood: {} }
    const go = async (args, opt = {}) => compare(['thread', ...args], { ...at, ...opt, orig: { ...live.orig, swap: ids.orig }, blood: { ...live.orig, swap: ids.blood } })
    const M = ['--provider', 'claudeAgent', '--model', 'claude-opus-5']
    /** Starts a thread and remembers its id as NAME. */
    const made = async (name, args) => {
      const r = await Promise.all(SIDES.map((s) => run(s, ['thread', 'start', './repo', ...args, ...(args.includes('--model') ? [] : M), '--json'], { ...live.orig, raw: true })))
      SIDES.forEach((s, i) => { ids[s][name] = JSON.parse(r[i].out).threadId })
    }
    for (const c of [[], ['--project', './repo'], ['--project', './repo/src/deep/er'], ['--project', './side/src'], ['--project', './link'], ['--project', './tracked/x'], ['--project', './twice'], ['--project', './plain'], ['--project', './nope'], ['--project', '/'], ['--project', '00000000-0000-4000-8000-000000000000'], ['--project', ''], ['--project', './repo/src/a.ts'], ['--project', './repo/src/a.ts/x'], ['--project', './repo', '--json']]) await go(['list', ...c])
    for (const c of [['', 'hi'], ['./repo', ''], ['./repo', '  '], ['./nope', 'hi'], ['./repo', 'hi', '--branch', 'x'], ['./repo', 'hi', '--provider', 'claudeAgent'], ['./repo', 'hi', '--model', 'x'], ['./repo', 'hi', '--option', 'a=b'], ['./repo', 'hi', '--provider', 'nope', '--model', 'x'], ['./repo', 'hi', '--provider', 'claudeAgent', '--model', 'nope'],
      ...['a', '=b', 'a=', ' = '].map((o) => ['./repo', 'hi', ...M, '--option', o]), ['./repo', 'hi', ...M, '--option', 'effort=high', '--option', 'effort=low'], ['./repo', 'hi', ...M, '--option', 'effort=nope'],
      ['./repo', 'hi', '--title', '  '], ['./repo', 'hi', '--output-schema', './list.json'], ['./repo', 'hi', '--output-schema', './gone.json'], ['./repo', 'hi', '--worktree', 'nope'], ['./repo', 'hi', '--output-schema', '-']]) await go(['start', ...c])
    await go(['start', './repo', 'hello', '--wait', ...M]); await go(['start', './repo', 'hello', ...M, '--wait', '--json', '--title', 'Mine'])
    await go(['start', './repo', '-', ...M, '--wait'], { input: 'hello from standard input\nand more' }); await go(['start', './repo', '-', ...M], { input: ' \n' })
    await go(['start', './repo', 'fail', ...M, '--wait']); await go(['start', './repo', 'fail', ...M, '--wait', '--json']); await go(['start', './repo', 'ask', ...M, '--wait'], { ms: 60000 }); await go(['start', './repo', 'background', ...M, '--wait', '--json'], { ms: 90000 })
    await go(['start', './repo', 'hello', ...M, '--worktree', 'main', '--branch', 'cli-side', '--wait']); await go(['start', './repo', 'hello', ...M, '--generate-title', '--wait']); await go(['start', './repo', '/compact', ...M, '--wait'])
    await go(['start', './repo', 'shape', ...M, '--output-schema', './schema.json', '--wait', '--json'], { ms: 60000 })
    await go(['start', './repo', `hello ${'word '.repeat(40)}`, ...M]); await go(['start', './repo', 'hello', ...M, '--json'])
    await made('$T', ['hello', '--title', 'Talk', '--wait']); await made('$Q', ['ask', '--title', 'Asks', ...M, '--option', 'effort=high']); await made('$F', ['fail', '--title', 'Fails', '--wait'])
    await new Promise((r) => setTimeout(r, 3000))
    for (const c of [['$T'], ['$T', '--json'], ['$T', '--messages', '1'], ['$T', '--messages', '0'], ['$T', '--messages', '-1'], ['$T', '--messages', '101'], ['$Q'], ['$Q', '--json'], ['$F'], ['$F', '--json'], ['nope'], [''], [' $T ']]) await go(['show', ...c])
    for (const c of [['$T'], ['$T', '--json'], ['$Q'], ['nope'], ['$T', '--option', 'effort=low'], ['$T', ...M, '--option', 'effort=low'], ['$T', ...M, '--option', 'fast=true', '--json'], ['$T', '--provider', 'codex', '--model', 'gpt-5']]) await go(['configure', ...c])
    await go(['send', '$Q', 'B', '--wait'], { ms: 60000 })
    await made('$Q', ['ask', '--title', 'Asks']); await new Promise((r) => setTimeout(r, 3000)); await go(['send', '$Q', ' A ', '--json'])
    for (const c of [['$T', 'think', '--wait'], ['$T', 'hello', '--wait', '--json'], ['$T', 'fail', '--wait'], ['$T', ''], ['nope', 'hello'], ['$T', 'hello', '--output-schema', './list.json'], ['$T', 'slow'], ['$T', 'hello'], ['$T', 'hello', '--json']]) await go(['send', ...c])
    await new Promise((r) => setTimeout(r, 10000)) // Until the slow turn is over: both ask one server, a moment apart.
    await go(['list', '--project', './repo']); await go(['list', '--project', './repo', '--json'])
    for (const s of SIDES) for (const n of ['repo', 'a', 'b']) await run(s, ['project', 'remove', `./${n}`, '--force'], live.orig)
  },
  workflow: async () => {
    start()
    for (const c of [['list'], ['show', 'x'], ['start', 'x', '--key', 'a'], ['start', 'x', '--key', ' '], ['start', 'x', '--key', 'a', '--input', '{'], ['signal', '1'], ['signal', 'x'], ['store', 'list'], ['store', 'set', 'a', 'b']]) await compare(['workflow', ...c])
    fs.mkdirSync(`${L}/orig/workflows`, { recursive: true })
    fs.writeFileSync(`${L}/orig/workflows/lab.ts`, `const { workflow, step, ask, wait, stop, title, skip, webhook } = T3;
export default [workflow("lab", { version: 1, payload: Schema.Struct({ name: Schema.String }), asks: { ship: "Ship it" } }, Effect.fn(function* (payload) {
  yield* title("Lab " + payload.name);
  if (payload.name === "skip") return yield* skip("not mine");
  yield* step("notes", { returns: Schema.String }, payload.name === "bad" ? Effect.fail(new Error("no notes")) : Effect.succeed("3 fixes"));
  const answer = yield* ask("ship", { title: "Ship " + payload.name + "?", choices: ["Ship", "Hold"], kind: "ship" });
  if (Option.isNone(answer) || answer.value.choice !== "Ship") return yield* stop("held back");
  return { shipped: payload.name };
}))];
`)
    const set = `${L}/orig/userdata/settings.json`; fs.writeFileSync(set, JSON.stringify({ ...JSON.parse(fs.existsSync(set) ? fs.readFileSync(set, 'utf8') : '{}'), workflowsEnabled: true }))
    await new Promise((r) => setTimeout(r, 6000))
    const at = { orig: live.orig, blood: live.orig, note: 'running' }, ids = { orig: { $K: `k${Date.now()}o` }, blood: { $K: `k${Date.now()}b` } }
    const go = async (args, opt = {}) => compare(['workflow', ...args], { ...at, ...opt, orig: { ...live.orig, swap: ids.orig }, blood: { ...live.orig, swap: ids.blood } })
    const made = async (name, who) => { for (const s of SIDES) { const r = await run(s, ['workflow', 'start', 'lab', '--input', `{"name":"${who}"}`, '--key', `${ids[s].$K}${name}`, '--json'], { ...live.orig, raw: true }); if (r.code) throw new Error(r.err); ids[s][name] = JSON.parse(r.out).run.runId } await new Promise((r) => setTimeout(r, 1500)) }
    for (const c of [['start', 'nope', '--key', '$K'], ['start', 'lab', '--key', '$K'], ['start', 'lab', '--key', ''], ['start', 'lab', '--key', 'x', '--input', '{'], ['start', 'lab'], ['start', 'lab', '--key', '$K1', '--input', '{"name":1}'], ['hooks'], ['hooks', '--json'], ['questions', '--kind', 'none'], ['questions', '--kind', 'none', '--json'],
      ['show', 'nope'], ['resume', 'nope'], ['cancel', 'nope'], ['store', 'list', '--json'], ['store', 'set', 'a.b', '{"x": 1.50}'], ['store', 'set', 'a.c', 'true'], ['store', 'list'], ['store', 'list', 'a.b'], ['store', 'list', 'a.', '--json'], ['store', 'set', 'a.d', '{'], ['store', 'set', '', '1'], ['store', 'delete', 'a.b'], ['store', 'delete', 'a.c'], ['store', 'delete', 'nope'], ['store', 'list']]) await go(c)
    await made('$R', 'one'); await made('$B', 'bad'); await made('$S', 'skip'); await made('$C', 'gone'); await made('$W', 'withdrawn')
    for (const c of [['show', '$R'], ['show', '$R', '--json'], ['show', '$B'], ['show', '$S'], ['show', '$S', '--json'], ['resume', '$R'], ['resume', '$R', '--json'], ['resume', '$B'], ['cancel', '$C', '--reason', 'enough'], ['cancel', '$C'], ['withdraw', '--run', '$W', '--wait', 'ship', '--reason', 'later'], ['withdraw', '--run', '$W', '--wait', 'nope', '--json'], ['withdraw', '--run', 'nope', '--wait', 'x'],
      ['list', '--status', 'nope'], ['list', '--limit', '0'], ['list', '--limit', '501'], ['list', '--before', 'nope'], ['list', '--tag', 'none', '--json'],
      ['signal', '{'], ['signal', '1'], ['signal', '1', '--run', 'x'], ['signal', '1', '--run', 'x', '--channel', 'y'], ['signal', '1', '--run', 'nope', '--wait', 'x'], ['signal', '{"choice":"Nope"}', '--run', '$R', '--wait', 'ship'], ['signal', '{"choice":"Ship"}', '--run', '$R', '--wait', 'ship', '--id', '$K'], ['signal', '{"choice":"Ship"}', '--run', '$R', '--wait', 'ship', '--id', '$K'], ['signal', '1', '--workflow', 'lab', '--channel', 'later'], ['show', '$R']]) await go(c)
    // Both programs list the same runs here, so the order and the pages show.
    const same = (args) => compare(['workflow', ...args], at)
    for (const c of [['list'], ['list', '--json'], ['list', '--limit', '2'], ['list', '--status', 'skipped'], ['list', '--status', 'completed', '--limit', '1', '--json'], ['questions'], ['questions', '--json'], ['questions', '--kind', 'ship']]) await same(c)
  },
  usage: async () => {
    start()
    for (const c of [['limits'], ['tokens'], ['cost'], ['tokens', '--since', '2026-02-02', '--until', '2026-01-01'], ['cost', '--since', '2026-02-30'], ['cost', '--until', 'x']]) await compare(['usage', ...c])
    const at = { orig: live.orig, blood: live.orig, note: 'running', fix: (s) => s.replace(/"(scanDurationMs)":[^,}]*/g, '"$1":0') }
    for (const c of [['limits'], ['tokens'], ['cost'], ['tokens', '--since', '2020-01-01'], ['cost', '--since', '2020-01-01', '--until', '2026-12-31'], ['cost', '--since', '2999-01-01']]) await compare(['usage', ...c], at)
  },
  policy: async () => {
    start()
    const doc = (o) => JSON.stringify({ schemaVersion: 1, organization: 'Lab <Corp> & "co"', ...o })
    both('work/one.json', doc({ limits: { telemetry: false, clients: ['desktop'], maxRuntimeMode: 'approval-required' }, settings: { defaultTheme: { locked: true, value: 'iris' }, automaticGitFetchInterval: { value: 60000, locked: false } }, supportUrl: ' https://help.invalid ' }))
    both('work/two.json', doc({})); both('work/three.json', doc({ settings: { defaultModelSelection: { value: null, locked: true } } })); both('work/four.json', doc({ settings: { defaultTheme: { value: 'iris', locked: true } } }))
    for (const c of [['show'], ['settings'], ['check'], ['check', './one.json'], ['check', './two.json'], ['check', './three.json'], ['check', './four.json'], ['check', '$ROOT/work/four.json'], ['check', './nope.json'], ['check', ''], ['templates', ''], ['templates', './out'], ['templates', '~/mine', '--policy', './four.json'], ['templates', './out', '--policy', './nope'], ['templates', './out', '--policy', './three.json']]) await compare(['policy', ...c])
    for (const f of ['windows/t3code.admx', 'windows/en-US/t3code.adml', 'macos/t3code.mobileconfig']) {
      const [x, y] = SIDES.map((s) => [read(s, `work/out/${f}`), read(s, `home/mine/${f}`)].map((t) => t?.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'UUID')).join('|'))
      if (x !== y) { process.exitCode = 1; console.log(`DIFF  ${f}\n${x}\n${y}`) } else console.log(`same  ${f} ${x.length}`)
    }
    await compare(['policy', 'show'], { ...live, note: 'running' })
  },
  feedback: async () => {
    start()
    const say = ['feedback', '--kind', 'bug', '--subject', 'cli', '--expected', 'a', '--actual', 'b']
    for (const c of [['feedback', 'list'], ['feedback', 'list', '--json'], ['feedback'], say]) await compare(c)
    both('base/userdata/settings.json', '{"agentFeedback":{"mode":"off"}}'); await compare(['feedback', 'list']); both('base/userdata/settings.json', '{')
    await compare(['feedback', 'list']); both('base/userdata/settings.json', '{"agentFeedback":{"mode":"always"}}')
    both('base/userdata/statev2.sqlite', ''); await compare(['feedback', 'list', '--json'])
    both('base/userdata/statev2.sqlite', 'this is not a database at all, only a line of text that is long enough to look like a header'.repeat(20)); await compare(['feedback', 'list'])
    for (const s of SIDES) { const f = `${root(s)}/base/userdata/statev2.sqlite`; fs.rmSync(f); execFileSync('/usr/bin/sqlite3', [f, FEEDBACK]) }
    await compare(['feedback', 'list']); await compare(['feedback', 'list', '--json'])
    const at = { orig: live.orig, blood: live.orig, note: 'running' }
    for (const c of [say, [...say, '--workaround', 'c'], ['feedback', '--kind', 'nope', ...say.slice(3)], ['feedback', '--kind', 'bug', '--subject', '', '--expected', 'a', '--actual', 'b'], ['feedback', 'list']]) await compare(c, at)
  },
  doctor: async () => {
    start()
    const db = (s, name = 'statev2.sqlite') => `${root(s)}/base/userdata/${name}`
    const sql = (text, name) => { for (const s of SIDES) execFileSync('/usr/bin/sqlite3', [db(s, name), text]) }
    /** A copy of the lab's own database, made the same way on both sides. */
    const copy = (text = '') => { for (const s of SIDES) for (const e of ['', '-wal', '-shm']) fs.rmSync(db(s) + e, { force: true }); for (const s of SIDES) { fs.mkdirSync(`${root(s)}/base/userdata`, { recursive: true }); execFileSync('/usr/bin/sqlite3', ['-readonly', `${L}/orig/userdata/statev2.sqlite`, `.backup ${db(s)}`]) } if (text) sql(text) }
    const fix = (s) => s.replace(/\[\d+:\d\d\] /g, '[M:SS] ').replace(/Done in \d+:\d\d: /, 'Done in M:SS: ')
    const go = (args = [], opt = {}) => compare(['doctor', ...args], { fix, ...opt })
    await go(['--dry-run', '--base-dir', '$ROOT/none']); left('none'); await go(); await go(['--fix'])
    copy(); await go(); await go(['--fix'])
    for (const t of ['{', '[1]', '{"defaultTheme":5}', '{"agentFeedback":{"mode":"zzz"}}', '{"agentFeedback":3}', '// fine\n{"defaultTheme":"iris",}']) { both('base/userdata/settings.json', t); await go(['--dry-run']) }
    gone('base/userdata/settings.json')
    copy('pragma journal_mode=delete; pragma auto_vacuum=0; vacuum; create table big (x); insert into big select randomblob(3000) from orchestration_events limit 900; drop table big')
    await go(['--dry-run', '--fix']); await go(); await go(['--fix']); await go()
    const legacy = (more = '') => { for (const s of SIDES) fs.rmSync(db(s, 'state.sqlite'), { force: true }); sql(`create table projection_projects (project_id text, deleted_at text); create table projection_threads (thread_id text, deleted_at text); insert into projection_projects values ('gone', '2026');${more}`, 'state.sqlite') }
    legacy(); await go(); legacy("insert into projection_threads values ('lost', null)"); await go(['--fix']); both('base/userdata/state.sqlite', 'no database'); await go()
    both('base/userdata/statev2.sqlite', 'no database either'); await go()
    // One of an older version is repaired as it stands: nothing is brought up to date.
    copy(); sql('delete from effect_sql_migrations where migration_id > 40; pragma auto_vacuum=0; vacuum'); gone('base/userdata/state.sqlite'); await go(['--fix']); for (const s of SIDES) console.log(`      ${s}: ${execFileSync('/usr/bin/sqlite3', [db(s), 'select max(migration_id) from effect_sql_migrations'])}`.trimEnd())
    // One of a newer version, or with another history, is left alone byte for byte.
    for (const t of ["insert into effect_sql_migrations (migration_id, name) values (900, 'Later')", "update effect_sql_migrations set name = 'Other' where migration_id = (select max(migration_id) from effect_sql_migrations)"]) {
      copy(`${t}; pragma auto_vacuum=0; vacuum`)
      const bytes = () => SIDES.map((s) => ['', '-wal'].map((e) => fs.existsSync(db(s) + e) ? fs.readFileSync(db(s) + e).toString('latin1') : '').join())
      const was = bytes(); await go(['--fix'], { note: t.slice(0, 6) }); bytes().forEach((b, i) => { if (b !== was[i]) console.log(`DIFF  ${SIDES[i]} wrote to a database it cannot know`) })
    }
    await go(['--fix'], { ...live.orig, note: 'running', fix: (s) => s.replace(/[\d.]+ MiB/g, 'SIZE') })
  },
  app: async () => {
    start()
    const net = await import('node:net'), { createHash } = await import('node:crypto')
    const seen = {}, stop = []
    const tmp = (s) => `/tmp/t3b-cli/app-${s}`
    const dir = (s) => `${tmp(s)}/t3code-${process.getuid()}`
    const env = (more = {}) => ({ orig: { env: { TMPDIR: `${tmp('orig')}/`, ...more } }, blood: { env: { TMPDIR: `${tmp('blood')}/`, ...more } } })
    for (const s of SIDES) fs.rmSync(tmp(s), { recursive: true, force: true })
    await compare(['app']); await compare(['app'], { env: { SSH_TTY: '/dev/ttys1' } })
    let mode = 0
    const answers = [
      (r) => ({ version: 1, requestId: r.requestId, ok: true, projectId: 'p', threadId: 't' }), (r) => ({ version: 1, requestId: r.requestId, ok: false, code: 'request-timeout', message: 'm' }),
      (r) => ({ version: 1, requestId: r.requestId, ok: false, code: 'nope', message: 'm' }), () => ({ version: 1, requestId: 'other', ok: true, projectId: 'p', threadId: 't' }), (r) => ({ version: 2, requestId: r.requestId, ok: true, projectId: 'p', threadId: 't' }), () => null, () => 'x'.repeat(70000)]
    for (const s of SIDES) {
      fs.mkdirSync(dir(s), { recursive: true, mode: 0o700 })
      const file = `${dir(s)}/${createHash('sha256').update(`${root(s)}/base/userdata`).digest('hex').slice(0, 24)}.sock`
      const server = net.createServer((c) => { c.on('error', () => {}); c.on('data', (d) => { seen[s] = d.toString(); const r = JSON.parse(seen[s]); const a = answers[mode](r); if (a) c.write(`${typeof a === 'string' ? a : JSON.stringify(a)}\n`); else c.end() }) })
      await new Promise((ok) => server.listen(file, ok)); stop.push(server)
    }
    for (const [i, args] of [[0, []], [0, ['./sub/..']], [0, ['~/x']], [1, []], [2, []], [3, []], [4, []], [5, []], [6, []]]) {
      mode = i; await compare(['app', ...args], { ...env(), note: `answer ${i}` })
      const [x, y] = SIDES.map((s) => (seen[s] ?? '').replaceAll(root(s), 'ROOT').replace(/[0-9a-f-]{36}/, 'UUID'))
      if (x !== y || !x) console.log(`DIFF  the request\n${x}\n${y}`)
    }
    for (const s of SIDES) fs.chmodSync(dir(s), 0o755)
    await compare(['app'], { ...env(), note: 'an open folder' })
    for (const s of stop) s.close()
    for (const s of SIDES) fs.rmSync(tmp(s), { recursive: true, force: true })
  },
  token: async () => {
    const sock = `/tmp/t3b-cli/token.sock`, key = 'ab'.repeat(32), asked = []; let reply = () => {}
    fs.mkdirSync('/tmp/t3b-cli', { recursive: true }); fs.rmSync(sock, { force: true })
    const net = await import('node:net'), s = net.createServer((c) => { let t = ''; c.on('error', () => {}); c.on('data', (d) => { t += d; if (t.includes('\n')) { asked.push(t); reply(c) } }) })
    await new Promise((ok) => s.listen(sock, ok))
    const ways = { good: (c) => c.end('{"token":"abc.def"}\n'), 'stays open': (c) => c.write('{"token":"abc.def"}\n'), 'in pieces': (c) => { c.write('{"tok'); setTimeout(() => c.write('en":"x"}\n'), 100) }, 'no newline': (c) => c.end('{"token":"abc"}'), 'another field': (c) => c.end('{"token":"abc","x":1}\n'),
      'two lines': (c) => c.end('{"token":"abc"}\n{"token":"def"}\n'), 'an error': (c) => c.end('{"error":"x"}\n'), 'empty token': (c) => c.end('{"token":""}\n'), 'a number': (c) => c.end('{"token":5}\n'), 'spaces': (c) => c.end('{"token":" a b "}\n'), 'not JSON': (c) => c.end('nope\n'), closes: (c) => c.end(), 'too long': (c) => c.end(`{"token":"${'x'.repeat(100000)}"}\n`) }
    for (const [note, f] of Object.entries(ways)) { reply = f; await compare(['__managed-chatgpt-token', sock, 'codex', 'env-1', key], { note }) }
    if (new Set(asked).size !== 1) console.log('DIFF  requests', [...new Set(asked)])
    const n = asked.length
    for (const c of [[], [sock], [sock, 'codex', 'env-1'], [sock, 'codex', 'env-1', 'ab'], [sock, 'codex', 'env-1', key.toUpperCase()], [sock, '', 'env-1', key], [sock, 'codex', '', key], [sock, 'codex', 'env-1', key, 'more'], ['/tmp/t3b-cli/none.sock', 'codex', 'env-1', key]]) await compare(['__managed-chatgpt-token', ...c])
    if (asked.length !== n) console.log('DIFF  asked with wrong arguments', asked.slice(n))
    s.close(); fs.rmSync(sock, { force: true })
  },
  browser: async () => {
    start()
    const calls = async (what) => { await new Promise((ok) => setTimeout(ok, 400)); const [x, y] = SIDES.map((s) => read(s, 'calls')); if (x !== y) console.log(`DIFF  calls after ${what}\n${x}\n${y}`); gone('calls') }
    for (const c of [['setup'], ['open', 'https://page.invalid/a?b=1&c'], ['open', ''], ['open', 'nope']]) { await compare(['browser', ...c]); await calls(c) }
    await compare(['browser', 'open', 'https://page.invalid'], { env: { T3CODE_THREAD_ID: 'nope' } })
    await compare(['browser', 'open', 'https://page.invalid'], { env: { PATH: '/usr/sbin' } })
    await calls('no thread')
    const at = { orig: live.orig, blood: live.orig, note: 'running' }
    for (const t of ['nope', ' ', '']) await compare(['browser', 'open', 'https://page.invalid'], { ...at, env: { T3CODE_THREAD_ID: t } })
    await compare(['browser', 'open', `https://page.invalid/${'x'.repeat(2100)}`], { ...at, env: { T3CODE_THREAD_ID: 'nope' } })
    await calls('running')
    for (const c of [[], ['--json'], ['--base-dir', '$ROOT/none']]) { await compare(['mcp', 'url', ...c]); await compare(['mcp', 'url', ...c], { ...live, note: 'running' }) }
    const net = await import('node:http')
    const http = net.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(q.url.startsWith('/.well') ? about : '{}') })
    const about = JSON.stringify(await (await fetch(`${JSON.parse(fs.readFileSync(`${L}/orig/userdata/server-runtime.json`)).origin}/.well-known/t3/environment`)).json())
    await new Promise((ok) => http.listen(0, '127.0.0.1', ok))
    const port = http.address().port
    const record = (o) => both('base/userdata/server-runtime.json', JSON.stringify({ version: 1, pid: process.pid, port, origin: `http://127.0.0.1:${port}`, startedAt: '2026-01-01T00:00:00.000Z', ...o }))
    const go = (note) => compare(['mcp', 'url', '--json'], { note })
    record({}); await go('a made-up server'); record({ pid: 999999 }); await go('a dead one'); record({ port: 1, origin: 'http://127.0.0.1:1' }); await go('nobody there')
    const tunnel = { hostname: 'lab.tunnel.invalid', pid: process.pid, unreachable: false }
    record({ connectTunnel: { ...tunnel, unreachable: undefined } }); await go('half a tunnel'); record({ connectTunnel: tunnel }); await go('a tunnel without a link')
    for (const n of ['cloud-linked-user-id', 'cloud-endpoint-runtime-config']) both(`base/userdata/secrets/${n}.bin`, 'x')
    await go('a tunnel'); record({ connectTunnel: { ...tunnel, unreachable: true } }); await go('an unreachable tunnel')
    record({ connectTunnel: { ...tunnel, pid: 999999 } }); await go('a dead tunnel'); record({ connectTunnel: tunnel }); both('base/userdata/secrets/cloud-link-revoked.bin', 'x'); await go('a revoked link')
    http.close()
  },
  triage: async () => {
    start()
    const agent = (name, code = 0) => { for (const s of SIDES) { fs.writeFileSync(`${root(s)}/bin/${name}`, `#!/bin/sh\necho "${name} in $(pwd)"\nfor a in "$@"; do echo "[$a]"; done\ncat\nexit ${code}\n`); fs.chmodSync(`${root(s)}/bin/${name}`, 0o755) } }
    const fix = (s) => s.replace(/triage\/[\dTZ-]+/g, 'triage/WHEN').replace(/^claude in .*\/triage/gm, 'claude in triage')
    const go = (args = [], opt = {}) => compare(['triage', ...args], { fix, input: 'typed\n', ...opt })
    await go(); await go(['--agent', 'codex']); await go(['--agent', 'nope']); agent('claude'); await go(); await go(['--model', 'm x', '--agent', 'claude'])
    await go(['--agent', 'antigravity']); agent('agy', 3); await go(); await go(['--agent', 'antigravity', '--model', 'g']); await go(['--agent', 'antigravity'], { env: { GEMINI_HOME: ' /g ' } })
    const server = () => { const [x, y] = SIDES.map((s) => { const d = `${root(s)}/base/userdata/triage`; const l = fs.readdirSync(d).sort(); return /^- Server process.*$/m.exec(fs.readFileSync(`${d}/${l[l.length - 1]}/context.md`, 'utf8'))?.[0] }); if (x !== y || !x) console.log(`DIFF  the server's words\n${x}\n${y}`) }
    server()
    for (const o of [{ pid: process.pid, serverVersion: '1.2.3' }, { pid: 999999 }]) { both('base/userdata/server-runtime.json', JSON.stringify({ version: 1, port: 5, origin: 'http://127.0.0.1:5', startedAt: '2026-01-01T00:00:00.000Z', ...o })); await go(); server() }
  },
  // Needs the cloud part's modules. The stand-in launchctl keeps whether the service is loaded in $ROOT/loaded.
  service: async () => {
    serviced()
    for (const c of ['service status', 'service install', 'service install', 'service status', 'service update', 'service restart', 'service protect', 'service protect --undo', 'service uninstall', 'service uninstall', 'service restart']) await compare(words(c))
    await compare(['service', 'update']); 
    await compare(['service', 'install', '--base-dir', '$ROOT/other']); await compare(['service', 'status', '--base-dir', '$ROOT/other']); await compare(['service', 'uninstall', '--base-dir', '$ROOT/other'])
    both('base/runtime/service-state.json', JSON.stringify({ protocol: 4, activeVersion: '99.0.0' }))
    for (const c of ['service status', 'service install', 'service update', 'status', 'up --yes', 'up --no-lan', 'service install --allow-downgrade', 'service uninstall']) await compare(words(c))
    both('base/service.env', 'T3CODE_LAN=true\n'); both('fail-bootstrap', '')
    for (const c of ['service install', 'up --lan', 'up --no-lan']) await compare(words(c))
    left('base/service.env')
  },
  up: async () => {
    serviced()
    for (const c of ['status', 'status --json', 'up', 'up --no-connect --no-lan', 'up --lan --no-connect', 'status', 'status --json', 'up --lan', 'up', 'up --no-lan', 'status', 'up --lan', 'up --yes --lan', 'up --lan=nope', 'connect --json', 'connect --yes']) await compare(words(c))
    left('base/service.env')
    for (const env of ['T3CODE_HOST=0.0.0.0\n', 'T3CODE_LAN=maybe\n', 'T3CODE_LAN=no\nT3CODE_HOST=::1\n', '# nothing\n']) { both('base/service.env', env); await compare(['status'], { note: env.trim() }); await compare(['status', '--json'], { note: env.trim() }); await compare(['up', '--no-lan'], { note: env.trim() }) }
    await compare(['status', '--base-dir', '$ROOT/other']); await compare(['status', '--json', '--base-dir', '$ROOT/other']); await compare(['up', '--yes', '--base-dir', '$ROOT/other'])
    gone('loaded'); await compare(['status']); await compare(['up', '--yes', '--no-connect']); await compare(['status', '--base-dir', './rel x'])
    both('fail-bootstrap', ''); gone('loaded'); await compare(['up', '--lan'], { env: { T3CODE_HOST: '127.0.0.1' } }); await compare(['service', 'status']); },
  // Needs the cloud part's modules and its made-up relay (harness/net/relay.mjs) in the lab's internet.
  connect: async () => {
    serviced()
    const go = (c, o) => compare(words(c), { ...o, fix: (t) => t.replace(/\b[0-9A-Z]{4}-[0-9A-Z]{4}\b/g, 'WORD-WORD').replace(/(cause: '[^\n]*?\.)(\\n' \+\n[\s\S]*?|')\n\}/g, "$1'\n}") }), secret = (name, text) => both(`base/userdata/secrets/${name}.bin`, text), found = 'cloudflared version 2026.10.4 (built 2026-10-20-1200 UTC)\n'
    const token = (ms) => secret('cloud-cli-oauth-token', JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresAtEpochMs: Date.now() + ms, identity: 'me@example.com' }))
    gone('bin/cloudflared')
    for (const c of ['connect status', 'connect status --json', 'connect publish', 'connect status', 'connect publish --disable', 'connect link', 'connect link --publish-only', 'connect status', 'connect status --json', 'connect publish', 'connect link --publish-only', 'connect publish --disable', 'connect status', 'connect login', 'connect publish', 'connect status', 'connect unlink', 'connect logout', 'connect logout', 'connect status --json']) await go(c)
    both('bin/cloudflared', '#!/bin/sh\ncat "$(dirname "$0")/../answers/cloudflared"\n', 0o755); both('answers/cloudflared', found)
    for (const c of ['connect login --headless', 'connect link --headless', 'connect link', 'connect status', 'connect status --json', 'connect publish', 'status', 'up --no-connect --no-lan', 'connect status']) await go(c)
    token(9e8); await go('connect login', { note: 'signed in' }); token(-5); await go('connect login', { note: 'refreshed' }); secret('cloud-cli-oauth-token', '{'); await go('connect login', { note: 'broken token' }); secret('cloud-cli-oauth-token', '{'); await go('connect unlink', { note: 'broken token' }); await go('connect status', { note: 'broken token' })
    token(9e8); secret('cloud-linked-user-id', 'user_lab'); secret('cloud-relay-url', 'https://relay.t3.codes'); secret('cloud-link-revoked', 'true'); secret('cloud-relay-environment-credential', 'c')
    for (const c of ['connect status', 'status', 'connect link', 'connect status', 'connect unlink', 'connect status']) await go(c, { note: 'revoked' })
    token(9e8); await go('connect logout', { note: 'signed in' })
    for (const f of ['answers/cloudflared']) both(f, 'cloudflared version 2020.1.1 (built)\n'); await go('connect status', { note: 'old client' })
    both('answers/cloudflared', found)
    for (const c of ['connect request status', 'connect request cancel', 'connect request cancel --json', 'connect --for me', 'connect --for a@b', 'connect --for you@example.com', 'connect request status', 'connect request status --json', 'connect --for you@example.com --json', 'connect request cancel', 'connect request cancel --json', 'connect request status', 'connect request status --json']) await go(c)
    for (const status of ['pending', 'approved', 'linked', 'rejected', 'cancelled', 'expired', 'failed']) for (const lastError of [null, 'Why.']) {
      secret('cloud-host-request', JSON.stringify({ requestId: 'hr_1', relayUrl: 'https://relay.t3.codes', hostKeyThumbprint: 'abc', maskedAddress: 'y***@example.com', status, expiresAt: '2099-01-01T00:00:00.000Z', lastError }))
      await go('connect request status', { note: `${status} ${lastError}` })
    }
    secret('cloud-host-request', JSON.stringify({ requestId: 'hr_1', relayUrl: 'https://relay.t3.codes', hostKeyThumbprint: 'abc', maskedAddress: 'y***@example.com', status: 'pending', expiresAt: '2020-01-01T00:00:00.000Z', lastError: 'x' })); await go('connect request status', { note: 'late' })
    secret('cloud-linked-user-id', 'user_lab'); await go('connect --for you@example.com', { note: 'linked' }); await go('connect --for you@example.com --json', { note: 'linked' })
    gone('base/userdata/secrets'); await go('connect --headless', { ms: 100000, note: 'no server answers' }); await go('connect status')
  },
  helper: async () => {
    start(); both('work/x', '1')
    const h = '__ssh-helper'
    for (const a of [['pick-port', '$ROOT/port', '45871', '5'], ['pick-port', '$ROOT/port', '45871', '5'], ['pick-port', '$ROOT/no/port', '0', '5'], ['pick-port'], ['wait-ready', '9', '300', '100'], ['wait-ready', 'x', '1', '1'], ['runtime-port', '$ROOT/none.json'], ['update-remaining', '$BASE'], ['home-owned', '$BASE'], ['owner-elsewhere', '$BASE'], ['keep-server', '$BASE'], []]) await compare([h, ...a], { orig: { swap: { 45871: '45871' } }, blood: { swap: { 45871: '46871' } }, fix: (t) => t.replace(/46(8\d\d)/g, '45$1') })
    both('rt.json', JSON.stringify({ version: 1, pid: process.pid, port: 4444, origin: 'http://127.0.0.1:4444', startedAt: '2026-01-01T00:00:00.000Z' })); await compare([h, 'runtime-port', '$ROOT/rt.json'])
    for (const a of [[], ['$ROOT/none.sqlite'], ['--version'], ['$ROOT/work/x']]) await compare(['__service-preflight', ...a])
  },
  // Releases come from harness/net/cli-releases.mjs. `t3 update` runs as the standalone program where launchers matter.
  update: async () => {
    serviced()
    const env = { T3CODE_RELEASE_BASE_URL: 'https://releases.invalid' }, go = (c, o = {}) => compare(words(c), { ...o, env: { ...env, ...o.env } })
    const seen = () => { left('base/runtime/launchers'); left('base/runtime/service-state.json'); left('base/runtime/launcher/.install-complete'); for (const s of ['orig', 'blood']) if (fs.existsSync(`${root(s)}/base/runtime/versions`)) console.log(`      ${s}: ${fs.readdirSync(`${root(s)}/base/runtime/versions`).sort().join(' ')}`) }
    for (const c of ['nope', '1.2', VERSION, `${VERSION} --yes`, '0.0.1', '1.0.0-preview.20270101.1', '--channel nope']) await go(`update ${c}`)
    for (const v of [1, 2, 3, 4, 5, 6, 7, 8]) await go(`update 9.0.${v}`)
    seen(); await go('update 9.0.0'); await go('update 9.0.0', { note: 'again' }); await go('update 9.0.0 --github-token x', { note: 'mirror wins' }); seen()
    for (const c of ['update', 'update --channel stable', 'update --channel preview', 'update --channel preview --allow-downgrade --yes', 'update 9.0.9 --yes']) await go(c, { note: 'listed' })
    // The published releases are the original program: this build refuses them, asks nobody and changes nothing. (The original's side is not run.)
    const asked = () => { try { return fs.readFileSync(`${L}/net.blood.jsonl`, 'utf8').length } catch { return 0 } }, there = () => fs.readdirSync(`${root('blood')}/base`, { recursive: true }).sort().join('\n')
    for (const c of ['update', 'update --channel preview --allow-downgrade --yes', 'update 9.0.9 --yes', 'update --github-token good']) {
      const was = [asked(), there()], r = await run('blood', words(c)); const ok = r.code === 1 && /not updated with `t3 update`.*Nothing was changed\./.test(r.err) && asked() === was[0] && there() === was[1]
      if (!ok) process.exitCode = 1; console.log(`${ok ? 'same ' : 'DIFF '} t3 ${c} is refused${ok ? '' : `: ${JSON.stringify(r)}`}`)
    }
    seen()
    // The service.
    serviced(); await compare(['service', 'install'])
    for (const c of ['update 9.0.0', 'service status', 'update 9.0.0', 'update 9.0.0 --yes', 'service status', 'update 9.0.0 --yes', 'update 9.1.0-nightly.20270101.1 --yes', 'update 9.0.0', 'update 9.0.0 --allow-downgrade --yes', `update ${VERSION}`, `update ${VERSION} --allow-downgrade`, 'status']) await go(c, { note: 'service' })
    seen(); both('fail-bootstrap', ''); await go('update 9.1.0 --yes', { note: 'service does not start' }); gone('fail-bootstrap')
    both('base/runtime/service-state.json', JSON.stringify({ protocol: 4, activeVersion: '9.0.0', update: { id: 'a', fromVersion: '9.0.0', targetVersion: '9.5.0', dbPath: '/x', status: 'pending' } })); await go('update 9.2.0 --yes', { note: 'update under way' })
    // The launcher.
    serviced()
    const exe = `$ROOT/base/runtime/versions/${VERSION}/t3`, f = exe.replace('$ROOT', root('blood')), old = (v, h) => { for (const s of ['orig', 'blood']) { const d = `${root(s)}/base/runtime/versions/${v}`, t = Date.now() / 1000 - h * 3600; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(`${d}/t3`, '#!/bin/sh\n', { mode: 0o755 }); fs.writeFileSync(`${d}/.install-complete`, `${v}\n`); fs.utimesSync(`${d}/.install-complete`, t, t) } }
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(new URL('../build/t3b', import.meta.url), f, fs.constants.COPYFILE_FICLONE); fs.rmSync(`${root('blood')}/bin/t3`)
    const PATH = '$ROOT/home/.local/bin:$ROOT/bin:/usr/bin:/bin:/usr/sbin'
    await compare(['install'], { exe }); for (const v of ['1.0.0', '2.0.0', '3.0.0']) old(v, 5); old('4.0.0', 0); old('.staging-x', 5); old('odd', 5); both('kept/t3', `#!/bin/sh\nexec '$ROOT/base/runtime/versions/2.0.0/t3' "$@"\n`.replaceAll('$ROOT', 'X'), 0o755)
    for (const s of ['orig', 'blood']) { fs.writeFileSync(`${root(s)}/kept/t3`, `#!/bin/sh\nexec '${root(s)}/base/runtime/versions/2.0.0/t3' "$@"\n`); fs.appendFileSync(`${root(s)}/base/runtime/launchers`, `${root(s)}/kept/t3\n`) }
    await go('update 9.0.0', { exe, env: { PATH }, note: 'launcher' }); left('home/.local/bin/t3'); seen()
  },
  install: async () => {
    serviced()
    await compare(['install']); await compare(['install', 'x'])
    const exe = `$ROOT/base/runtime/versions/${VERSION}/t3`, launcher = 'home/.local/bin/t3'
    const lay = () => { serviced(); const f = exe.replace('$ROOT', root('blood')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(new URL('../build/t3b', import.meta.url), f, fs.constants.COPYFILE_FICLONE); fs.rmSync(`${root('blood')}/bin/t3`) }
    lay()
    const go = (c, o = {}) => compare(words(c), { exe, ...o }), PATH = '$ROOT/home/.local/bin:$ROOT/bin:/usr/bin:/bin'
    await go('install'); left(launcher); left('base/runtime/launchers'); await go('install', { note: 'again' }); left('base/runtime/launchers')
    await go('install', { note: 'on PATH', env: { PATH } }); await go('up', { note: 'on PATH', env: { PATH } }); await go('status', { note: 'on PATH', env: { PATH } }); await go('status', { note: 'relative PATH', env: { PATH: `${PATH}:.` } }); await go('status')
    for (const sh of ['/bin/bash', '/usr/bin/fish', '/bin/tcsh', '']) await go('install', { note: `shell ${sh}`, env: { SHELL: sh } })
    both('bin/t3', '#!/bin/sh\n', 0o755); await go('install', { note: 'another t3 first', env: { PATH: '$ROOT/bin:$ROOT/home/.local/bin:/usr/bin:/bin' } })
    await go('install', { note: 'other folder', env: { T3CODE_INSTALL_BIN_DIR: '$ROOT/b in' } }); left('b in/t3'); left('base/runtime/launchers')
    both(launcher, '#!/bin/sh\necho mine\n', 0o755); await go('install', { note: 'taken' }); left(launcher)
    await go('uninstall'); await go('uninstall --yes', { env: { PATH } }); left(launcher); left('b in/t3'); await compare(words('uninstall --yes'), { note: 'nothing left', orig: { exe: '$ROOT/base/x/t3' } })
    lay(); await go('install'); await go('service install'); await go('uninstall --yes', { as: `$ROOT/${launcher}` }); left(launcher)
    lay(); await go('service install'); await go('uninstall --yes --base-dir $ROOT/other'); gone('base'); await compare(words('uninstall --yes --base-dir $ROOT/other'), { note: 'gone', orig: { exe: '$ROOT/x/t3' } })
  },
  // Settings from the environment, log levels, odd folders and links.
  odd: async () => {
    start()
    for (const l of ['none', 'error', 'info']) for (const c of ['theme show', 'project add /nope', 'auth pairing list']) await compare([...words(c), '--log-level', l])
    for (const env of [{ T3CODE_LOG_LEVEL: 'None' }, { T3CODE_LOG_LEVEL: 'bogus' }, { T3CODE_PORT: 'x' }, { T3CODE_MODE: 'cloud' }, { T3CODE_LAN: 'maybe' }, { VITE_DEV_SERVER_URL: 'nope' }, { T3CODE_TAILSCALE_SERVE_PORT: '99999' }, { T3CODE_TRACE_MAX_FILES: 'x' }, { T3CODE_TRACE_FILE: '' }])
      for (const c of ['auth pairing list', 'project add /nope', 'theme show', 'trace summary', 'thread list', 'up', 'serve --port x']) await compare(words(c), { env, note: JSON.stringify(env) })
    for (const c of [[' nope'], ['a\\b', '--port', '0'], ['x y'], [''], ['serve', '/etc/hosts/x'], ['serve', '/etc/hosts'], ['serve', '--base-dir', '/nope'], ['project', 'add', '.', '--base-dir', '/etc/hosts'], ['theme', 'clear', '--base-dir', '/nope/x']]) await compare(c, c[0] === '' ? { env: { T3CODE_PORT: 'x' } } : {})
    start()
    for (const s of SIDES) { const w = `${root(s)}/work`; fs.mkdirSync(`${w}/real/sub`, { recursive: true }); for (const [to, at] of [[`${w}/real`, 'link'], [`${w}/gone`, 'dangling'], ['/etc/hosts', 'file']]) fs.symlinkSync(to, `${w}/${at}`) }
    for (const c of ['add link', 'add real', 'add dangling', 'add file', 'add link/sub', 'remove link', 'remove real']) await compare(['project', ...words(c)])
    // Eight at once make the database: one adds the project, the rest say why not.
    start()
    const codes = await Promise.all(SIDES.map(async (s) => (await Promise.all(Array.from({ length: 8 }, () => run(s, ['project', 'add', '.'])))).map((r) => `${r.code}${/Error: /.test(r.err)}`).sort().join()))
    if (codes[0].replaceAll('78', '1') !== codes[1]) { process.exitCode = 1; console.log(`DIFF  eight at once ${codes}`) } else console.log('same  eight at once')
  },
  /** What `t3 project` sends to a running server, sent wrong. */
  mutate: async () => {
    const token = {}
    for (const s of SIDES) token[s] = JSON.parse((await run(s, ['auth', 'session', 'issue', '--json'], { ...live[s], raw: true })).out).token
    const id = `odd-${process.pid}`, icon = (projectIcon) => ({ type: 'project.update', projectId: id, projectIcon }), made = (o) => ({ type: 'project.create', projectId: id, title: 'Odd', workspaceRoot: L, ...o })
    for (const [i, b] of [made({ title: ' ' }), made({ title: 5 }), made({ workspaceRoot: '/nope/x' }), made({ scripts: [{}] }), made({}), icon({ kind: 'nope' }), icon({ kind: 'monogram', text: 'A!', color: 'red' }), icon(null), { type: 'project.nope' }, { type: 'project.delete', projectId: id, force: 'x' }, { type: 'project.delete', projectId: id }, 'x'.repeat(2 ** 20 + 1)].entries()) {
      const got = await Promise.all(SIDES.map(async (s) => { const r = await fetch(`${JSON.parse(fs.readFileSync(`${L}/${s}/userdata/server-runtime.json`, 'utf8')).origin}/api/projects/mutate`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token[s]}` }, body: JSON.stringify(typeof b === 'string' ? b : { commandId: `${id}-${i}`, ...b }) }); return `${r.status} ${(await r.text()).replace(/"traceId":"[^"]*"|\d{4}-\d\d-\d\dT[\d:.]+Z|"sequence":\d+/g, '')}` }))
      if (got[0] !== got[1]) { process.exitCode = 1; console.log(`DIFF  mutate ${i}\n    orig:  ${got[0].slice(0, 500)}\n    blood: ${got[1].slice(0, 500)}`) } else console.log(`same  mutate ${i} ${got[0].slice(0, 60)}`)
    }
  },
  trace: async () => {
    start()
    await compare(['trace', 'summary'])
    const now = Date.now()
    both('base/userdata/logs/server.trace.ndjson', [span({}), span({ name: 'b', durationMs: 1234.5, exit: { _tag: 'Failure' } }), span({ name: 'b', durationMs: 999.6, endTimeUnixNano: '1790000090000000000', status: { code: '2' } }), 'nope', '', span({ name: 'c', exit: { _tag: 'Interrupted' } }), span({ name: 'c', attributes: { 'effect.fiber.interrupted': true } }), span({ exit: {} }), span({ endTimeUnixNano: 5 }), span({ name: 'now', endTimeUnixNano: `${now - 1000}000000`, durationMs: 60000 })].join('\n'))
    for (const s of SIDES) fs.writeFileSync(`${root(s)}/base/userdata/logs/server.trace.ndjson.2`, span({ name: 'Zeta', endTimeUnixNano: '1789999000000000000' }))
    for (const c of [[], ['--limit', '1'], ['--limit', '3'], ['--since', '1h'], ['--since', '1ms'], ['--since', '0ms'], ['--limit', '0'], ['--since', 'soon'], ['--base-dir', '$ROOT/none']]) await compare(['trace', 'summary', ...c])
    await compare(['trace', 'summary'], { env: { T3CODE_TRACE_FILE: '$ROOT/work' } })
    await compare(['trace', 'summary'], { env: { T3CODE_TRACE_MAX_FILES: '1' } })
  },
}
}
