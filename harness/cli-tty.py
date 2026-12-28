"""Runs a command of `t3` under a terminal, types keys, and compares what both programs write.
    python3 harness/cli-tty.py LAB '["j"," ","\\r"]' [--copy FILE] [--exe PATH] [--env NAME=VALUE]... ARGS...
`--exe` runs as the standalone program at that path (ROOT stands for the side's folder, in values too).
Both use folders of their own below the lab; `--copy FILE` puts a database there first. Times are masked."""
import fcntl, json, os, pty, re, select, shutil, signal, struct, subprocess, sys, termios, time
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sh = open(here + '/harness/lab.sh').read()
W, NODE = (re.search('^%s=(.*)$' % n, sh, re.M).group(1) for n in ('W', 'NODE'))
lab, keys, args = sys.argv[1], json.loads(sys.argv[2]), sys.argv[3:]
base, exe, more = None, '', {}
while args and args[0] in ('--copy', '--exe', '--env'):
    if args[0] == '--copy': base = args[1]
    elif args[0] == '--exe': exe = args[1]
    else: more[args[1].split('=', 1)[0]] = args[1].split('=', 1)[1]
    args = args[2:]
def run(side):
    root = f'{W}/run/labs/{lab}/cli/{side}'
    os.makedirs(root + '/base/userdata', exist_ok=True); os.makedirs(root + '/home', exist_ok=True)
    if base:
        for end in ('', '-wal', '-shm'):
            if os.path.exists(f'{root}/base/userdata/statev2.sqlite{end}'): os.remove(f'{root}/base/userdata/statev2.sqlite{end}')
        shutil.copy(base, root + '/base/userdata/statev2.sqlite')
    cmd = [NODE, W + '/ref/app/apps/server/dist/bin.mjs'] if side == 'orig' else [here + '/build/t3b']
    # The stand-ins of harness/cli-all.mjs come first on PATH; run that once before this.
    if not os.path.exists(root + '/bin/launchctl'): sys.exit('run harness/cli-all.mjs first: no stand-ins in ' + root)
    env = {'HOME': root + '/home', 'USER': 'lab', 'SHELL': '/bin/zsh', 'PATH': root + '/bin:/usr/bin:/bin', 'T3CODE_HOME': root + '/base', 'TERM': 'xterm-256color', 'LANG': 'en_US.UTF-8', 'T3CODE_TELEMETRY_ENABLED': 'false'}
    if side == 'orig':
        env['NODE_OPTIONS'] = f'--import={here}/harness/net-hook.mjs'
        if exe: env['NODE_OPTIONS'] += f' --import={here}/harness/sea-hook.mjs'; env['T3_SEA_EXE'] = exe.replace('ROOT', root)
    else:
        env['T3CODE_CLIENT_DIR'] = W + '/ref/app/apps/server/dist/client'
        if exe: cmd = [exe.replace('ROOT', root)]
    env.update({k: v.replace('ROOT', root) for k, v in more.items()})
    net = f'{W}/run/labs/{lab}/net.{side}.port'
    if os.path.exists(net): env['T3_LAB_NET'] = open(net).read().strip()
    pid, fd = pty.fork()
    if pid == 0:
        signal.signal(signal.SIGINT, signal.SIG_DFL)  # a shell's background job starts with it ignored
        os.chdir(root + '/home'); os.execve(cmd[0], cmd + args, env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 40, 120, 0, 0))
    out, start, quiet, left = b'', time.time(), time.time(), list(keys)
    while time.time() - start < 120:
        if select.select([fd], [], [], 0.1)[0]:
            try: d = os.read(fd, 65536)
            except OSError: break
            if not d: break
            out += d; quiet = time.time()
        elif time.time() - quiet > 2 and left and (out or time.time() - start > 60):  # a busy machine starts slowly; keys before the question are only echoed
            os.write(fd, left.pop(0).encode()); quiet = time.time()
    try: os.kill(pid, 9)
    except OSError: pass
    code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    text = out.decode('utf8', 'replace').replace(root, 'ROOT')
    text = re.sub(r'\[\d+:\d\d\]|\d+:\d\d(?=:)|\[\d\d:\d\d:\d\d\.\d+\]', 'TIME', text)
    # Only the original tells about migrations; both sides draw their own random values; stack traces are its own.
    text = re.sub(r'(\x1b\[\d+m)*TIME(\x1b\[\d+m)* (\x1b\[\d+m)*INFO(\x1b\[\d+m)* \(#\d+\): (\x1b\[\d+m)*(Running all migrations|Running database migrations|Migrations ran successfully)[^\n]*\n(  migrations: \[.*?\n  \]\r\n\}\r\n)?', '', text, flags=re.S)
    text = re.sub(r'(state=|challenge=)[\w-]+', r'\1X', text); text = re.sub(r'\b[0-9A-Z]{4}-[0-9A-Z]{4}\b', 'CODE', text)
    text = re.sub(r'\r\x1b\[2K\x1b\[2m  Using the downloaded release\.\.\.\x1b\[0m\r\x1b\[2K', '', text)
    text = re.sub(r'\r?\n    at [^\n]*', '', text); text = re.sub(r'( \{)?\r?\n  \[cause\].*?\n\}', '', text, flags=re.S)
    # Ended by a signal or with its number: a shell shows both the same.
    return 128 - code if code < 0 else code, re.sub(r'\(#\d+\)', '(#N)', text).replace('\r\n', '\n')
a, b = run('orig'), run('blood')
print('same' if a == b else 'DIFF', args, a[0])
if a != b:
    at = next((i for i, (x, y) in enumerate(zip(a[1], b[1])) if x != y), min(len(a[1]), len(b[1])))
    for n, x in (('orig', a), ('blood', b)): print(f'  {n}:', x[0], repr(x[1][max(0, at - 120):at + 700]))
sys.exit(a != b)
