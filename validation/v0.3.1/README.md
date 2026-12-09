# Glaucus 0.3.1 performance verification

Measured on December 9, 2026. Glaucus 0.3.0 is commit `ecdeefe0d8f38b8188d17602d5aab4a49c73717e`. The JSON results record the SHA-256 hashes of the candidate runtime files and benchmark inputs.

## Changes

The runtime selects these optimizations from the block graph and Scratch value semantics.

- A non-suspending leaf custom block compiles to a direct function. Its arguments are evaluated once, and the caller retains its procedure-return boundary.
- A searched list indexes newly appended entries lazily while retaining the first matching position. Replacement, insertion and deletion invalidate the index after evaluating the write arguments and applying the mutation.
- A literal broadcast refers directly to its live receiver collection. The scheduler retires a completed sole receiver in constant time and releases removed clones through the existing cleanup.
- Remainder by a positive integer constant uses an exact uint32 path when the numerator fits its guard. The general Scratch modulo operation handles the other values.
- The whole-project list-search scan runs once per compilation.

The procedure-return change corrects the previously observed behavior of stopping inside a custom block. The caller resumes after that call. A list edit that evaluates its own index through a same-list search also has a regression check.

## ScratchBench

The local score for the 47 workloads in `performance.sb3` increased from **23,850,725.70 to 24,476,907.45 (+2.63%)** with the default v3 weights. The candidate had a higher median rate on 24 of 47 workloads. These scores cover the benchmark project alone. The ScratchBench leaderboard runs on separate hardware and may also include recorded project replays.

| Pair | Order | Glaucus 0.3.0 | Glaucus 0.3.1 | Change |
| ---: | :--- | ---: | ---: | ---: |
| 1 | 0.3.0 → 0.3.1 | 21,866,926.77 | 23,939,203.29 | +9.48% |
| 2 | 0.3.1 → 0.3.0 | 24,501,970.14 | 23,949,998.84 | -2.25% |
| 3 | 0.3.1 → 0.3.0 | 24,325,421.80 | 24,774,307.11 | +1.85% |
| 4 | 0.3.0 → 0.3.1 | 23,783,095.69 | 24,965,821.66 | +4.97% |

The candidate scored higher in 3/4 pairs. Paired score changes ranged from -2.25% to +9.48%. The size of the effect varied across these four trials.

Each run executed all 47 workloads in a fresh process. The aggregate applies the official scoring function to the median of the four rates for each workload. The pair table applies the same function to the individual runs. All eight runs produced 47 valid rows and matched all 39 deterministic reference checksums. The remaining eight scheduler checksums depend on completed work during timed windows.

| Category | Glaucus 0.3.0 | Glaucus 0.3.1 | Change |
| :--- | ---: | ---: | ---: |
| loops | 699,320,745.51 | 682,968,378.02 | -2.34% |
| variables | 121,954,797.68 | 119,130,940.00 | -2.32% |
| math | 143,430,496.26 | 143,174,738.74 | -0.18% |
| strings | 237,846,554.50 | 235,680,388.39 | -0.91% |
| lists | 141,367,160.41 | 142,035,044.79 | +0.47% |
| algorithms | 99,534,368.91 | 100,239,828.50 | +0.71% |
| applications | 5,360,238.18 | 5,408,288.46 | +0.90% |
| scheduler | 5,671.37 | 7,006.91 | +23.55% |

The three largest decreases in median workload throughput were `sched_clonechurn` (-28.4%), `list_read` (-5.7%), `algo_primes` (-4.9%). The full [per-workload comparison](scratchbench/benchmarks.csv) includes all observed ranges and pair win counts.

## Direct xyo-cpp comparison

A separate two-pair comparison used the official xyo-cpp 1.3.7 executable. Each mode started one pair with Glaucus and the second with xyo. The aggregate score uses the per-workload median rate. All runs matched the 39 fixed checksums.

| xyo mode | Glaucus score | xyo score | Glaucus full CLI seconds | xyo full CLI seconds | Higher Glaucus medians |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hotspot, ScratchBench adapter setting | 23,409,746.71 | 183,320.13 | 32.64 | 223.34 | 47/47 |
| Standalone default, Mega | 25,408,900.95 | 161,528.91 | 32.26 | 34.36 | 47/47 |

Hotspot trials used logical CPU 7. Default-mode trials used logical CPU 8. Each row has fresh Glaucus measurements on that same CPU. CPU affinity, source hashes, compiler version and all individual rows are stored with the [Hotspot results](xyo/hotspot.json) and [default-mode results](xyo/default.json).

Glaucus has existing fixed-point reuse in eligible deterministic warp loops. The benchmark reports nominal operations performed by its scripts, and reuse can increase that throughput substantially. The changing-data projects below measure elapsed time for a predetermined amount of work and verify observable final state.

## Independent fixed-work projects

Each timing is the median of six fresh CLI processes in milliseconds. Lower times are faster. The last two columns use median times. A speedup above 1.00× favors Glaucus 0.3.1. All 72 process outputs matched the expected values.

| Project | Glaucus 0.3.0 | Glaucus 0.3.1 | xyo-cpp 1.3.7 | 0.3.1 wins over 0.3.0 | 0.3.1 speedup over 0.3.0 | 0.3.1 speedup over xyo |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Inventory transfers, 2.5M requests | 201.02 | 173.44 | 147.89 | 5/6 | 1.159× | 0.853× |
| Input event stream, 400k broadcasts | 381.21 | 317.89 | 3,888.96 | 6/6 | 1.199× | 12.234× |
| Changing-input digest, 2.4M iterations | 1,043.97 | 1,008.05 | 1,267.53 | 4/6 | 1.036× | 1.257× |
| Dependent rolling table, 115.2M updates | 1,673.27 | 1,280.00 | 1,339.87 | 6/6 | 1.307× | 1.047× |

