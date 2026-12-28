#!/usr/bin/env python3
"""Random input for every pure function of the server: python3 harness/fuzz-fns.py [--rounds N] [--seed N] [--only TEXT] [--show] [--deep]

Copies src to /tmp/t3b-fuzz with everything public, writes one test for each function that needs nothing from outside and
whose parameters it can make up (texts, bytes, JSON, numbers, records of those), and lists what trapped, by the line that
trapped. The words in the texts are the literals of the function's own file, so that parsers get past their first check.
--show prints the arguments of the last call before each trap; --deep sends long repetitions, to find recursion.
A record made up at random may hold what the server never builds (an index past a list): read a hit before believing it."""
import argparse, collections, glob, os, re, shutil, subprocess, sys
A = argparse.ArgumentParser(); A.add_argument('--rounds', type=int, default=400); A.add_argument('--seed', type=int, default=1)
A.add_argument('--only', default=''); A.add_argument('--show', action='store_true'); A.add_argument('--deep', action='store_true'); A.add_argument('--simple', action='store_true')
A.add_argument('--out', default='/tmp/t3b-fuzz'); A.add_argument('--skip', default='')
A = A.parse_args()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); BLOOD = os.path.expanduser('~/.blood/bin/blood')
IDENT = r'[A-Za-z_][\w.]*'

def split(t, sep=','):
    out, cur, d, q = [], '', 0, False
    for i, c in enumerate(t):
        if q: q = not (c == '"' and t[i - 1] != '\\')
        elif c == '"': q = True
        elif c in '([{<': d += 1
        elif c in ')]}' or (c == '>' and t[i - 1] != '-' and t[i - 1] != '='): d -= 1
        if c == sep and d == 0 and not q: out.append(cur); cur = ''
        else: cur += c
    return [x.strip() for x in out + [cur] if x.strip()]

def closing(t, i):
    d, q = 0, False
    for j in range(i, len(t)):
        c = t[j]
        if q: q = not (c == '"' and t[j - 1] != '\\')
        elif c == '"': q = True
        elif c in '([{': d += 1
        elif c in ')]}':
            d -= 1
            if d == 0: return j
    return len(t)

def word(x): return x and '$' not in x and len(x) < 60 and '\n' not in x and not re.search(r'\\[^ntr"\\0u]', x.replace('\\\\', ''))
types, fns = {}, []
shutil.rmtree(A.out, ignore_errors=True); os.makedirs(A.out + '/src')
for x in ('package.blood', 'package.lock'): shutil.copy(f'{ROOT}/{x}', A.out)
if os.path.isdir(ROOT + '/.blood/pkgs'): shutil.copytree(ROOT + '/.blood/pkgs', A.out + '/.blood/pkgs', symlinks=True)
for f in sorted(glob.glob(ROOT + '/src/*.blood')):
    text = open(f).read(); name = os.path.basename(f)
    if name.endswith('_tests.blood') and name != 'fuzz_tests.blood': continue
    text = re.sub(r'(?m)^(\s*)priv (fn|struct|enum|const|bundle|layer|service|linear|shareable|extern)', r'\1pub \2', text); text = re.sub(r'(?m)^(\s+)priv (\w+:)', r'\1\2', text)
    open(f'{A.out}/src/{name}', 'w').write(text)
    if name == 'fuzz_tests.blood': continue
    ns = re.search(r'(?m)^namespace ([\w.]+)', text)
    if not ns: continue
    ns = ns.group(1); bare = re.sub(r'(?m)^\s*//.*$', '', text)
    for m in re.finditer(r'(?m)^(?:@derive\([^)]*\)\s*)?pub (struct|enum) (\w+) \{', bare):
        end = closing(bare, m.end() - 1)
        types[f'{ns}.{m.group(2)}'] = (m.group(1), re.sub(r'\s+', ' ', re.sub(r'//.*', '', bare[m.end():end])), ns)
    lits = [x for x in re.findall(r'"((?:[^"\\]|\\.)*)"', re.sub(r"'\\?.'", '', bare)) if word(x)]
    lines = text.split('\n')
    for i, l in enumerate(lines):
        m = re.match(r'(?:\s*)(?:pub )?fn (' + IDENT + r')\((.*)$', l)
        if not m or l.startswith(' '): continue
        end = closing(m.group(2) and '(' + m.group(2), 0); params = m.group(2)[:end - 1]; tail = m.group(2)[end:]
        need = re.search(r'needs \{([^}]*)\}', tail)
        if need and set(x.strip() for x in need.group(1).split(',')) - {'std.sys.Clock', 'std.sys.Random'}: continue
        body = '\n'.join(lines[i:i + 60]); body = body[:closing(body, body.find('{', body.find(')')))] if '{' in body else body
        own = [x for x in re.findall(r'"((?:[^"\\]|\\.)*)"', body) if word(x)]
        seen = list(dict.fromkeys(own * 1 + lits[:120]))[:60]
        fns.append((ns, m.group(1), params, bool(need), ' fails ' in tail, seen, name, i + 1, ' from {' in tail))

