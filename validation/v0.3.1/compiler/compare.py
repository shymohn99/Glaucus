"""Time fresh Scratch CLI processes against independently computed outputs."""

import argparse
import datetime
import hashlib
import itertools
import json
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess
import time


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def catalogue():
    seen = {}
    checksum = 0
    for i in range(8000):
        key = 'event-' + str(i * 37 % 4000)
        position = seen.setdefault(key, len(seen) + 1)
        checksum += position
    return [str(len(seen)), str(checksum), next(iter(seen)), next(reversed(seen))]


def records():
    checksum = 17
    for row in range(1, 2000001):
        checksum = (33 * checksum + row) % 1048583
    return [str(checksum), '2000000']


def fractional():
    # All inputs and operations are exact multiples of one eighth.
    cells = [((i * i * 17 + 2 * i + 5) % 97) * 8 for i in range(17)]
    coordinate = 22
    for step in range(24000000):
        i = step % len(cells)
        coordinate = (3 - cells[i] - coordinate) % (509 * 8)
        cells[i] = coordinate
    return [str(v // 8) if v % 8 == 0 else str(v / 8) for v in [coordinate, *cells]]


FIXTURES = {
    'catalogue': ('event-catalogue-4000.sb3', catalogue),
    'records': ('record-stream.sb3', records),
    'fractional': ('fractional-motion.sb3', fractional),
}


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--glaucus', type=Path, required=True, help='Path to the Glaucus CLI file')
    parser.add_argument('--previous', type=Path, help='Path to the comparison Glaucus CLI file')
    parser.add_argument('--xyo', type=Path, help='Path to the xyo executable')
    parser.add_argument('--xyo-mode', choices=['hotspot', 'default'], default='hotspot')
    parser.add_argument('--cases', nargs='+', choices=FIXTURES, default=list(FIXTURES))
    parser.add_argument('--rounds', type=int, default=6)
    parser.add_argument('--cpu', type=int, help='Optional Linux logical CPU index')
    parser.add_argument('--output', type=Path, default=Path('comparison.json'))
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error('rounds must be at least one')
    if args.cpu is not None:
        if not hasattr(os, 'sched_setaffinity'):
            parser.error('CPU pinning requires Linux')
        os.sched_setaffinity(0, {args.cpu})

    node = shutil.which('node')
    if node is None:
        parser.error('node must be on PATH')
    executables = {'glaucus': args.glaucus.resolve()}
    if args.previous:
        executables['previous'] = args.previous.resolve()
    if args.xyo:
        executables['xyo'] = args.xyo.resolve()

    now = lambda: datetime.datetime.now(datetime.timezone.utc).isoformat()
    report = {
        'started_utc': now(),
        'node': subprocess.check_output([node, '--version'], text=True).strip(),
        'platform': platform.platform(),
        'cpu': args.cpu,
        'xyo_mode': args.xyo_mode if args.xyo else None,
        'rounds': args.rounds,
        'engine_sha256': {label: sha256(path) for label, path in executables.items()},
        'project_options': ['--fps', '30', '--print-list', 'output'],
        'cases': {},
    }
    cases = {}
    inputs = Path(__file__).resolve().parent / 'inputs'
    for name in args.cases:
        file_name, oracle = FIXTURES[name]
        path = inputs / file_name
        expected = oracle()
        cases[name] = path, expected
        report['cases'][name] = {
            'file': file_name, 'sha256': sha256(path), 'expected': expected, 'samples': [],
        }

    orders = list(itertools.permutations(executables))
    clean_env = {k: v for k, v in os.environ.items() if not k.startswith('XYO_')}
    for i in range(args.rounds):
        for case_number, (name, (path, expected)) in enumerate(cases.items()):
            order = orders[(i + case_number) % len(orders)]
            row = {'order': list(order), 'wall_ms': {}}
            for label in order:
                exe = executables[label]
                env = clean_env.copy()
                if label == 'xyo':
                    cmd = [str(exe), 'run']
                    if args.xyo_mode == 'hotspot':
                        env['XYO_JIT_MODE'] = 'hotspot'
                else:
                    cmd = [node, str(exe)]
                cmd += [str(path), *report['project_options']]
                started = time.perf_counter_ns()
                result = subprocess.run(cmd, check=True, capture_output=True, text=True,
                                        cwd=exe.parent, env=env, timeout=180)
                elapsed_ms = (time.perf_counter_ns() - started) / 1e6
                if result.stdout.splitlines() != expected:
                    raise ValueError((name, label, result.stdout.splitlines(), expected))
                row['wall_ms'][label] = elapsed_ms
            row['all_outputs_match_reference'] = True
            report['cases'][name]['samples'].append(row)
            print(f'{name}, round {i+1}', row['wall_ms'], flush=True)
            args.output.write_text(json.dumps(report, indent=2) + '\n')
    for name, case in report['cases'].items():
        timings = [sample['wall_ms'] for sample in case['samples']]
        case['medians_ms'] = {label: statistics.median(r[label] for r in timings)
                              for label in executables}
        print(name, case['medians_ms'])
    report['finished_utc'] = now()
    args.output.write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    run()