The inventory and event projects were defined before measuring the candidate. Inventory makes transfers between 257 bins, constrains each transfer by the current stock and checks the total transferred volume and every final bin. Each broadcast carries an evolving input to two receivers with independent state. Its oracle checks both final states and the number of arrivals. Python calculates the expected outputs independently of the VMs. The digest and rolling-table projects reuse archived inputs and expected outputs from the previous audit. Full-process timings include startup, compilation, execution and printing. The changing-input digest had overlapping time ranges and gave the candidate four wins across six pairs. Against xyo-cpp, Glaucus 0.3.1 won zero of six inventory comparisons, six of six on the event stream, five of six on the changing digest and three of six on the rolling table. The small rolling-table median advantage over xyo-cpp varied across pairs.

## Additional changing-data projects

Six full permutations of the three runtimes measured each project in the compiler comparison. Each subprocess validated its output against a Python integer calculation. These trials used logical CPU 4 and recorded all 54 successful launches. Timings are median milliseconds from launch to exit.

| Project | Glaucus 0.3.0 | Glaucus 0.3.1 | xyo-cpp 1.3.7 Hotspot |
| --- | ---: | ---: | ---: |
| 8,000 incoming events, 4,000 distinct names | 901.30 | 100.49 | 757.55 |
| 2M record IDs processed by a parameterized custom block | 147.01 | 90.29 | 97.26 |
| 24M coordinate updates with negative fractional numerators | 606.04 | 622.39 | 461.23 |

The catalogue improved by 8.97 times over Glaucus 0.3.0. The custom-call project improved by 1.63 times. The fractional case took 2.70% longer in this trial, and xyo-cpp finished 1.35 times sooner. A separate eight-pair fractional run on CPU 6 measured 671.16 to 643.94 ms, illustrating the variation. The custom-call ranking against xyo also reversed in the separate two-runtime trial. All recorded trials are included in the [compiler comparison bundle](compiler/README.md).

Four [event-delivery projects](scheduler/README.md) each completed eight before-and-after pairs. A single changing-state receiver improved from 479.90 to 228.12 ms. Variable-supplied message names improved from 525.53 to 280.23 ms. All 64 launches matched independent expected outputs. Short runs also matched the upstream Scratch VM. The order-sensitive 24-receiver probe returned a different checksum in xyo-cpp, which is recorded with the comparison.

Two further [stateful clone lifecycle projects](clones/README.md) checked 384,000 births and retirements per run. Median times were 519.01 to 515.52 ms for independently updating clones and 407.37 to 410.83 ms for broadcast-driven clones. These changes were small relative to variation across eight pairs. All 32 launches matched independent expected values. The official clone-churn decrease above remains part of the full 47-workload result.

## Correctness checks

The published source passes the general self-test, 136 optimizer projects, 25 fixed-point cases, 28 marker-loop cases, seven scheduler projects, 16 procedure-return cases, and 3,600 native numeric cases. The reference calculation matches all 39 deterministic ScratchBench checksums. The vendored registry integration completed through its normal setup and measurement entry points and parsed all 47 workloads.

Run the regression commands from the repository root.

```sh
node selftest.cjs
node verify-optimizer.cjs
node verify-fixed-point.cjs
node verify-markers.cjs
node verify-scheduler.cjs
node verify-procedures.cjs
node verify-native.cjs
node verify-results.mjs
node validation/v0.3.1/verify.mjs
```

## Reproduce

Hardware and software were AMD EPYC 9V74 80-Core Processor, Linux 6.18.64, Node.js v24.22.3, cc (Debian 14.2.0-19) 14.2.0. ScratchBench used logical CPU 2 and fixed-work trials used logical CPU 5. The two suites overlapped, and CPU clocks and host load were uncontrolled. Every runtime in a given suite used the same CPU and 30 fps. The fixed-work runner alternates the two Glaucus versions and rotates xyo-cpp through all three positions. xyo-cpp used the Linux release binary for v1.3.7 with `XYO_JIT_MODE=hotspot`.

From the Glaucus v0.3.1 checkout, use an empty temporary directory and choose two allowed logical CPUs for your host. Set `XYO` to the path of the xyo-cpp binary. The commands launch the two suites concurrently, matching the original overlapping schedule.

```sh
BASE=$(mktemp -d)/base
OUT=$(mktemp -d)
XYO=/absolute/path/to/xyo
git worktree add --detach "$BASE" ecdeefe0d8f38b8188d17602d5aab4a49c73717e
V=validation/v0.3.1
taskset -c 2 node "$V/official.mjs" "$BASE" "$PWD" "$OUT/scratchbench" &
official_pid=$!
python3 "$V/fixed_work.py" --base "$BASE" --candidate "$PWD" --xyo "$XYO" \
  --stock-workloads "$V/inputs" --cpu 5 --pairs 6 --out "$OUT/fixed-work"
wait "$official_pid"
```

To repeat either direct comparison on the performance project, run

```sh
taskset -c 7 node compare.mjs --runs 2 --xyo "$XYO" --out "$OUT/xyo-hotspot.json"
taskset -c 8 node compare.mjs --runs 2 --xyo "$XYO" --xyo-mode default --out "$OUT/xyo-default.json"
```
 The [raw ScratchBench report](scratchbench/runs.json) records per-run rates, scores and runtime hashes. Individual stdout and stderr captures appear alongside it. The [fixed-work report](fixed-work/trials.json) records all 72 timings, output hashes, expected outputs, project checksums, and the xyo-cpp binary checksum.