makers, order, making = {}, [], set()
def resolve(t, ns):
    if t.startswith('t3.') or t.startswith('std.'): return t
    parts = ns.split('.')
    while parts:
        if '.'.join(parts + [t]) in types or '.'.join(parts + [t]) == 't3.V': return '.'.join(parts + [t])
        parts.pop()
    return t
def maker(t, ns):
    """An expression that makes a `t` with `r` and `w`, or None."""
    t = t.strip(); t = t[5:] if t.startswith('view ') else t
    simple = {'str': 'r.text(w)', 'bool': 'r.yes()', 'u8': 'r.below(256).to_u8()', 'i64': 'r.int()', 'u64': 'r.below(12)', 'f64': 'r.float()', 'u32': 'r.below(70000).to_u32()', 'i32': 'r.int().to_i32()',
        'u16': 'r.below(65536).to_u16()', 'std.json.Value': 'r.value(w)', 't3.V': 't3.V { raw: r.value(w) }', 'Vec<u8>': 'r.bytes(w)', 'std.bytes.Bytes': 't3.json.bytes(r.text(w))', '()': '()'}
    r = resolve(t, ns)
    if r in simple: return simple[r]
    m = re.fullmatch(r'Vec<(.*)>', t)
    if m or re.fullmatch(r'Option<(.*)>', t):
        inner = m.group(1) if m else re.fullmatch(r'Option<(.*)>', t).group(1); full = qualify(inner, ns)
        if full is None: return None
        key = ('V' if m else 'O') + full
        if key not in makers:
            makers[key] = None; n = f'm{len(makers)}'; x = maker(inner, ns)
            if m: makers[key] = (n, f'pub fn {n}(mut r: t3.fuzz.R, w: [str]) -> Vec<{full}> {{ let out: Vec<{full}> = []; ' + (f'for _ in 0..r.below(4) {{ out.push({x}) }}; ' if x else '') + 'out }')
            else: makers[key] = (n, f'pub fn {n}(mut r: t3.fuzz.R, w: [str]) -> Option<{full}> {{ ' + (f'if r.yes() {{ .Some({x}) }} else {{ .None }}' if x else '.None') + ' }')
            order.append(key)
        elif makers[key] is None: return f'Vec.new<{full}>()' if m else f'(Option.None as Option<{full}>)' if False else None
        return f'{makers[key][0]}(mut r, w)'
    if t.startswith('(') and t.endswith(')'):
        xs = [maker(x, ns) for x in split(t[1:-1])]
        return None if None in xs else '(' + ', '.join(xs) + ')'
    if r in types:
        if A.simple: return None
        key = 'T' + r
        if key not in makers:
            makers[key] = None; kind, body, home = types[r]; n = f'm{len(makers)}'; code = None
            if kind == 'struct':
                fs = []
                for f in split(body):
                    fm = re.match(r'(?:pub |priv )?(\w+): (.*)$', f)
                    if not fm: fs = None; break
                    ty, _, dflt = fm.group(2).partition(' = '); x = maker(ty, home)
                    if x is None and dflt: continue
                    if x is None: fs = None; break
                    fs.append(f'{fm.group(1)}: {x}')
                if fs is not None: code = f'{r} {{ {", ".join(fs)} }}'
            else:
                arms = []
                for v in split(body):
                    vm = re.match(r'(\w+)\s*(\{.*\}|\(.*\))?$', v)
                    if not vm: continue
                    if not vm.group(2): arms.append(f'{r}.{vm.group(1)}'); continue
                    b = split(vm.group(2)[1:-1]); brace = vm.group(2)[0] == '{'; xs = [maker(x.split(':', 1)[1] if brace else x, home) for x in b]
                    if None in xs: continue
                    arms.append(f'{r}.{vm.group(1)}' + (' { ' + ', '.join(f'{x.split(":")[0].strip()}: {y}' for x, y in zip(b, xs)) + ' }' if brace else '(' + ', '.join(xs) + ')'))
                if arms: code = f'match r.below({len(arms)}) {{ ' + ', '.join(f'{i if i + 1 < len(arms) else "_"} => {a}' for i, a in enumerate(arms)) + ' }'
            if code: makers[key] = (n, f'pub fn {n}(mut r: t3.fuzz.R, w: [str]) -> {r} {{ {code} }}'); order.append(key)
        return f'{makers[key][0]}(mut r, w)' if makers[key] else None
    return None
