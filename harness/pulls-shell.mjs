// What the original makes of shell commands that open, close or push pull requests: writes src/forge_shell_tests.blood.
// node harness/pulls-shell.mjs ORIGINAL_REPOSITORY
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const src = readFileSync(join(process.argv[2], 'apps/server/src/orchestration-v2/PullRequestSyncReactor.ts'), 'utf8')
const body = src.slice(src.indexOf('// Where a shell starts a command'), src.indexOf('const isPullRequestProviderError')).replace('const isPushCommand', 'export const isPushCommand')
const dir = mkdtempSync(join(tmpdir(), 't3b-pulls-shell-'))
writeFileSync(join(dir, 'x.ts'), `
type CommandExecution0 = any; type OrchestrationV2TurnItem = any; type ThreadPullRequestKey = any
const definition = { kind: 'github', changeRequestCreateCommand: /\\bgh\\s+pr\\s+(?:create|new)\\b/u }
const sourceControlDefinitions = { definitions: [definition], parseChangeRequestUrl(value: string): any {
  let url; try { url = new URL(value) } catch { return null }
  const m = /^\\/([^/]+\\/[^/]+)\\/pull\\/(\\d+)(?:\\/|$)/u.exec(url.pathname)
  return m && Number(m[2]) > 0 ? { definition, link: { host: url.hostname.toLowerCase(), repository: m[1].toLowerCase(), number: Number(m[2]) } } : null } }
const normalizeThreadPullRequestKey = (k: any) => ({ host: k.host, repository: k.repository, number: k.number })
const threadPullRequestKeyOf = (k: any) => k.host + '/' + k.repository + '#' + k.number
${body}`)
const { changeRequestsCreatedBy, isPushCommand } = await import(join(dir, 'x.ts'))
rmSync(dir, { recursive: true })
const U = (n, h = 'github.com') => `https://${h}/Acme/web/pull/${n}`
const cases = [
  ['gh pr create --fill', `Creating\n\n${U(12)}\n`],
  ['gh pr create --fill', `see ${U(12)}`],
  ['gh pr create --fill', `${U(12)}\r\n  ${U(12)}/files \n`],
  ['gh pr create#x', U(12)],
  ['echo "gh pr create"', U(12)],
  ['echo gh pr create', U(12)],
  ['cd x && GH_TOKEN=a timeout 60 gh pr new -t "a (12)"', U(12)],
  ['gh pr view 12 && gh pr create', U(12)],
  ['gh pr view 112; gh pr create', U(12)],
  ["printf '.../pull/12' ; gh pr create", U(12)],
  ['gh pr list; gh pr create', U(12)],
  ['gh pr create | tee log # gh pr list', U(12)],
  ['gh pr create && gh pr create', `${U(12)}\n${U(13)}`],
  ['gh pr create', `${U(12)}\n${U(13)}`],
  [`/bin/zsh -lc "gh pr create --title \\"it's 12\\" --body 'x'"`, U(12)],
  [`/bin/zsh -lc 'git push && gh pr create --body "$(cat <<EOF\nfixes "12" and gh pr list\nEOF\n)"'`, U(12)],
  [`bash -c "a "'gh pr create'" b"`, U(12)],
  ['cat <<EOF\ngh pr create\nEOF\n', U(12)],
  ['cat <<\'EOF\' > f; gh pr create\n12 "\nEOF\n', U(12)],
  ['cat <<-EOF | gh pr create -F -\n12\n\tEOF\ngh pr view 13', `${U(12)}\n`],
  ['cat <<-EOF | gh pr create -F -\n12\n\tEOF\ngh pr view 12', `${U(12)}\n`],
  ['cat <<<EOF; gh pr create', U(12)],
  ["echo $'it\\'s' ; gh pr create", U(12)],
  ['if true; then gh pr create; fi', U(12, 'github.example.invalid:8443')],
  ['x=$(gh pr create)', U(12)],
  ['x=`gh pr create`', U(12)],
  ['gh pr create --body "open', U(12)],
  ['echo \\"; gh pr create', U(12)],
  ['gh pr create', 'https://github.com/acme/web/issues/3\nhttps://github.com/acme/web/pull/3x\nhttps://github.com/acme/web/pull/4?a=b'],
  ['gh  pr\n create', U(12)],
  ['git push'], ['git -C /x -c a=b push -u origin HEAD'], ['git push-x'], ['echo git push'], ['echo "x; git push"'], ['git commit -m "a" && git push'],
  [`/bin/zsh -lc 'git add . && git push'`], ['# git push'], ['a # git push\ngit status'], ['a#b; git push'], ['gh stack submit'], ['jj git push'], ['(git push)'], ['git stash push'],
  ['cat <<EOF\ngit push\nEOF'], ['cat <<EOF\nx\nEOF\ngit push'], ['cat <<A <<B\n1\nA\ngit push\nB\necho'], ['time nohup env A=1 git push'], ['echo é; git push'],
]
const q = (s) => JSON.stringify(s).replaceAll('$', '$$$$')
let out = `// Written by harness/pulls-shell.mjs from the original's answers.\nnamespace t3.forge\n\npriv fn opened_text(all: Vec<t3.V>) -> str { let o: Vec<str> = []; for l in all { o.push("\${t3.links.key(l)} \${l.str("url")}") }; std.text.join(o, " ") }\n\ntest "pull requests a command opened" {\n`
for (const [i, o] of cases.filter((c) => c.length === 2)) out += `    assert opened_text(opened_by(${q(i)}, ${q(o)})) == ${q(changeRequestsCreatedBy(i, o).map((x) => `${x.host}/${x.repository}#${x.number} ${x.url}`).join(' '))}\n`
out += '}\n\ntest "commands that push or close" {\n'
for (const [i] of cases.filter((c) => c.length === 1)) out += `    assert pushes(${q(i)}) == ${isPushCommand(i)}\n`
out += '    assert t3.reviews_shell.closes("cd x && /bin/zsh -lc \\"gh pr merge 19\\"") && t3.reviews_shell.closes("gh stack merge") && !t3.reviews_shell.closes("gh pr view 1")\n}\n'
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/forge_shell_tests.blood'), out)
