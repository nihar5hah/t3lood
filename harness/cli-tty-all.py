"""Every question of `t3`, answered in a terminal on both sides (harness/cli-tty.py).
    python3 harness/cli-tty-all.py LAB      after harness/cli-all.mjs, whose stand-ins it uses"""
import json, os, re, shutil, subprocess, sys
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W = re.search('^W=(.*)$', open(here + '/harness/lab.env').read(), re.M).group(1)
VERSION = re.search('^pub const VERSION: str = "(.*)"', open(here + '/src/core.blood').read(), re.M).group(1)
lab, only = sys.argv[1], sys.argv[2:]
roots = [f'{W}/run/labs/{lab}/cli/{s}' for s in ('orig', 'blood')]
bad = [0]
def put(name, text, mode=0o644):
    for r in roots:
        os.makedirs(os.path.dirname(f'{r}/{name}'), exist_ok=True)
        if os.path.lexists(f'{r}/{name}'): os.remove(f'{r}/{name}')
        open(f'{r}/{name}', 'w').write(text.replace('ROOT', r)); os.chmod(f'{r}/{name}', mode)
def fresh():
    for r in roots:
        for d in ('base', 'home', 'npm', 'loaded'):
            if os.path.isdir(f'{r}/{d}'): shutil.rmtree(f'{r}/{d}')
            elif os.path.lexists(f'{r}/{d}'): os.remove(f'{r}/{d}')
    put('bin/launchctl', '#!/bin/sh\nd=$(dirname "$0")/..; case "$1" in print) [ -e $d/loaded ];; bootstrap) touch $d/loaded;; bootout) [ -e $d/loaded ] && rm $d/loaded;; esac\n', 0o755)
    for r in roots:
        for n in ('cloudflared', 't3'):
            if os.path.lexists(f'{r}/bin/{n}'): os.remove(f'{r}/bin/{n}')
    os.symlink(here + '/build/t3b', roots[1] + '/bin/t3')
    v = f'base/runtime/versions/{VERSION}'
    put(f'{v}/t3', f'#!/bin/sh\n[ "$1" = __service-preflight ] && echo \'{{"status":"ready","version":"{VERSION}","launcherProtocol":4}}\'\n', 0o755); put(f'{v}/.install-complete', VERSION + '\n')
    subprocess.run(['/bin/cp', '-c', here + '/build/t3b', f'{roots[1]}/{v}/t3'], check=True)
def go(keys, *args):
    if only and not any(o in ' '.join(args) for o in only): return
    r = subprocess.run([sys.executable, here + '/harness/cli-tty.py', lab, json.dumps(keys), *args], capture_output=True, text=True, timeout=300)
    print((json.dumps(keys) + ' ' + r.stdout + r.stderr).strip()[:int(os.environ.get('WIDE', 3000))]); bad[0] += r.returncode != 0
exe = ['--exe', f'ROOT/base/runtime/versions/{VERSION}/t3']
fresh()
for k in (['\x03'], ['n'], ['x', '\x1b[B', ' ', 'N'], ['\x04'], ['\r']): go(k, 'uninstall')
fresh(); go(['y'], 'uninstall')
for k in (['\x03'], ['j', 'j', 'j', '\x03'], [' ', ' ', 'k', ' ', '\r', '\x03'], ['\r', '\r'], ['\r', 'n'], ['j', 'j', ' ', '\r', 'n', 'n']): fresh(); go(k, 'up')
for k in (['\x03'], ['h', '\x03'], ['\r', '\x03'], ['x', '\x03']): fresh(); go(k, 'connect', 'login')
fresh(); go(['\x03'], 'connect', 'link')
rel = ['--env', 'T3CODE_RELEASE_BASE_URL=https://releases.invalid']
fresh(); go([], *rel, 'update', '9.0.0'); go([], *rel, 'update', '9.0.0'); go([], *rel, '--env', 'NO_COLOR=1', 'update', '9.0.7'); go([], *rel, '--env', 'TERM=dumb', 'update', '9.0.5')
for k in (['n'], ['\x03'], ['y']): fresh(); go(k, *rel, 'update', '9.0.0-preview.20270101.1')
for k in (['n'], ['\x03'], ['\r']): fresh(); go([], 'service', 'install'); go(k, *rel, 'update', '9.0.0')
npm = [*exe, '--env', 'T3CODE_NPM_LAUNCHER_PATH=ROOT/npm/_npx/a/node_modules/t3/bin/t3.js', '--env', 'PATH=/usr/bin:/bin:/usr/sbin:/sbin']
def package(): fresh(); put('npm/_npx/a/node_modules/t3/package.json', json.dumps({'name': 't3', 'version': VERSION, 'bin': {'t3': 'bin/t3.js'}})); put('npm/_npx/a/node_modules/t3/bin/t3.js', '')
for k in (['n'], ['\x03'], ['\r'], []):
    package(); go(k, *npm, 'theme', 'show')
    if k == ['n']: go([], *npm, 'theme', 'show')
package(); go([], *npm, 'theme', 'show', '--json'); go([], *npm, '--env', 'CI=1', 'theme', 'show')
print('different:', bad[0]); sys.exit(bad[0] > 0)
