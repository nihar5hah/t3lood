// Starts `t3` and `t3 serve` in every way on both sides and compares what they print, answer, leave behind and end with.
//   node harness/cli-serve.mjs LAB [GROUP...] [-v]      GROUP: banner service stop second project dev desktop tailscale logs pair database lock speed
// Each server gets folders of its own below LAB/serve and a free port; stand-ins come first on PATH.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { L, W, NODE, HERE, CLIENT, stand_ins } from './cli-all.mjs'

const verbose = process.argv.includes('-v'), only = process.argv.slice(3).filter((a) => a !== '-v')
const S = `${L}/serve`, SIDES = ['orig', 'blood'], root = (s) => `${S}/${s}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const live = new Set()
const fresh = () => { for (const s of SIDES) { fs.rmSync(root(s), { recursive: true, force: true }); for (const d of ['home', 'work', 'base']) fs.mkdirSync(`${root(s)}/${d}`, { recursive: true }); stand_ins(`${root(s)}/bin`); if (s === 'blood') fs.symlinkSync(`${HERE}/build/t3b`, `${root(s)}/bin/t3`); execFileSync('git', ['init', '-q', '-b', 'main', `${root(s)}/work`]) }; guard() }
const line = (s, args) => s === 'orig' ? [NODE, [`${W}/ref/app/apps/server/dist/bin.mjs`, ...args]] : [`${root(s)}/bin/t3`, args]
const vars = (s, env = {}) => {
  const v = { HOME: `${root(s)}/home`, USER: 'lab', SHELL: '/bin/zsh', PATH: `${root(s)}/bin:/usr/bin:/bin:/usr/sbin:/sbin`, LANG: 'en_US.UTF-8', PWD: `${root(s)}/work`, T3CODE_HOME: `${root(s)}/base`, T3CODE_TELEMETRY_ENABLED: 'false', T3CODE_OTEL_SDK_DISABLED: 'true', TMPDIR: '/tmp',
    T3_LAB_NET: fs.readFileSync(`${L}/net.${s}.port`, 'utf8').trim(), ...(s === 'orig' ? { NODE_OPTIONS: `--import=${HERE}/harness/net-hook.mjs` } : { T3CODE_CLIENT_DIR: CLIENT }), ...env }
  for (const k of Object.keys(v)) if (v[k] === null) delete v[k]; else v[k] = String(v[k]).replaceAll('$ROOT', root(s))
  return v
}
/** The servers take PATH from the login shell, where /etc/zprofile puts the system's folders first: without the `.zprofile` of `stand_ins` the original opens a real browser. */
const guard = () => { for (const s of SIDES) for (const flag of ['-lc', '-ilc']) {
  const found = execFileSync('/bin/zsh', [flag, 'whence -p open launchctl tailscale curl osascript'], { encoding: 'utf8', env: vars(s), cwd: `${root(s)}/work` }).trim().split('\n')
  if (found.length !== 5 || !found.every((f) => f.startsWith(`${root(s)}/bin/`))) { console.error(`not isolated, stopping: ${found}`); process.exit(2) }
} }
const mask = (s, t) => t.replaceAll(`/private${root(s)}`, 'ROOT').replaceAll(root(s), 'ROOT')
  .replace(/^\[[\d:.]+\] INFO \(#\d+\): (Running all migrations|Running database migrations|Migrations ran successfully)[^\n]*\n(  migrations: \[[\s\S]*?\n  \]\n\}\n)?/gm, '')
  // What other parts of the server log is not compared here.
  .replace(/^\[[\d:.]+\] (INFO|WARN|ERROR) \(#\d+\)(?! http\.span)(?:: )(?!\w+Error: |Authentication required|Listening on|Tailscale Serve|Failed to configure Tailscale|desktop launcher|backend shutdown|Server ownership|Sent HTTP)[^\n]*\n(  \{.*\}\n|  \{\n[\s\S]*?\n  \}\n|  migrations: \[[\s\S]*?\n  \]\n)?/gm, '')
  .replace(/ ?\{?\n  \[cause\][^]*?\n\}/g, '').replace(/^    at .*\n/gm, '').replace(/(traceId\W+)[0-9a-f]{32}/g, '$1TRACE').replace(/t3_session_\d+(_[0-9a-f]+)?/g, 't3_session_ID')
  .replace(/\[\d\d:\d\d:\d\d\.\d{3}\] (\w+) \(#\d+\)/g, '[TIME] $1 (#N)').replace(/http\.span(\.\d+)?=[\d.]+m?s/g, 'SPAN')
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, 'UUID').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'DATE')
  .replace(/(:|%3A|localPort: )(?!443|8443)\d{4,5}\b/g, '$1PORT').replace(/\bpid \d+/g, 'pid N').replace(/(launcherPid|parentPid): \d+/g, '$1: N').replace(/(token(?:=|%3D)|Token: )[A-Z0-9]{12}\b/g, '$1CODE').replace(/eyJ[\w-]+\.[\w-]+/g, 'TOKEN')
  .replace(/^(  [ █▀▄]{20,}|[ █▀▄]{25,})$/gm, 'QR').replace(/(QR\n)+/g, 'QR\n').replace(/(?<!\d)\d+\.\d+\.\d+\.\d+(?=:PORT|%3APORT)/g, (m) => /^(127|0)\./.test(m) ? m : 'LAN')
/** Starts a server; `ready` once it answers. */
const start = (s, args, { env, sent, cwd = `${root(s)}/work`, through, keep } = {}) => {
  if (!keep) fs.rmSync(`${root(s)}/base/userdata/server-runtime.json`, { force: true })
  let [cmd, argv] = line(s, args.map((a) => a.replaceAll('$ROOT', root(s))))
  // The launcher that keeps the service running is the parent: over Node's IPC for the original, by its name for this one.
  const service = env?.T3_SERVICE_LAUNCHER_CONTEXT !== undefined
  if (service && s === 'blood') [cmd, argv] = ['/bin/sh', ['-c', '"$@" & p=$!; trap "kill -TERM $p" TERM; wait $p; c=$?; [ $c = 143 ] && { wait $p; c=$?; }; exit $c', '__service-launcher', cmd, ...argv]]
  const c = through ? spawn('/bin/sh', ['-c', '"$@" & echo $!; cat >/dev/null', 'sh', cmd, ...argv], { cwd, env: vars(s, env), stdio: ['pipe', 'pipe', 'pipe', ...(sent ? ['pipe'] : [])] }) : spawn(cmd, argv, { cwd, env: vars(s, env), stdio: ['ignore', 'pipe', 'pipe', ...(sent ? ['pipe'] : service && s === 'orig' ? ['ipc'] : [])] })
  const p = { side: s, c, out: '', err: '', done: null }; live.add(p)
  c.stdout.on('data', (d) => (p.out += d)); c.stderr.on('data', (d) => (p.err += d))
  if (sent) { c.stdio[3].on('error', () => {}); c.stdio[3].end(`${typeof sent === 'string' ? sent : JSON.stringify(sent(s))}\n`) }
  p.ended = new Promise((r) => c.on('close', (code, sig) => { p.done = code ?? sig; live.delete(p); r(p.done) }))
  p.ready = (async () => {
    for (let i = 0; i < 400 && p.done === null; i++) {
      // The first request waits for the banner, or its log line lands before or after it by chance.
      if (i < 40 && !/is ready/.test(p.out)) { await sleep(50); continue }
      try { p.record = JSON.parse(fs.readFileSync(`${root(s)}/base/userdata/server-runtime.json`, 'utf8')); p.at = `http://${/^\d/.test(p.record.host ?? '') && p.record.host !== '0.0.0.0' ? p.record.host : '127.0.0.1'}:${p.record.port}`; fs.writeFileSync(`${root(s)}/port`, String(p.record.port)); if ((await fetch(`${p.at}/`, { redirect: 'manual' })).status) return true } catch {}
      await sleep(50)
    }
    return false
  })()
  return p
}
const stop = async (p, sig = 'SIGTERM') => { if (p.done === null) p.c.kill(sig); const t = setTimeout(() => p.c.kill('SIGKILL'), 15000); await p.ended; clearTimeout(t); return p.done }
let same = 0, bad = 0
const eq = (name, x, y) => {
  const [a, b] = [x, y].map((v) => typeof v === 'string' ? v : JSON.stringify(v))
  if (a === b) { same++; if (verbose) console.log(`ok   ${name}\n${a.slice(0, 1500)}`) }
  else { bad++; console.log(`DIFF ${name}\n  orig:  ${JSON.stringify(a)?.slice(0, 1800)}\n  blood: ${JSON.stringify(b)?.slice(0, 1800)}`) }
}
/** Both servers up; runs `work` with them; compares output, exit code and what is left. */
const pair = async (name, args, opt = {}, work = async () => {}) => {
  const p = SIDES.map((s) => start(s, args, { ...opt, ...(opt[s] ?? {}) })), up = await Promise.all(p.map((x) => x.ready))
  eq(`${name}: starts`, up[0], up[1]); if (up[0] !== up[1]) console.log(p.map((x) => x.err || x.out).join('\n----\n').slice(0, 1500))
  await sleep(opt.wait ?? 1500)
  if (up[0] && up[1]) { const r = p.map((x) => { const { pid, startedAt, port, ownerId, ...rest } = x.record; return mask(x.side, JSON.stringify({ ...rest, keys: Object.keys(x.record) })) }); eq(`${name}: record`, ...r); await work(...p) }
  const codes = await Promise.all(p.map((x) => stop(x, opt.sig)))
  eq(`${name}: exit code`, ...codes.map(String)); eq(`${name}: record gone`, ...SIDES.map((s) => String(fs.existsSync(`${root(s)}/base/userdata/server-runtime.json`))))
  const f = opt.fix ?? ((t) => t)
  eq(`${name}: stdout`, ...p.map((x) => f(mask(x.side, x.out)))); eq(`${name}: stderr`, ...p.map((x) => f(mask(x.side, x.err))))
  return p
}
/** A command that ends by itself. */
const once = async (name, args, opt = {}) => {
  const p = SIDES.map((s) => start(s, args, { ...opt, ...(opt[s] ?? {}) })), t = setTimeout(() => p.forEach((x) => x.c.kill('SIGKILL')), 40000); await Promise.all(p.map((x) => x.ended)); clearTimeout(t)
  eq(`${name}: exit code`, ...p.map((x) => String(x.done))); eq(`${name}: stdout`, ...p.map((x) => mask(x.side, x.out))); eq(`${name}: stderr`, ...p.map((x) => mask(x.side, x.err)))
}
const ask = async (x, y, name, path, init = () => ({}), read = ['content-type', 'location', 'set-cookie', 'access-control-allow-origin', 'access-control-allow-credentials', 'vary']) => {
  const got = await Promise.all([x, y].map(async (p) => { const r = await fetch(`${p.at}${path}`, { redirect: 'manual', ...init(p) }), t = await r.text(); return mask(p.side, JSON.stringify({ status: r.status, head: Object.fromEntries(read.map((h) => [h, r.headers.get(h)?.replace(/(=)[\w.-]{40,}/, '$1X').replace(/Expires=[^;]+/, 'Expires=X')])), body: t.slice(0, 600) })).replace(/"(environmentId|label|sessionToken|access_token|sessionId)":"[^"]*"/g, '"$1":"X"') }))
  eq(name, ...got); return got
}
const calls = (name, keep = () => true) => eq(name, ...SIDES.map((s) => { try { return mask(s, fs.readFileSync(`${root(s)}/calls`, 'utf8')).split('\n').filter(keep).join('\n') } catch { return '' } }))
const both = (file, text, mode = 0o644) => { for (const s of SIDES) { const f = `${root(s)}/${file}`; fs.mkdirSync(f.slice(0, f.lastIndexOf('/')), { recursive: true }); fs.writeFileSync(f, typeof text === 'function' ? text(s) : text, { mode }); fs.chmodSync(f, mode) } }

const groups = {
  banner: async () => {
    fresh(); await pair('serve', ['serve'])
    await pair('serve again', ['serve', '--host', '127.0.0.1']); await pair('serve --lan', ['serve', '--lan']); await pair('serve ::1', ['serve', '--host', '::1']); await pair('serve 0.0.0.0', ['serve', '--host', '0.0.0.0'])
  },
  service: async () => {
    const version = /VERSION: str = "(.*)"/.exec(fs.readFileSync(`${HERE}/src/core.blood`, 'utf8'))[1], as = (v) => ({ env: { T3_SERVICE_LAUNCHER_CONTEXT: JSON.stringify(v) } }), good = as({ protocol: 4, childVersion: version, waitsForMigrations: true })
    fresh(); await pair('as a service', ['serve'], good); await pair('as a service, local', ['serve', '--no-lan'], good); await pair('as a service, t3', ['--no-browser'], good)
    await once('service, bad context', ['serve'], as({})); await once('service, other version', ['serve'], as({ protocol: 4, childVersion: '0.0.1' }))
    // Beside a service that serves the same folders.
    const plist = (s) => `<plist><dict><key>EnvironmentVariables</key><dict><key>T3CODE_HOME</key><string>${root(s)}/base</string></dict></dict></plist>`
    const beside = async (name, state, { pending, loaded = true, disabled = false, start = false } = {}) => {
      fresh(); both('home/Library/LaunchAgents/com.t3tools.t3code.service.plist', plist); if (state !== undefined) both('base/runtime/service-state.json', typeof state === 'string' ? state : JSON.stringify(state)); if (pending) both('base/runtime/.restart-pending', '')
      const id = `gui_${process.getuid()}`; if (!loaded) { both(`answers/launchctl_print_${id}_com_t3tools_t3code_service`, ''); both(`answers/launchctl_print_${id}_com_t3tools_t3code_service.code`, '113') }
      both(`answers/launchctl_print_disabled_${id}`, disabled ? '"com.t3tools.t3code.service" => disabled' : '')
      await (start ? pair : once)(`beside: ${name}`, ['serve']); calls(`beside: ${name}: calls`, (l) => l.startsWith('launchctl'))
    }
    const at = (v, update) => ({ protocol: 4, activeVersion: v, ...(update ? { update } : {}) })
    await beside('old', at('0.0.40')); await beside('updating', at('0.2.0', { status: 'pending', targetVersion: '0.3.0', fromVersion: '0.2.0' })); await beside('restart pending', at('0.2.0'), { pending: true }); await beside('old, stopped', at('0.0.40'), { loaded: false })
    await beside('old, disabled', at('0.0.40'), { loaded: false, disabled: true, start: true }); await beside('new', at('0.2.0'), { start: true }); await beside('no state', undefined, { start: true }); await beside('broken state', '{', { start: true })
    fresh(); both('base/userdata/server-runtime.json', () => JSON.stringify({ version: 1, pid: process.pid, port: 3773, origin: 'http://127.0.0.1:3773', startedAt: new Date(Date.now() + 5000).toISOString() })); await once('a server from before the lock', ['serve'], { keep: true })
  },
  stop: async () => { fresh(); for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) await pair(`serve, ${sig}`, ['serve'], { sig }); await pair('t3, SIGINT', ['--no-browser'], { sig: 'SIGINT' }) },
  second: async () => {
    fresh()
    await pair('first', ['serve'], {}, async () => {
      for (const c of [['serve'], [], ['start'], ['--no-browser']]) {
        const p = await Promise.all(SIDES.map(async (s) => { const rec = fs.readFileSync(`${root(s)}/base/userdata/server-runtime.json`), [cmd, argv] = line(s, c), k = spawn(cmd, argv, { cwd: `${root(s)}/work`, env: vars(s) }); let o = '', e = ''; k.stdout.on('data', (d) => (o += d)); k.stderr.on('data', (d) => (e += d)); const t = setTimeout(() => k.kill('SIGKILL'), 20000), code = await new Promise((r) => k.on('close', (a, b) => r(a ?? b))); clearTimeout(t); if (!rec.equals(fs.readFileSync(`${root(s)}/base/userdata/server-runtime.json`))) e += 'RECORD CHANGED'; return `${code}\n${mask(s, o)}\n--\n${mask(s, e)}` }))
        eq(`second: t3 ${c.join(' ')}`, ...p)
      }
    })
    const busy = net.createServer().listen(0, '127.0.0.1'); await new Promise((r) => busy.on('listening', r)); const port = String(busy.address().port)
    await once('busy port', ['serve', '--port', port, '--host', '127.0.0.1']); busy.close()
    both('base/userdata/server-runtime.json', JSON.stringify({ version: 1, pid: 1, port: 3773, origin: 'http://127.0.0.1:3773', startedAt: '2026-01-01T00:00:00.000Z' })); await pair('a dead server\'s record', ['serve'])
  },
  project: async () => {
    const seen = () => eq('projects', ...SIDES.map((s) => mask(s, execFileSync('/usr/bin/sqlite3', [`${root(s)}/base/userdata/statev2.sqlite`, 'select title, workspace_root from projection_projects order by 2'], { encoding: 'utf8' }))))
    fresh(); await pair('t3', ['--no-browser']); seen(); await pair('t3 again', ['--no-browser']); seen()
    await pair('t3 start ./new', ['start', './new', '--no-browser']); seen(); await once('t3 nope', ['nope']); await once('t3 "x "', ['./x '])
    both('one/two/file', ''); await pair('t3 ~/..', ['../one/two', '--no-browser']); seen(); await pair('no project', ['--no-browser', '--no-auto-bootstrap-project-from-cwd', '../one']); seen(); await pair('opens the browser', []); calls('browser', (l) => l.startsWith('open'))
    await pair('serve ../one', ['serve', '../one']); seen()
  },
  dev: async () => {
    const token = 'd'.repeat(40), env = { T3CODE_DEV_AUTH_TOKEN: token }
    fresh(); await once('bad url', ['serve', '--dev-url', 'nope']); await once('short token', ['serve', '--dev-url', 'http://localhost:5733'], { env: { T3CODE_DEV_AUTH_TOKEN: 'short' } })
    for (const [name, args] of [['serve --dev-url', ['serve', '--dev-url', 'http://localhost:5733']], ['t3 --dev-url', ['--no-browser', '--dev-url', 'http://localhost:5733/']]]) await pair(name, args, { env }, async (a, b) => {
      const get = (n, path, headers = {}, more = {}) => ask(a, b, `${name}: ${n}`, path, () => ({ headers, ...more }))
      await get('page', '/'); await get('page with a query', '/a/b?x=1'); await get('session', '/api/auth/session'); await get('session, origin', '/api/auth/session', { origin: 'http://localhost:5733' }); await get('session, other origin', '/api/auth/session', { origin: 'http://evil.invalid' }); await get('preflight', '/api/auth/session', { origin: 'http://localhost:5733', 'access-control-request-method': 'GET' }, { method: 'OPTIONS' })
      const post = (n, c, headers = {}) => get(n, '/api/auth/browser-session', { 'content-type': 'application/json', origin: 'http://localhost:5733', ...headers }, { method: 'POST', body: JSON.stringify({ credential: c }) })
      await post('sign in', token); await post('sign in again', token); await post('sign in wrong', 'nope'); await get('bearer', '/api/auth/session', { authorization: `Bearer ${token}` })
    })
    await pair('dev url without token', ['serve', '--dev-url', 'http://localhost:5733'])
  },
  desktop: async () => {
    const sent = (s) => ({ mode: 'desktop', noBrowser: true, port: 20000 + Math.floor(process.pid % 10000) + (s === 'orig' ? 0 : 1), host: '127.0.0.1', t3Home: `${root(s)}/base`, desktopBootstrapToken: 'desktop-token-'.repeat(3), desktopBootstrapSecret: 's'.repeat(48), desktopReadinessSecret: 'r'.repeat(20), tailscaleServeEnabled: false, tailscaleServePort: 443 })
    fresh(); await pair('desktop', ['--bootstrap-fd', '3'], { sent, env: { T3CODE_HOME: null } }, async (a, b) => {
      const get = (n, path, headers = {}, more = {}) => ask(a, b, `desktop: ${n}`, path, () => ({ headers, ...more }))
      for (const q of ['', '?challenge=', '?challenge=a%20b', `?challenge=${'x'.repeat(129)}`]) await get(`readiness ${q.slice(0, 20)}`, `/.well-known/t3/desktop-readiness${q}`); await get('page', '/'); await get('session', '/api/auth/session'); await get('sign in', '/api/auth/browser-session', { 'content-type': 'application/json' }, { method: 'POST', body: JSON.stringify({ credential: 'desktop-token-'.repeat(3) }) }); await get('sign in again', '/api/auth/browser-session', { 'content-type': 'application/json' }, { method: 'POST', body: JSON.stringify({ credential: 'desktop-token-'.repeat(3) }) }); await get('wrong', '/api/auth/browser-session', { 'content-type': 'application/json' }, { method: 'POST', body: '{"credential":"x"}' })
    })
    for (const [n, text] of [['not JSON', '{'], ['wrong shape', '{"mode":"web","port":"x"}'], ['empty', '']]) await once(`fd: ${n}`, ['serve', '--bootstrap-fd', '3', '--nope'], { sent: text || '\n' })
    for (const [n, text] of [['not JSON', '{'], ['wrong shape', '{"mode":"cloud"}']]) { const p = SIDES.map((s) => start(s, ['serve', '--bootstrap-fd', '3'], { sent: text })); await Promise.race([Promise.all(p.map((x) => x.ended)), sleep(12000)]); const code = p.map((x) => x.done); await Promise.all(p.map((x) => stop(x))); eq(`fd ${n}: code`, ...code.map(String)); eq(`fd ${n}: stderr`, ...p.map((x) => mask(x.side, x.err))) }
    await once('fd: empty line', ['serve', '--bootstrap-fd', '3'], { sent: '\n' })
    fresh(); { const p = SIDES.map((s) => start(s, ['--bootstrap-fd', '3', '--dev-url', 'http://localhost:5733'], { sent, env: { T3CODE_HOME: null } })); await sleep(6000); await Promise.all(p.map((x) => stop(x))); eq('desktop, dev url: folders', ...SIDES.map((s) => fs.readdirSync(`${root(s)}/base`).filter((f) => ['dev', 'userdata'].includes(f)).join())); fresh() }
    // The desktop app goes away without a word.
    const p = SIDES.map((s) => start(s, ['--bootstrap-fd', '3'], { sent, env: { T3CODE_HOME: null }, through: true })); await Promise.all(p.map((x) => x.ready)); await sleep(2500)
    const pid = p.map((x) => Number(/^\d+/.exec(x.out)[0])), alive = (n) => { try { process.kill(n, 0); return true } catch { return false } }
    p.forEach((x) => x.c.kill('SIGKILL')); for (let i = 0; i < 100 && pid.some(alive); i++) await sleep(100)
    eq('launcher gone: ends', ...pid.map((n) => String(alive(n)))); pid.filter(alive).forEach((n) => process.kill(n, 'SIGTERM')); eq('launcher gone: says', ...p.map((x) => mask(x.side, x.out.replace(/^\d+\n/, '')) + mask(x.side, x.err))); eq('launcher gone: record', ...SIDES.map((s) => String(fs.existsSync(`${root(s)}/base/userdata/server-runtime.json`))))
  },
  tailscale: async () => {
    const tail = (serve, status = '{"BackendState":"Running","Self":{"DNSName":"Lab.tail.invalid.","TailscaleIPs":["100.64.0.1"]},"CertDomains":["lab.tail.invalid"]}') => { fresh(); both('answers/status', status); both('answers/serve', serve); both('bin/tailscale', `#!/bin/sh
d=$(dirname "$0")/..; echo "tailscale $*" >> "$d/calls"
case "$*" in "status --json") cat "$d/answers/status";; "serve status --json") cat "$d/answers/serve";;
"serve --bg --https="*) [ -e "$d/fail" ] && { cat "$d/fail" >&2; exit 1; }; p=\${3#--https=}; echo "{\\"TCP\\":{\\"$p\\":{\\"HTTPS\\":true}},\\"Web\\":{\\"lab.tail.invalid:$p\\":{\\"Handlers\\":{\\"/\\":{\\"Proxy\\":\\"$4\\"}}}}}" > "$d/answers/serve";;
"serve --https="*) echo null > "$d/answers/serve";; esac\n`, 0o755) }
    const go = (name, args, opt) => pair(name, args, { wait: 4000, ...opt }).then(() => { calls(`${name}: calls`, (l) => l.startsWith('tailscale serve --')) })
    tail('null'); await go('tailscale', ['serve', '--tailscale-serve']); tail('null'); await go('tailscale 8443', ['serve', '--tailscale-serve', '--tailscale-serve-port', '8443', '--host', '0.0.0.0'], { wait: 9000 })
    tail('{"TCP":{"443":{"HTTPS":true}},"Web":{"lab.tail.invalid:443":{"Handlers":{"/":{"Proxy":"/some/folder"}}}}}'); await go('tailscale, taken', ['serve', '--tailscale-serve'])
    tail('{"TCP":{"443":{"HTTPS":true}},"Web":{"lab.tail.invalid:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:9"}}}}}'); await go('tailscale, a dead server\'s', ['serve', '--tailscale-serve'])
    for (const why of ['error: Access denied: serve config denied', "doesn't support connecting to remote destinations", 'boom']) { tail('null'); both('fail', why); await go(`tailscale, ${why}`, ['serve', '--tailscale-serve']) }
    tail('null', '{"Self":{"DNSName":"lab.tail.invalid."},"CertDomains":null}'); await go('tailscale, no HTTPS', ['serve', '--tailscale-serve']); tail('nonsense'); await go('tailscale, unreadable', ['serve', '--tailscale-serve'])
    tail('null'); await go('tailscale, repaired', ['serve', '--tailscale-serve'], { wait: 36000, orig: {}, blood: {}, env: { X: '1' }, fix: (t) => t, before: 1 })
  },
  logs: async () => { fresh(); for (const l of ['warn', 'none']) await pair(`--log-level ${l}`, ['serve', '--log-level', l]); await pair('log events', ['serve', '--log-websocket-events'], {}, async (a, b) => { await ask(a, b, 'a page', '/'); await ask(a, b, 'a session', '/api/auth/session'); await ask(a, b, 'nothing', '/api/nope'); await sleep(500) }) },
  pair: async () => {
    fresh(); const runs = async (name, c) => { const got = await Promise.all(SIDES.map(async (s) => { const [cmd, argv] = line(s, c.map((a) => a.replaceAll('$ROOT', root(s)))), k = spawn(cmd, argv, { cwd: `${root(s)}/work`, env: vars(s) }); let o = '', e = ''; k.stdout.on('data', (d) => (o += d)); k.stderr.on('data', (d) => (e += d)); const t = setTimeout(() => k.kill('SIGKILL'), 30000), code = await new Promise((r) => k.on('close', (a, b) => r(a ?? b))); clearTimeout(t); return `${code}\n${mask(s, o)}\n--\n${mask(s, e)}` })); eq(`${name}: t3 ${c.join(' ')}`, ...got) }
    const all = [['pair'], ['pair', '--json'], ['pair', '--ttl', '1 hour', '--label', 'desk'], ['pair', '--token-only'], ['pair', '--base-url', 'https://t3.invalid/x'], ['pair', '--base-url', 'nope'], ['pair', '--base-dir', '$ROOT/other'], ['pair', '--tailscale'], ['pair', '--dev-url', 'http://localhost:5733']]
    for (const c of all) await runs('stopped', c)
    await pair('for pair', ['serve'], {}, async () => { for (const c of all) await runs('running', c) }); await pair('for pair, lan', ['serve', '--lan'], {}, async () => { for (const c of all.slice(0, 4)) await runs('lan', c) })
  },
  // Only by name: from the start of the process to the first 200, 20 times each in turn, on data that is there already.
  speed: async () => {
    fresh(); const port = 20000 + process.pid % 10000, took = { orig: [], blood: [] }, get = (n) => new Promise((ok) => http.get({ host: '127.0.0.1', port: n, path: '/', agent: false }, (r) => { r.resume(); ok(r.statusCode === 200) }).on('error', () => ok(false)))
    for (let i = -1; i < 20; i++) for (const s of SIDES) {
      const [cmd, argv] = line(s, ['serve', '--host', '127.0.0.1', '--port', String(port)]), at = performance.now(), c = spawn(cmd, argv, { cwd: `${root(s)}/work`, env: vars(s), stdio: 'ignore' }), ended = new Promise((r) => c.on('close', r)); live.add({ c })
      while (!(await get(port))) { if (performance.now() - at > 30000) throw new Error(`${s} does not start`); await sleep(1) }
      if (i >= 0) took[s].push(performance.now() - at)
      await sleep(300); c.kill('SIGTERM'); await ended
    }
    for (const s of SIDES) { const v = took[s].sort((a, b) => a - b), f = (x) => x.toFixed(0); console.log(`${s}: median ${f((v[9] + v[10]) / 2)} ms, fastest ${f(v[0])}, slowest ${f(v[19])}`) }
  },
  // A database this build cannot use: from a later release, with other steps, or no database at all.
  database: async () => {
    const db = (s) => `${root(s)}/base/userdata/statev2.sqlite`, sql = (q) => { for (const s of SIDES) execFileSync('/usr/bin/sqlite3', [db(s), q]) }
    fresh(); await pair('makes one', ['serve'])
    for (const [name, q] of [['later', "insert into effect_sql_migrations (migration_id, name, created_at) values (99999, 'FromTheFuture', '2026-01-01')"], ['renamed', "delete from effect_sql_migrations where migration_id = 99999; update effect_sql_migrations set name = 'Other' where migration_id = 60"]]) { sql(q); await once(`database, ${name}`, ['serve']); await once(`database, ${name}, t3`, ['--no-browser']); if (name === 'later') await once('database, later, desktop', ['--bootstrap-fd', '3'], { sent: (x) => ({ mode: 'desktop', noBrowser: true, port: 20000 + Math.floor(process.pid % 10000) + (x === 'orig' ? 0 : 1), host: '127.0.0.1', t3Home: `${root(x)}/base`, desktopBootstrapToken: 'x'.repeat(40), tailscaleServeEnabled: false, tailscaleServePort: 443 }) }) }
    fresh(); both('base/userdata/statev2.sqlite', 'not a database, only text '.repeat(400)); await once('not a database', ['serve'])
  },
  lock: async () => { fresh(); await pair('lock deleted', ['serve'], { wait: 2500 }, async () => { for (const s of SIDES) fs.rmSync(`${root(s)}/base/userdata/server-owner.sqlite`); await sleep(7000) }) },
}
process.on('exit', () => { for (const p of live) p.c.kill('SIGKILL') })
for (const g of only.length ? only : Object.keys(groups).filter((g) => g !== 'speed')) { console.log(`-- ${g}`); await groups[g]() }
console.log(`${same} same, ${bad} different`); process.exit(bad ? 1 : 0)
