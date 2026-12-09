"""Pair a candidate Glaucus runtime with its baseline and xyo-cpp on changing-state applications."""

import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess
import time


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', type=Path, required=True)
    parser.add_argument('--candidate', type=Path, required=True)
    parser.add_argument('--xyo', type=Path, required=True)
    parser.add_argument('--inputs', type=Path, default=Path(__file__).parent/'inputs')
    parser.add_argument('--xyo-modes', nargs='+', choices=['hotspot', 'default'], default=['hotspot', 'default'])
    parser.add_argument('--pairs', type=int, default=6)
    parser.add_argument('--cpu', type=int)
    parser.add_argument('--out', type=Path, default=Path('comparisons.json'))
    args = parser.parse_args()
    if args.pairs < 2 or args.pairs % 2:
        parser.error('Use a positive even pair count.')
    if args.cpu is not None:
        os.sched_setaffinity(0, {args.cpu})
    node = shutil.which('node')
    paths = {'base': args.base.resolve(), 'candidate': args.candidate.resolve(), 'xyo': args.xyo.resolve()}
    opponents = ['base'] + ['xyo_'+mode for mode in args.xyo_modes]
    clean_env = {k: v for k, v in os.environ.items() if not k.startswith('XYO_')}
    oracle = json.loads((args.inputs/'expected.json').read_text())
    modules = ['glaucus.cjs', 'loop-plans.cjs', 'fixed-point.cjs', 'marker-loops.cjs',
               'native-plan.cjs', 'native-warp.c']
    module_hashes = {label: {name: sha(paths[label].parent/name) for name in modules}
                     for label in ['base', 'candidate']}
    config = {
        'started_utc': utc(),
        'node': subprocess.check_output([node, '--version'], text=True).strip(),
        'kernel': platform.release(), 'cpu': args.cpu,
        'cpu_model': next((line.split(':', 1)[1].strip() for line in open('/proc/cpuinfo')
                           if line.startswith('model name')), None),
        'cli_sha256': {label: sha(path) for label, path in paths.items()},
        'runtime_file_sha256': module_hashes,
        'pairs': args.pairs, 'fps': 30,
        'xyo_modes': args.xyo_modes,
        'method': 'For every application and opponent, alternate candidate-first and opponent-first fresh-process pairs. Measure startup, loading, compilation, execution, complete output and exit. Every result must equal the independently computed Python output before accepting its timing.',
    }
    report = {'config': config, 'cases': {}}
    for name, fixture in oracle.items():
        report['cases'][name] = {**fixture, 'comparisons': {opponent: {'pairs': []} for opponent in opponents}}
        assert sha(args.inputs/(name+'.sb3')) == fixture['sha256']

    for index in range(args.pairs):
        for case_index, (name, fixture) in enumerate(oracle.items()):
            for opponent_index, opponent in enumerate(opponents):
                order = ['candidate', opponent] if (index+case_index+opponent_index)%2 == 0 else [opponent, 'candidate']
                row = {'order': order, 'utc': utc(), 'wall_ms': {}, 'output_sha256': {}}
                for label in order:
                    env = clean_env.copy()
                    if label.startswith('xyo_'):
                        exe = paths['xyo']
                        command = [str(exe), 'run']
                        if label == 'xyo_hotspot':
                            env['XYO_JIT_MODE'] = 'hotspot'
                    else:
                        exe = paths[label]
                        command = [node, str(exe)]
                    command += [str((args.inputs/(name+'.sb3')).resolve()), '--fps', '30', '--print-list', 'output']
                    started = time.perf_counter_ns()
                    proc = subprocess.run(command, cwd=exe.parent, env=env, capture_output=True,
                                          text=True, check=True, timeout=120)
                    elapsed = (time.perf_counter_ns()-started)/1e6
                    if proc.stdout.splitlines() != fixture['expected']:
                        raise AssertionError((name, label, proc.stdout, fixture['expected']))
                    row['wall_ms'][label] = elapsed
                    row['output_sha256'][label] = hashlib.sha256(proc.stdout.encode()).hexdigest()
                row['all_outputs_match_reference'] = True
                pair = report['cases'][name]['comparisons'][opponent]
                pair['pairs'].append(row)
                pair['median_ms'] = {label: statistics.median(r['wall_ms'][label] for r in pair['pairs']) for label in order}
                pair['candidate_speedup'] = pair['median_ms'][opponent]/pair['median_ms']['candidate']
                pair['candidate_wins'] = sum(r['wall_ms'][opponent]>r['wall_ms']['candidate'] for r in pair['pairs'])
                print(index+1, name, opponent, row['wall_ms'], flush=True)
                args.out.write_text(json.dumps(report, indent=2)+'\n')
    report['finished_utc'] = utc()
    report['source_hashes_unchanged'] = module_hashes == {
        label: {name: sha(paths[label].parent/name) for name in modules}
        for label in ['base', 'candidate']}
    report['source_hashes_unchanged'] &= config['cli_sha256'] == {
        label: sha(path) for label, path in paths.items()}
    args.out.write_text(json.dumps(report, indent=2)+'\n')
    for name, case in report['cases'].items():
        for opponent, comparison in case['comparisons'].items():
            print(name, opponent, comparison['median_ms'], comparison['candidate_speedup'])


if __name__ == '__main__':
    run()
