"""Generate stateful list-search projects, check Python oracles, and time fresh CLIs."""
import argparse
import datetime
import hashlib
import importlib.util
import itertools
import json
import os
from pathlib import Path
import platform
import random
import statistics
import subprocess
import time

# Reuse the repository's existing Scratch project serializer.
repository_root = next(parent for parent in Path(__file__).resolve().parents if (parent / "glaucus.cjs").is_file())
builder_path = repository_root / "validation" / "v0.3.1" / "fixed_work.py"
spec = importlib.util.spec_from_file_location("project_builder", builder_path)
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
Script, literal, variable = builder.Script, builder.lit, builder.var


def find(script, key):
    return [2, script.block("data_itemnumoflist", {"ITEM": key}, {"LIST": ["directory", "directory"]})]


def join(script, prefix, value):
    return [2, script.block("operator_join", {"STRING1": [1, [10, prefix]], "STRING2": value})]


def directory(iterations, text=False):
    """Map evolving identifiers to directory positions, including absent identifiers."""
    script = Script()
    op = script.op
    identifiers = [5000 + (i * 2131) % 4096 for i in range(4096)]
    entries = [f"node-{value}" for value in identifiers] if text else identifiers
    key = join(script, "NODE-", variable("key")) if text else variable("key")
    body = [
        script.set("state", op("mod", op("add", op("multiply", variable("state"), literal(1103)), literal(617)), literal(65521))),
        script.set("key", op("add", op("mod", variable("state"), literal(5003)), literal(5000))),
        script.set("found", find(script, key)),
        script.set("checksum", op("mod", op("add", op("add", variable("checksum"), op("multiply", variable("found"), literal(19))), variable("key")), literal(1048573))),
        script.set("positions", op("add", variable("positions"), variable("found"))),
    ]
    report = [script.append(variable(name)) for name in ("checksum", "positions", "state")]
    script.chain(script.flag(), script.warp_call(script.repeat(iterations, *body), *report))
    mapping = {identifier: i + 1 for i, identifier in enumerate(identifiers)}
    state, checksum, positions = 173, 11, 0
    for _ in range(iterations):
        state = (state * 1103 + 617) % 65521
        key = 5000 + state % 5003
        found = mapping.get(key, 0)
        checksum = (checksum + found * 19 + key) % 1048573
        positions += found
    initial = {"state": 173, "key": 0, "found": 0, "checksum": 11, "positions": 0}
    return script, initial, {"directory": entries}, {}, list(map(str, (checksum, positions, state)))