def qualify(t, ns):
    t = t.strip(); m = re.fullmatch(r'(Vec|Option)<(.*)>', t)
    if m: q = qualify(m.group(2), ns); return q and f'{m.group(1)}<{q}>'
    if t.startswith('('): qs = [qualify(x, ns) for x in split(t[1:-1])]; return None if None in qs else '(' + ', '.join(qs) + ')'
    if t in ('str', 'bool', 'u8', 'i64', 'u64', 'f64', 'u32', 'i32', 'u16', 'std.json.Value', 'std.bytes.Bytes'): return t
    r = resolve(t, ns); return r if r in types or r == 't3.V' else None

tests, left = [], []
for ns, name, params, clock, fails, lits, file, line, view in fns:
    full = name if name.startswith('t3.') else f'{ns}.{name}'
    if A.only and A.only not in full: continue
    if A.skip and re.search(A.skip, full): continue
    pre, args, text, ok = [], [], None, True
    for k, p in enumerate(split(params)):
        mut = p.startswith('mut '); p = re.sub(r'^(mut|move) ', '', p)
        if ':' not in p: ok = False; break
        ty = p.split(':', 1)[1].partition(' = ')[0].strip(); a = f'a{k}'
        if ty == 'u64': x = f'r.below({text}.len + 1)' if text else 'r.below(80)'
        elif ty == '[u8]': x = 'r.bytes(w)'
        elif ty == 'std.json.Cursor': pre.append(f'let b{k} = r.json(w, 4)'); x = f'std.json.Cursor.new(std.bytes.of_str(b{k}))'
        elif re.fullmatch(r'\[(.*)\]', ty) and ty not in ('[u16]', '[u32]') and ';' not in ty: x = maker(f'Vec<{ty[1:-1]}>', ns)
        elif ty in ('[u16]', 'Vec<u16>'): x = 't3.rank.units(r.text(w))'
        else: x = maker(ty, ns)
        if x is None: left.append((full, ty)); ok = False; break
        pre.append(f'let {a} = {x}')
        if ty in ('str', '[u8]', 'Vec<u8>', '[u16]'): text = a if ty == 'str' else f'{a}.view_of()'
        if A.deep and ty == 'str': pre.append(f'let {a}_ = {a}[0..{a}.floor_char_boundary(12)].clone(); {a} = std.text.repeat({a}_, 9000)' if ns else '')
        args.append(('mut ' if mut else '') + a + ('.view_of()' if ty.startswith('[') else ''))
    if not ok: continue
    call = f'{full}({", ".join(args)})'
    # A method of a type is called by its full name all the same.
    line_ = f'try {{ let _ = {call}? }} catch {{ _ => {{}} }}' if fails else f'let _ = {call}'
    if clock: line_ = f'provide {{ std.sys.Host }} {{ {line_} }}'
    w = ', '.join(f'"{x}"' for x in lits) or '"x"'
    dbg = ' '.join(f'let _ = dbg({a.replace("mut ", "").replace(".view_of()", "")}.clone());' for a in args) if A.show else ''
    tests.append((full, f'test "{full} {file}:{line}" {{\n    let words: [str; {max(1, len(lits))}] = [{w}]\n    let w = words[0..words.len]\n    let r = t3.fuzz.R {{ n: {A.seed * 7919 + len(tests) + 1} }}\n    for _ in 0..{8 if A.deep else A.rounds} {{\n        ' + '\n        '.join(x for x in pre if x) + (f'\n        {dbg}' if dbg else '') + f'\n        {line_}\n    }}\n}}\n'))
