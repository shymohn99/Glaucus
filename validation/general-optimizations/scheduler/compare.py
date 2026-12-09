"""Verify stateful sensor projects and compare fresh CLI processes on one CPU."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import resource
import statistics
import subprocess
import time


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('cases', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--xyo', type=Path)
    parser.add_argument('--cpu', type=int, default=3)
    parser.add_argument('--pairs', type=int, default=4)
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    if args.pairs % 2:
        raise ValueError('Use an even number of pairs for balanced baseline/candidate order')
    os.sched_setaffinity(0, {args.cpu})
    expected = json.loads((args.cases / 'checks.json').read_text())
    entries = {'baseline': ['node', str(args.baseline.resolve())],
               'candidate': ['node', str(args.candidate.resolve())]}
    if args.xyo:
        entries['xyo_hotspot'] = [str(args.xyo.resolve()), 'run']
    sources = {}
    runtime_files = ['glaucus.cjs', 'loop-plans.cjs', 'fixed-point.cjs', 'marker-loops.cjs', 'native-plan.cjs', 'native-warp.c']
    for label in ('baseline', 'candidate'):
        sources[label] = {name: sha256(getattr(args, label).resolve().parent / name) for name in runtime_files}
    if args.xyo:
        sources['xyo_hotspot'] = {'executable': sha256(args.xyo)}
    report = {'started_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
              'complete': False, 'cpu': args.cpu, 'pairs': args.pairs, 'fps': 30,
              'node': subprocess.check_output(['node', '--version'], text=True).strip(),
              'timing': 'Fresh process launch through exit, plus child user and system CPU time',
              'sources_sha256': sources, 'cases': {}, 'runs': []}
    for name, values in expected.items():
        report['cases'][name] = {'project_sha256': sha256(args.cases / (name + '.sb3')), 'expected_output': values}
    if args.resume:
        existing = json.loads(args.output.read_text())
        assert existing['cases'] == report['cases']
        assert existing['cpu'] == args.cpu and existing['pairs'] == args.pairs
        for label, hashes in sources.items():
            assert existing['sources_sha256'][label] == hashes
        report = existing
        report['resumed_utc'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
        report['resumed_engines'] = list(entries)
    completed = {(row['pair'], row['case'], row['engine']) for row in report['runs']}

    def save():
        temporary = args.output.with_suffix('.tmp')
        temporary.write_text(json.dumps(report, indent=2) + '\n')
        temporary.replace(args.output)

    save()
    for pair in range(args.pairs):
        for index, (name, values) in enumerate(expected.items()):
            order = ['baseline', 'candidate'] if (pair + index) % 2 == 0 else ['candidate', 'baseline']
            if args.xyo:
                order.insert((pair + index) % 3, 'xyo_hotspot')
            for label in order:
                if (pair + 1, name, label) in completed:
                    continue
                environment = os.environ.copy()
                if label == 'xyo_hotspot':
                    environment = {key: value for key, value in environment.items() if not key.startswith('XYO_')}
                    environment['XYO_JIT_MODE'] = 'hotspot'
                command = [*entries[label], str((args.cases / (name + '.sb3')).resolve()), '--fps', '30', '--print-list', 'output']
                before = resource.getrusage(resource.RUSAGE_CHILDREN)
                started = time.perf_counter()
                run = subprocess.run(command, capture_output=True, text=True, timeout=120, check=True, env=environment)
                wall_ms = (time.perf_counter() - started) * 1000
                after = resource.getrusage(resource.RUSAGE_CHILDREN)
                output = run.stdout.splitlines()
                cpu_ms = ((after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime)) * 1000
                result = {'pair': pair + 1, 'case': name, 'engine': label, 'order': order,
                          'wall_ms': wall_ms, 'cpu_ms': cpu_ms, 'output': output, 'output_matches': output == values}
                report['runs'].append(result)
                save()
                if output != values:
                    raise AssertionError((name, label, output, values))
                print(pair + 1, name, label, round(wall_ms, 2), round(cpu_ms, 2), flush=True)

    report['summary'] = {}
    for name in expected:
        results = {label: [row for row in report['runs'] if row['case'] == name and row['engine'] == label] for label in entries}
        report['summary'][name] = {
            'median_ms': {metric: {label: statistics.median(row[metric] for row in rows) for label, rows in results.items()}
                          for metric in ('wall_ms', 'cpu_ms')},
            'candidate_faster_than_baseline_pairs': {
                metric: sum(candidate[metric] < baseline[metric] for candidate, baseline in zip(results['candidate'], results['baseline']))
                for metric in ('wall_ms', 'cpu_ms')}
        }
    report['complete'] = True
    report['finished_utc'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    save()


if __name__ == '__main__':
    main()
