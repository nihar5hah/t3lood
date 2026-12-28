// Runs the same command lines through the original `t3` and through this build and compares exit code,
// standard output and standard error.
//   node harness/cli-all.mjs LAB [help|wrong|stopped|running|...] [-v] [--only TEXT]
// `running` needs both of the lab's servers (harness/lab.sh LAB orig PORT, ... blood PORT).
// Everything runs with a made-up HOME and only stand-ins on PATH (see `stand_ins`).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const sh = fs.readFileSync(path.join(HERE, 'harness/lab.sh'), 'utf8')
const W = /^W=(.*)$/m.exec(sh)[1], NODE = /^NODE=(.*)$/m.exec(sh)[1]
const [lab, ...rest] = process.argv.slice(2)
const verbose = rest.includes('-v')
const only = rest.includes('--only') ? rest[rest.indexOf('--only') + 1] : ''
const groups = rest.filter((r, i) => !r.startsWith('-') && rest[i - 1] !== '--only')
const L = `${W}/run/labs/${lab}`
const ORIG = `${W}/ref/app/apps/server/dist/bin.mjs`, CLIENT = `${W}/ref/app/apps/server/dist/client`
const S = `${L}/cli`

const script = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); fs.chmodSync(file, 0o755) }
/** Programs that would change this machine: each only writes down how it was called, and answers from a file. */
export const stand_ins = (bin) => {
  for (const name of ['launchctl', 'npm', 'npx', 'brew', 'pnpm', 'bun', 'yarn', 'systemctl', 'loginctl', 'osascript', 'open', 'defaults', 'curl', 'cloudflared', 'pkill', 'tailscale'])
    script(`${bin}/${name}`, `#!/bin/sh\nd=$(dirname "$0")\necho "${name} $*" >> "$d/../calls"\nk=$(printf %s "${name} $*" | tr -c 'a-zA-Z0-9' _)\nfor f in "$d/../answers/$k" "$d/../answers/${name}"; do [ -f "$f" ] && { cat "$f"; [ -f "$f.code" ] && exit $(cat "$f.code"); exit 0; }; done\n${name === 'tailscale' ? 'echo "failed to connect to local tailscaled" >&2; exit 1' : 'exit 0'}\n`)
  fs.mkdirSync(`${bin}/../answers`, { recursive: true }); fs.mkdirSync(`${bin}/../home`, { recursive: true })
  // A login shell puts the system's folders first again: the stand-ins must stay before the real `open` and the like.
  fs.writeFileSync(`${bin}/../home/.zprofile`, `export PATH="${bin}:$PATH"\n`)
}
export const root = (side) => `${S}/${side}`
export const fresh = (side) => {
  fs.rmSync(root(side), { recursive: true, force: true })
  fs.mkdirSync(`${root(side)}/home`, { recursive: true }); fs.mkdirSync(`${root(side)}/work`, { recursive: true })
  stand_ins(`${root(side)}/bin`)
  if (side === 'blood') fs.symlinkSync(`${HERE}/build/t3b`, `${root(side)}/bin/t3`)
}
export const run = (side, args, { base = `${root(side)}/base`, env = {}, input = '', swap = {}, raw = false, cwd = `${root(side)}/work`, ms = 40000, exe = '', as = '' } = {}) => new Promise((done) => {
  const all = args.map((a) => Object.entries(swap).reduce((t, [k, v]) => t.replaceAll(k, v), a.replaceAll('$ROOT', root(side)).replaceAll('$BASE', base)))
  // `exe`: runs as the standalone program there, started as `as`.
  exe = exe.replaceAll('$ROOT', root(side))
  const [cmd, argv] = side === 'orig' ? [NODE, [ORIG, ...all]] : [exe || `${HERE}/build/t3b`, all]
  const net = `${L}/net.${side}.port`
  const vars = { HOME: `${root(side)}/home`, USER: 'lab', SHELL: '/bin/zsh', PATH: `${root(side)}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: 'en_US.UTF-8', PWD: cwd, T3CODE_HOME: base, T3CODE_TELEMETRY_ENABLED: 'false', TMPDIR: '/tmp', ...(fs.existsSync(net) ? { T3_LAB_NET: fs.readFileSync(net, 'utf8').trim() } : {}), ...(side === 'orig' ? { NODE_OPTIONS: `--import=${HERE}/harness/net-hook.mjs${exe ? ` --import=${HERE}/harness/sea-hook.mjs` : ''}`, ...(exe ? { T3_SEA_EXE: exe } : {}) } : { T3CODE_CLIENT_DIR: CLIENT }), ...env }
  for (const k of Object.keys(vars)) if (vars[k] === null) delete vars[k]; else vars[k] = String(vars[k]).replaceAll('$ROOT', root(side))
  const c = spawn(cmd, argv, { cwd, ...(exe ? { argv0: as.replaceAll('$ROOT', root(side)) || exe } : {}), env: vars, stdio: ['pipe', 'pipe', 'pipe'] })
  let out = '', err = ''
  c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d))
  c.stdin.on('error', () => {}); c.stdin.end(input)
  const t = setTimeout(() => c.kill('SIGKILL'), ms)
  c.on('close', (code, sig) => { clearTimeout(t); done({ code: code ?? sig, out: raw ? out : mask(side, out), err: raw ? err : mask(side, err) }) })
})
const mask = (side, s) => s
  .replaceAll(root(side), 'ROOT').replaceAll(`${L}/${side}`, 'BASE').replaceAll(`${L}/orig`, 'BASE').replaceAll(`/private${root(side)}`, 'ROOT')
  .replaceAll(`${NODE} ${ORIG}`, 'T3').replaceAll(`npx t3`, 'npx t3').replaceAll(`${HERE}/build/t3b`, 'T3').replaceAll(ORIG, 'T3')
  .replace(/\[\d\d:\d\d:\d\d\.\d{3}\] (\w+) \(#\d+\)/g, '[TIME] $1 (#N)')
  // This build is its own release: the service gets a copy of the program that runs.
  .replace(/^  Using the downloaded release\.\.\.\n/gm, '')
  // Making or opening a database is told only by the original.
  .replace(/^\[TIME\] INFO \(#N\): (Running all migrations|Running database migrations|Migrations ran successfully)[^\n]*\n(  migrations: \[[\s\S]*?\n  \]\n\}\n)?/gm, '')
  .replace(/^    at .*\n/gm, '').replace(/^ *\[cause\]:[\s\S]*?(?=^\S|$(?![\s\S]))/gm, '').replace(/^\}\n/gm, (m, i, all) => (/ERROR \(#N\)[^\n]*\n(  at \[.*\n)?$/.test(all.slice(0, i)) ? '' : m))
  .replace(/(run-attempt%253A)[\w-]{16,24}/g, '$1ID').replace(/toolu_[0-9a-f]+/g, 'TOOLU').replace(/%3A(?=[0-9a-f]{8}-)/g, ':').replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, 'UUID')
  .replace(/\d{4}-\d\d-\d\dT\d\d[:-]\d\d[:-]\d\d([.-]\d{3})?Z/g, 'DATE')
  .replace(/(127\.0\.0\.1|localhost):\d{4,5}/g, '$1:PORT').replace(/%3A\d{5}/g, '%3APORT')
  .replace(/\b[A-HJ-NP-Z0-9]{12}\b/g, 'CODE').replace(/trace [0-9a-f]{32}/g, 'trace N').replace(/\b[0-9a-f]{32}\b/g, 'RUN').replace(/eyJ[\w-]+\.[\w-]+/g, 'TOKEN').replace(/\(pid \d+/g, '(pid N')
  .replace(/^(  [ █▀▄]{20,}|[ █▀▄]{25,})$/gm, 'QR')
let bad = 0, good = 0
export const compare = async (args, opt = {}) => {
  const label = `t3 ${args.join(' ')}${opt.note ? ` (${opt.note})` : ''}`
  if (only && !label.includes(only)) return
  const o = opt.orig ?? {}, b = opt.blood ?? {}
  const [x, y] = await Promise.all([run('orig', args, { ...opt, ...o }), run('blood', args, { ...opt, ...b })])
  const f = opt.fix ?? ((s) => s)
  const same = x.code === y.code && f(x.out) === f(y.out) && f(x.err) === f(y.err)
  if (same) { good++; if (verbose) console.log(`ok    ${label}  [${x.code}]`) }
  else {
    bad++; console.log(`DIFF  ${label}`)
    for (const k of ['code', 'out', 'err']) if (f(String(x[k])) !== f(String(y[k]))) console.log(`  ${k}:\n    orig:  ${JSON.stringify(f(String(x[k]))).slice(0, 1500)}\n    blood: ${JSON.stringify(f(String(y[k]))).slice(0, 1500)}`)
  }
  if (verbose && opt.show) console.log(x.out, x.err)
  return [x, y]
}
const pool = async (list, n) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await q.shift()() })) }

const table = fs.readFileSync(`${HERE}/src/cli_table.blood`, 'utf8')
const commands = [...table.matchAll(/^C\t([^\t]*)\t/gm)].map((m) => m[1])
const words = (s) => s === '' ? [] : s.split(' ')
const base = (side) => ({ base: `${L}/${side}` })
const live = { orig: base('orig'), blood: base('blood') }

const cases = {
  help: () => pool([...commands.map((c) => () => compare([...words(c), '--help'])), () => compare(['--version']), () => compare(['-h']), () => compare(['help']), () => compare(['help', 'theme', 'set']), ...['bash', 'zsh', 'fish', 'powershell'].map((s) => () => compare(['--completions', s])), ...['', 'theme', 'theme set', 'pair', 'auth pairing revoke'].map((c) => () => compare([...words(c), '--wizard']))], 6),
  wrong: () => pool([
    ...commands.filter((c) => c).map((c) => () => compare([...words(c), '--nope'])),
    ...['auth', 'theme', 'project', 'thread', 'workflow', 'service', 'environment', 'auth pairing', 'nope', 'theme nope', 'auth pairing create --ttl soon', 'auth pairing create --scope nope', 'pair --tailscale-serve-port 0', 'pair --ttl 5', 'serve --port 0', 'serve --port x', 'serve --mode cloud', 'serve --log-level loud', 'theme set', 'auth pairing revoke', 'auth session issue --ttl', 'serve --tailscale-serve-port 70000', 'serve --dev-url nope', 'policy show --json=maybe'].map((c) => () => compare(words(c))),
  ], 6),
}
export { cases, live, words, L, S, CLIENT, W, NODE, HERE, pool }
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const s of ['orig', 'blood']) fresh(s)
  const more = await import('./cli-cases.mjs')
  Object.assign(cases, more.default({ compare, fresh, root, pool, live, words, run, L }))
  for (const g of groups.length ? groups : Object.keys(cases)) { console.log(`-- ${g}`); await cases[g]() }
  console.log(`${good} same, ${bad} different`)
  process.exit(bad ? 1 : 0)
}
