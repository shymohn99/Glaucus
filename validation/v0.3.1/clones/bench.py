"""Time the two Glaucus CLIs with counterbalanced order and check every project output."""

import argparse
import json
import os
import random
import statistics
import subprocess
import time
from pathlib import Path


def measure(cli, project, expected):
    start = time.perf_counter()
    run = subprocess.run(
        ["node", str(cli.resolve()), str(project), "--fps", "30", "--print-list", "output"],
        capture_output=True, text=True, timeout=30, check=True,
    )
    elapsed = (time.perf_counter() - start) * 1000
    if run.stdout.splitlines() != expected:
        raise ValueError(f"{project.name} returned {run.stdout!r}, expected {expected!r}")
    return elapsed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--cpu", type=int, default=3)
    parser.add_argument("--rounds", type=int, default=8)
    args = parser.parse_args()
    os.sched_setaffinity(0, {args.cpu})
    directory = Path(__file__).resolve().parent
    expected = json.loads((directory / "checks.json").read_text())
    data = {case: [] for case in expected}
    cases = list(expected)
    rng = random.Random(8841)
    for i in range(args.rounds):
        rng.shuffle(cases)
        for case in cases:
            order = ["baseline", "candidate"]
            if (i + list(expected).index(case)) % 2:
                order.reverse()
            trial = {"order": order}
            for label in order:
                trial[label] = measure(getattr(args, label), directory / f"{case}.sb3", expected[case])
            data[case].append(trial)
    result = {}
    for case, trials in data.items():
        result[case] = {"raw": trials}
        for label in ("baseline", "candidate"):
            result[case][label] = statistics.median(trial[label] for trial in trials)
    args.output.write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