def growing(batches, per_batch=1024):
    """Append string-form IDs and resolve changing, differently padded numeric strings."""
    script = Script()
    op = script.op
    length = lambda: [2, script.block("data_lengthoflist", fields={"LIST": ["directory", "directory"]})]
    query = join(script, "00", variable("key"))
    body = [
        script.set("state", op("mod", op("add", op("multiply", variable("state"), literal(177)), literal(19)), literal(65521))),
        script.set("key", op("mod", variable("state"), op("add", length(), literal(97)))),
        script.set("found", find(script, query)),
        script.set("checksum", op("mod", op("add", op("multiply", variable("checksum"), literal(3)), variable("found")), literal(1048573))),
        script.set("positions", op("add", variable("positions"), variable("found"))),
    ]
    append = script.block("data_addtolist", {"ITEM": join(script, "0000", length())}, {"LIST": ["directory", "directory"]})
    report = [script.append(variable(name)) for name in ("checksum", "positions", "state")]
    script.chain(script.flag(), script.warp_call(script.repeat(batches, append, script.repeat(per_batch, *body)), *report, script.append(length())))
    state, checksum, positions, size = 91, 7, 0, 32
    for _ in range(batches):
        size += 1
        for _ in range(per_batch):
            state = (state * 177 + 19) % 65521
            key = state % (size + 97)
            found = key + 1 if key < size else 0
            checksum = (checksum * 3 + found) % 1048573
            positions += found
    initial = {"state": 91, "key": 0, "found": 0, "checksum": 7, "positions": 0}
    return script, initial, {"directory": [f"0000{i}" for i in range(32)]}, {}, list(map(str, (checksum, positions, state, size)))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def generate(output, directory_queries=4000000, growing_queries=1024):
    output.mkdir(parents=True, exist_ok=False)
    cases = {
        "numeric-directory": (directory, (directory_queries, False)),
        "growing-numeric-strings": (growing, (2048, growing_queries)),
        "text-directory": (directory, (directory_queries, True)),
    }
    manifest = {"generated_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(), "cases": {}}
    for name, (function, arguments) in cases.items():
        project = output / (name + ".sb3")
        expected = builder.make_file(project, function(*arguments))
        manifest["cases"][name] = {"sha256": sha(project), "expected": expected, "arguments": arguments}
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


def measure(args):
    os.sched_setaffinity(0, {args.cpu})
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.output.exists():
        raise ValueError("Choose a new output file")
    if args.rounds % 2 or args.rounds < 2:
        raise ValueError("Use an even number of at least two rounds")
    manifest = json.loads((args.inputs / "manifest.json").read_text())
    entries = {"base": args.base.resolve(), "candidate": args.candidate.resolve()}
    if args.xyo:
        entries["xyo"] = args.xyo.resolve()
    source_files = ("glaucus.cjs", "loop-plans.cjs", "fixed-point.cjs", "marker-loops.cjs", "native-plan.cjs", "native-warp.c")

    def source_hashes(path):
        if path.suffix != ".cjs":
            return {"binary": sha(path)}
        return {name: sha(path.parent / name) for name in source_files}

    report = {
        "started_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "complete": False,
        "cpu": args.cpu,
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "os": platform.platform(),
        "rounds": args.rounds,
        "fps": 30,
        "xyo_mode": "hotspot" if args.xyo else None,
        "metric": "full-process elapsed milliseconds",
        "source_sha256": {label: source_hashes(path) for label, path in entries.items()},
        "cases": manifest["cases"],
        "runs": [],
    }

    def save():
        temporary = args.output.with_suffix(".tmp")
        temporary.write_text(json.dumps(report, indent=2) + "\n")
        temporary.replace(args.output)

    save()
    orders = list(itertools.permutations(entries))
    for round_index in range(args.rounds):
        cases = list(manifest["cases"])
        random.Random(8831 + round_index).shuffle(cases)
        for name in cases:
            project = (args.inputs / (name + ".sb3")).resolve()
            expected = manifest["cases"][name]
            assert sha(project) == expected["sha256"]
            order = orders[round_index % len(orders)]
            for label in order:
                assert source_hashes(entries[label]) == report["source_sha256"][label], "Runtime source changed"
                environment = os.environ.copy()
                command = ["node", str(entries[label])]
                if label == "xyo":
                    environment = {name: value for name, value in environment.items() if not name.startswith("XYO_")}
                    environment["XYO_JIT_MODE"] = "hotspot"
                    command = [str(entries[label]), "run"]
                started = time.perf_counter_ns()
                process = subprocess.run(
                    command + [str(project), "--fps", "30", "--print-list", "output"],
                    text=True, capture_output=True, check=True, timeout=600, env=environment,
                )
                milliseconds = (time.perf_counter_ns() - started) / 1000000
                if process.stdout.splitlines() != expected["expected"]:
                    raise AssertionError((name, label, process.stdout, expected))
                report["runs"].append({
                    "round": round_index + 1, "case": name, "runtime": label,
                    "elapsed_ms": milliseconds, "output": process.stdout.splitlines(),
                })
                save()
                print(round_index + 1, name, label, round(milliseconds, 2), flush=True)
    report["summary"] = {}
    for name in manifest["cases"]:
        samples = {label: [trial["elapsed_ms"] for trial in report["runs"] if trial["runtime"] == label and trial["case"] == name] for label in entries}
        medians = {label: statistics.median(values) for label, values in samples.items()}
        report["summary"][name] = {
            "median_ms": medians,
            "range_ms": {label: [min(values), max(values)] for label, values in samples.items()},
            "speedup": medians["base"] / medians["candidate"],
            "candidate_faster_pairs": sum(a < b for a, b in zip(samples["candidate"], samples["base"])),
        }
    report["finished_utc"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    report["complete"] = True
    save()
    print(json.dumps(report["summary"], indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    creation = commands.add_parser("generate")
    creation.add_argument("output", type=Path)
    creation.add_argument("--directory-queries", type=int, default=4000000)
    creation.add_argument("--growing-queries", type=int, default=1024)
    timing = commands.add_parser("measure")
    timing.add_argument("--inputs", type=Path, required=True)
    timing.add_argument("--base", type=Path, required=True)
    timing.add_argument("--candidate", type=Path, required=True)
    timing.add_argument("--xyo", type=Path)
    timing.add_argument("--output", type=Path, required=True)
    timing.add_argument("--cpu", type=int, default=7)
    timing.add_argument("--rounds", type=int, default=6)
    args = parser.parse_args()
    if args.command == "generate":
        generate(args.output, args.directory_queries, args.growing_queries)
    else:
        measure(args)


if __name__ == "__main__":
    main()