SIZE = 60
open(f'{A.out}/src/fuzz_makers.blood', 'w').write('namespace t3.fuzz_makers\n' + '\n'.join(makers[k][1] for k in order if makers[k]) + '\n')
for i in range(0, len(tests), SIZE):
    body = '\n'.join(t for _, t in tests[i:i + SIZE]); body = re.sub(r'(?<![\w.])(m\d+)\(mut r, w\)', r't3.fuzz_makers.\1(mut r, w)', body)
    open(f'{A.out}/src/fuzz_all{i // SIZE}_tests.blood', 'w').write(f'namespace t3.fuzz_all{i // SIZE}\n\n{body}')
print(f'{len(tests)} of {len(fns)} functions; not made: {len(left)}', file=sys.stderr)
print(collections.Counter(t for _, t in left).most_common(30), file=sys.stderr)

env = dict(os.environ, BLOOD_TEST_TIMEOUT_MS='10000', BLOOD_NO_VERDICT_CACHE='1')
r = subprocess.run([BLOOD, 'check'], cwd=A.out, capture_output=True, text=True); log = r.stdout + r.stderr
if 'ok: check' not in log:
    # A made-up call the checker refuses (a borrowed or linear value) is left out.
    bad = collections.Counter(re.findall(r'\((t3\.fuzz_\w+\.[^)]*)\) at src/', log)); print('refused by the checker:', len(bad), file=sys.stderr); open(A.out + '/check.txt', 'w').write(log)
traps, ran = {}, 0
for i in range(0, len(tests), SIZE * 5):
    names = [f't3.fuzz_all{k}' for k in range(i // SIZE, min(i // SIZE + 5, (len(tests) + SIZE - 1) // SIZE))]
    out = subprocess.run([BLOOD, 'test', '--all-reaching', *(['--show-output'] if A.show else []), *names], cwd=A.out, capture_output=True, text=True, env=env); out = out.stdout + out.stderr
    open(f'{A.out}/run{i // SIZE}.txt', 'w').write(out)
    m = re.search(r'executed=(\d+)', out); ran += int(m.group(1)) if m else 0
    if not m or 'refused request' in out: print(out[-1500:]); sys.exit(1)
    for part in re.split(r'(?m)^(?=t3\.fuzz_all\d+\.)', out)[1:]:
        name = part.split(' (depth')[0].split('.', 2)[2]
        t = re.search(r'blood trap: (.*)', part) or re.search(r'(?m)^  (?:crash|timeout|fail).*', part)
        if t: at = re.search(r'at (\S+?:\d+)', t.group(0)); traps.setdefault((at.group(1) if at else t.group(0).strip()[:60] + ' ' + name, re.sub(r'(index|len|for len) \d+', r'\1 N', t.group(0))[:160]), []).append(name)
print(f'{ran} functions run, {len(traps)} places trap')
for (at, what), names in sorted(traps.items()): print(f'{what}\n    {len(names)}: {"; ".join(names[:4])}')
