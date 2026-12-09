"""Create two fresh dynamic Scratch workloads, verify Python oracles and time paired CLIs."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import random
import statistics
import subprocess
import time
import zipfile

def lit(v):
    return [1, [4, str(v)]]

def var(name):
    return [3, [12, name, name], [4, '0']]

class Script:

    def __init__(self):
        self.blocks = {}

    def block(self, op, inputs=None, fields=None, **kw):
        k = 'b' + str(len(self.blocks))
        inputs = inputs or {}
        self.blocks[k] = dict(opcode=op, inputs=inputs, fields=fields or {}, next=None, parent=None, shadow=False, topLevel=False, **{})
        self.blocks[k].update(kw)
        for v in inputs.values():
            if isinstance(v[1], str) and v[1] in self.blocks:
                self.blocks[v[1]]['parent'] = k
        return k

    def chain(self, *stack):
        for x, y in zip(stack, stack[1:]):
            self.blocks[x]['next'] = y
            self.blocks[y]['parent'] = x
        return stack[0]

    def op(self, op, x, y):
        return [2, self.block('operator_' + op, {'NUM1': x, 'NUM2': y})]

    def set(self, name, val):
        return self.block('data_setvariableto', {'VALUE': val}, {'VARIABLE': [name, name]})

    def append(self, val):
        return self.block('data_addtolist', {'ITEM': val}, {'LIST': ['output', 'output']})

    def repeat(self, n, *body):
        return self.block('control_repeat', {'TIMES': lit(n), 'SUBSTACK': [2, self.chain(*body)]})

    def stamp(self, name):
        return self.block('event_whenbroadcastreceived', fields={'BROADCAST_OPTION': [name, name]}, topLevel=True)

    def flag(self):
        return self.block('event_whenflagclicked', topLevel=True, x=0, y=0)

    def warp_call(self, *body):
        mutation = dict(tagName='mutation', children=[], proccode='run simulation', argumentids='[]', argumentnames='[]', argumentdefaults='[]', warp='true')
        proto = self.block('procedures_prototype', mutation=mutation, shadow=True)
        self.chain(self.block('procedures_definition', {'custom_block': [1, proto]}, topLevel=True, x=180, y=100), *body)
        return self.block('procedures_call', mutation=mutation)

def inventory(n):
    """Transfer bounded stock between 257 bins; each choice and quantity depends on evolving data."""
    s = Script()
    size = 257
    initial = [(i * 71 + 91) % 211 + 10 for i in range(size)]

    def get(pos):
        return [2, s.block('data_itemoflist', {'INDEX': var(pos)}, {'LIST': ['stock', 'stock']})]

    def put(pos, val):
        return s.block('data_replaceitemoflist', {'INDEX': var(pos), 'ITEM': val}, {'LIST': ['stock', 'stock']})
    op = s.op
    transfer = [s.set('state', op('mod', op('add', op('multiply', var('state'), lit(75)), lit(73)), lit(65521))), s.set('from', op('add', op('mod', var('state'), lit(size)), lit(1))), s.set('to', op('add', op('mod', op('add', var('from'), op('mod', var('state'), lit(29))), lit(size)), lit(1))), s.set('amount', op('add', op('mod', var('state'), lit(7)), lit(1))), s.block('control_if', {'CONDITION': [2, s.block('operator_gt', {'OPERAND1': var('amount'), 'OPERAND2': get('from')})], 'SUBSTACK': [2, s.set('amount', get('from'))]}), put('from', op('subtract', get('from'), var('amount'))), put('to', op('add', get('to'), var('amount'))), s.set('volume', op('add', var('volume'), var('amount')))]
    dump = s.repeat(size, s.set('from', op('add', var('from'), lit(1))), s.append(get('from')))
    s.chain(s.flag(), s.warp_call(s.repeat(n, *transfer), s.append(var('volume')), s.set('from', lit(0)), dump))
    stock = initial.copy()
    state = 9982
    volume = 0
    for _ in range(n):
        state = (state * 75 + 73) % 65521
        f = state % size
        t = (f + 1 + state % 29) % size
        qty = min(stock[f], 1 + state % 7)
        stock[f] -= qty
        stock[t] += qty
        volume += qty
    assert sum(stock) == sum(initial)
    return (s, {'state': 9982, 'from': 0, 'to': 0, 'amount': 0, 'volume': 0}, {'stock': initial}, {}, [str(volume), *(str(v) for v in stock)])

def events(n):
    """One changing input drives two broadcast receivers with disjoint persistent states."""
    s = Script()
    op = s.op
    name = 'input sample'
    send = s.block('event_broadcastandwait', {'BROADCAST_INPUT': [1, [11, name, name]]})
    s.chain(s.flag(), s.repeat(n, s.set('impulse', op('mod', op('add', op('multiply', var('impulse'), lit(47)), lit(19)), lit(4093))), send), s.append(var('position')), s.append(var('energy')), s.append(var('arrivals')))
    s.chain(s.stamp(name), s.set('position', op('mod', op('add', op('multiply', var('position'), lit(5)), var('impulse')), lit(8191))))
    s.chain(s.stamp(name), s.set('energy', op('mod', op('add', var('energy'), op('multiply', var('impulse'), var('impulse'))), lit(131071))), s.set('arrivals', op('add', var('arrivals'), lit(1))))
    impulse = 11
    position = 37
    energy = 17
    for _ in range(n):
        impulse = (impulse * 47 + 19) % 4093
        position = (position * 5 + impulse) % 8191
        energy = (energy + impulse * impulse) % 131071
    return (s, {'impulse': 11, 'position': 37, 'energy': 17, 'arrivals': 0}, {}, {name: name}, list(map(str, (position, energy, n))))

def make_file(where, model):
    s, initial, lists, casts, expected = model
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><path fill="#fff" d="M0 0h2v2H0z"/></svg>'
    asset = hashlib.md5(svg).hexdigest()
    stage = {'isStage': True, 'name': 'Stage', 'variables': {k: [k, v] for k, v in initial.items()}, 'lists': {k: [k, v] for k, v in {'output': [], **lists}.items()}, 'broadcasts': casts, 'blocks': s.blocks, 'comments': {}, 'currentCostume': 0, 'costumes': [{'name': 'Backdrop', 'assetId': asset, 'md5ext': asset + '.svg', 'dataFormat': 'svg', 'rotationCenterX': 1, 'rotationCenterY': 1, 'bitmapResolution': 1}], 'sounds': [], 'volume': 100, 'layerOrder': 0, 'tempo': 60, 'videoTransparency': 50, 'videoState': 'on', 'textToSpeechLanguage': None}
    project = {'targets': [stage], 'monitors': [], 'extensions': [], 'meta': {'semver': '3.0.0', 'vm': '0.2.0', 'agent': 'Glaucus fixed-work verification'}}
    with zipfile.ZipFile(where, 'w') as z:
        for name, data in [('project.json', json.dumps(project, separators=(',', ':')).encode()), (asset + '.svg', svg)]:
            z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data, compress_type=zipfile.ZIP_DEFLATED)
    return expected

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--base', type=Path, required=True)
    p.add_argument('--candidate', type=Path)
    p.add_argument('--xyo', type=Path)
    p.add_argument('--out', required=True, type=Path)
    p.add_argument('--cpu', type=int, default=5)
    p.add_argument('--pairs', type=int, default=6)
    p.add_argument('--inventory', type=int, default=2500000)
    p.add_argument('--events', type=int, default=400000)
    p.add_argument('--stock-workloads', type=Path, help='Optional directory of previously published changing_digest_2400000.sb3 and rolling_table_115200000.sb3, and its results.json')
    a = p.parse_args()
    if a.candidate and a.pairs % 2:
        raise ValueError('Choose an even number of pairs')
    os.sched_setaffinity(0, {a.cpu})
    a.out.mkdir(parents=True, exist_ok=False)
    base = a.base.resolve()
    cand = a.candidate.resolve() if a.candidate else None
    cases = {}
    for name, f, n in [('inventory', inventory, a.inventory), ('events', events, a.events)]:
        path = (a.out / (name + '.sb3')).resolve()
        expected = make_file(path, f(n))
        cases[name] = {'path': path, 'expected': expected, 'iterations': n}
    if a.stock_workloads:
        stock = a.stock_workloads.resolve()
        prior = json.loads((stock / 'results.json').read_text())
        for name in ['changing_digest_2400000', 'rolling_table_115200000']:
            ref = prior['cases'][name]
            path = stock / (name + '.sb3')
            assert ref['sha256'] == hashlib.sha256(path.read_bytes()).hexdigest()
            cases[name] = {'path': path, 'expected': ref['expected_output'], 'iterations': ref['iterations']}
    labels = ['base', 'candidate'] if cand else ['base']
    entries = {'base': ['node', str(base / 'glaucus.cjs')]}
    if cand:
        entries['candidate'] = ['node', str(cand / 'glaucus.cjs')]
    if a.xyo:
        labels.append('xyo')
        entries['xyo'] = [str(a.xyo.resolve()), 'run']
    report = {'started_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'cpu': a.cpu, 'pairs': a.pairs, 'complete': False, 'timing': 'process launch through exit, milliseconds', 'xyo_mode': 'hotspot' if a.xyo else None, 'cases': {}, 'runs': [], 'source_sha256': {k: hashlib.sha256(Path(cmd[0] if k == 'xyo' else cmd[1]).read_bytes()).hexdigest() for k, cmd in entries.items()}}
    for name, case in cases.items():
        report['cases'][name] = {'expected': case['expected'], 'iterations': case['iterations'], 'sha256': hashlib.sha256(case['path'].read_bytes()).hexdigest()}

    def save():
        path = a.out / 'trials.json'
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(report, indent=2) + '\n')
        tmp.replace(path)
    for i in range(a.pairs):
        names = list(cases)
        random.Random(16531 + i).shuffle(names)
        for name in names:
            case = cases[name]
            order = labels[:2] if (i + list(cases).index(name)) % 2 == 0 else labels[:2][::-1]
            if len(labels) == 3:
                order.insert((i + list(cases).index(name)) % 3, labels[2])
            for label in order:
                env = os.environ.copy()
                if label == 'xyo':
                    env = {k: v for k, v in env.items() if not k.startswith('XYO_')}
                    env['XYO_JIT_MODE'] = 'hotspot'
                args = [*entries[label], str(case['path']), '--fps', '30', '--print-list', 'output']
                start = time.perf_counter_ns()
                r = subprocess.run(args, capture_output=True, text=True, timeout=180, env=env, check=True)
                wall = (time.perf_counter_ns() - start) / 1000000.0
                if r.stdout.splitlines() != case['expected']:
                    raise AssertionError((name, label, r.stdout[:700], case['expected'][:20]))
                report['runs'].append({'round': i + 1, 'case': name, 'label': label, 'wall_ms': wall, 'output_matches': True, 'output_sha256': hashlib.sha256(r.stdout.encode()).hexdigest()})
                save()
                print(i + 1, name, label, round(wall, 2), flush=True)
    report['summary'] = {}
    for name in cases:
        vals = {l: [r['wall_ms'] for r in report['runs'] if r['label'] == l and r['case'] == name] for l in labels}
        med = {l: statistics.median(x) for l, x in vals.items()}
        report['summary'][name] = {'median_ms': med, 'range_ms': {k: [min(v), max(v)] for k, v in vals.items()}}
        if cand:
            report['summary'][name].update(speedup=med['base'] / med['candidate'], candidate_faster_pairs=sum((v < t for v, t in zip(vals['candidate'], vals['base']))))
    report['complete'] = True
    save()
if __name__ == '__main__':
    main()
