"""Measure fixed CLI work using wall time and child CPU time in alternating pairs."""
import argparse
import json
import os
from pathlib import Path
import resource
import statistics
import subprocess
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('baseline', type=Path)
parser.add_argument('candidate', type=Path)
parser.add_argument('cases', type=Path)
parser.add_argument('output', type=Path)
parser.add_argument('--cpu', type=int, default=3)
parser.add_argument('--pairs', type=int, default=4)
args = parser.parse_args()
os.sched_setaffinity(0, {args.cpu})
expectations = json.loads((args.cases / 'checks.json').read_text())
results = {name: [] for name in expectations}
for pair in range(args.pairs):
    for index, (name, expected) in enumerate(expectations.items()):
        order = ['baseline', 'candidate'] if (pair + index) % 2 == 0 else ['candidate', 'baseline']
        trial = {'order': order}
        for label in order:
            before = resource.getrusage(resource.RUSAGE_CHILDREN)
            started = time.perf_counter()
            run = subprocess.run(['node', str(getattr(args, label).resolve()), str((args.cases / (name + '.sb3')).resolve()),
                                  '--fps', '30', '--print-list', 'output'], capture_output=True, text=True, timeout=60, check=True)
            wall_ms = (time.perf_counter() - started) * 1000
            after = resource.getrusage(resource.RUSAGE_CHILDREN)
            assert run.stdout.splitlines() == expected, (name, label, run.stdout, expected)
            cpu_ms = ((after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime)) * 1000
            trial[label] = {'wall_ms': wall_ms, 'cpu_ms': cpu_ms, 'output_matches': True}
        results[name].append(trial)
        args.output.write_text(json.dumps(results, indent=2) + '\n')
        print(pair + 1, name, {label: {key: round(value, 2) for key, value in trial[label].items() if key.endswith('_ms')} for label in order}, flush=True)
for name, trials in results.items():
    print(name, {metric: {label: statistics.median(trial[label][metric] for trial in trials) for label in ('baseline', 'candidate')} for metric in ('wall_ms', 'cpu_ms')})
