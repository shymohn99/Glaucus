"""Compare the same changing particle simulation in fresh CLI processes."""

import argparse
import datetime
import hashlib
import itertools
import json
import os
from pathlib import Path
import statistics
import subprocess
import time


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--xyo", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cpu", type=int, default=6)
    parser.add_argument("--xyo-mode", choices=("hotspot", "default"), default="hotspot")
    args = parser.parse_args()
    directory = Path(__file__).resolve().parent
    project = directory / "particles.sb3"
    reference = json.loads((directory / "particles.json").read_text())
    assert digest(project) == reference["sha256"]
    os.sched_setaffinity(0, {args.cpu})
    commands = {
        "base": ["node", str(args.base.resolve() / "glaucus.cjs")],
        "candidate": ["node", str(args.candidate.resolve() / "glaucus.cjs")],
    }
    if args.xyo:
        commands["xyo"] = [str(args.xyo.resolve()), "run"]
    engines = {label: digest(Path(command[0] if label == "xyo" else command[1]))
               for label, command in commands.items()}
    report = dict(started_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  cpu=args.cpu, xyo_mode=args.xyo_mode, engines=engines,
                  source_sha256={label: {file: digest(path.resolve() / file)
                                         for file in ("glaucus.cjs", "loop-plans.cjs", "fixed-point.cjs",
                                                      "marker-loops.cjs", "native-plan.cjs", "native-warp.c")}
                                 for label, path in (("base", args.base), ("candidate", args.candidate))},
                  node=subprocess.check_output(["node", "--version"], text=True).strip(),
                  project=reference, rounds=[], complete=False)
    orders = list(itertools.permutations(commands))
    if len(commands) == 2:
        orders = orders * 4
    for order in orders:
        sample = dict(order=order, wall_ms={}, output_matches={})
        for label in order:
            env = dict(os.environ)
            if label == "xyo":
                env = {key: value for key, value in env.items() if not key.startswith("XYO_")}
                if args.xyo_mode == "hotspot":
                    env["XYO_JIT_MODE"] = "hotspot"
            start = time.perf_counter_ns()
            result = subprocess.run([*commands[label], str(project), "--fps", "30", "--print-list", "output"],
                                    text=True, capture_output=True, check=True, timeout=120, env=env)
            sample["wall_ms"][label] = (time.perf_counter_ns() - start) / 1000000
            assert result.stdout.splitlines() == reference["expected"], (label, result.stdout)
            sample["output_matches"][label] = True
        report["rounds"].append(sample)
        args.output.write_text(json.dumps(report, indent=2) + "\n")
    report["median_ms"] = {label: statistics.median(sample["wall_ms"][label] for sample in report["rounds"])
                           for label in commands}
    report["complete"] = True
    report["finished_utc"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(report["median_ms"])


if __name__ == "__main__":
    main()
