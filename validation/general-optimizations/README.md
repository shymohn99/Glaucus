# General runtime optimization validation

This development branch contains Glaucus 0.3.2-dev. Measurements compare it with Glaucus 0.3.1 at commit `4767e5ca062d17efc6f7265dcf4565caf2443f4c` and the official xyo-cpp 1.3.7 Linux executable. The measured development CLI SHA-256 is `314bdbd8a80077d4f1d95e221888fed2e345ff059fdf7f76f0ef89f5281c398c`.

The work is collected on the Glaucus repository's general-optimizations branch. The existing ScratchBench submission describes the tagged 0.3.1 release.

## Runtime changes

- Custom blocks with an acyclic, non-suspending call graph compile to direct functions. Each call retains its own parameter bindings and return boundary. Recursive calls and reachable loops or waits use the generator path. A bounded compiler traversal handles deeply nested graphs conservatively.
- Indexed list searches use the numeric map directly for finite numeric values and numeric strings. Numeric conversion distinguishes blank strings from zero and retains the text-aware path for booleans and nonfinite values.
- Broadcast receivers use a stable-order linked collection. Deleting a clone unlinks its own subscriptions directly. Surviving receivers retain their order, and reused clones subscribe at the end of each applicable collection.

## Fixed-work measurements

Each application finishes after a predetermined amount of work and validates observable output. Independent Python models compute the expected values. The complete source/module hashes and individual samples are included with each application. The runtime sources were frozen before the integrated measurements.

Times below are median milliseconds from process launch through exit. Each comparison pins both Glaucus versions to the same logical CPU and uses 30 FPS.

| Application | Glaucus 0.3.1 | Development build | Speedup | Pairs |
| --- | ---: | ---: | ---: | ---: |
| Sensor processing, 1M samples | 214.52 | 121.19 | 1.770× | 6 |
| Invoice ledger, 1M orders | 208.49 | 103.59 | 2.013× | 6 |
| Numeric directory, 500k queries | 131.80 | 107.21 | 1.229× | 6 |
| Fixed clone lifetimes, 320k births and retirements | 1707.51 | 1454.40 | 1.174× | 4 |
| Staggered clone lifetimes, 320k births and retirements | 1400.66 | 1180.84 | 1.186× | 4 |
| Particle integration, 1.2M updates | 253.63 | 164.43 | 1.543× | 8 |

The sensor, ledger and numeric-directory comparisons improved in every pair. Both long clone-population programs improved in every wall-time and child-CPU-time pair. The smaller growing-ID and text-directory projects changed by about 2.4–2.5%, with overlapping ranges. Detailed reports cover [custom-block applications](procedures/README.md), [list searches](data-search/README.md), [clone populations](scheduler/README.md) and [particle integration](particles/README.md).

## Direct xyo-cpp comparison

Each row below uses fresh development-build timings paired with that opponent. This accounts for the differences between development timings in this table and the previous one. The sensor and ledger comparisons use six alternating pairs per mode. List searches use all six execution orders among the three runtimes. The two shorter clone comparisons use four balanced orders.

| Application and mode | Development ms | xyo-cpp ms | Development speedup |
| --- | ---: | ---: | ---: |
| Sensor processing, Hotspot | 108.86 | 137.65 | 1.264× |
| Sensor processing, default | 114.26 | 192.05 | 1.681× |
| Invoice ledger, Hotspot | 107.23 | 119.22 | 1.112× |
| Invoice ledger, default | 107.12 | 133.33 | 1.245× |
| Numeric directory, Hotspot, 500k queries | 107.21 | 425.32 | 3.967× |
| Growing numeric IDs, Hotspot, 262,144 queries | 131.31 | 1148.17 | 8.744× |
| Fixed clone lifetimes, Hotspot, 20k births | 240.41 | 3511.74 | 14.608× |
| Staggered clone lifetimes, Hotspot, 20k births | 207.87 | 2662.31 | 12.807× |

The list-search implementation already used indexing in 0.3.1, which contributes to its margin over xyo-cpp. The input sizes for the three-engine list and clone comparisons were reduced equally for every runtime after slower xyo preflight runs. The larger before-and-after inputs and the two completed full-size xyo clone samples are also archived.

xyo-cpp returned different final values on the independent particle integration input in both tested modes. The shortened version matched upstream Scratch VM 15.3.0, the Python oracle and both Glaucus builds. The [particle report](particles/README.md) includes all differing values.

## Regressions and uncertainty

The shorter fixed-lifetime clone workload took 228.87 ms in 0.3.1 and 240.41 ms in development, a 4.8% increase. The development build was faster in one of four pairs.

Four previously published changing-data projects were rerun as controls. Their speedups were 1.051× for inventory transfers, 1.071× for event delivery, 1.006× for a changing-input digest and 0.924× for the dependent rolling table. The rolling table's median elapsed time increased from 996.49 to 1078.28 ms, an 8.2% increase, with the development build faster in one of four pairs. All 32 control runs matched their independent expected values. The [control report](regressions/trials.json) contains every sample and observed range.

Hardware was an AMD EPYC 9V74 host with Node.js v24.22.3 and Linux 6.18.64. CPU affinity is recorded per comparison. Several suites ran on different logical CPUs at overlapping times. Host load, scheduling and CPU frequency were uncontrolled. Small median changes should be assessed with the individual pairs and ranges.

## ScratchBench

Four counterbalanced pairs ran the supplied performance project and used its archived v3 scoring function. Each run parsed all 47 rows and matched all 39 deterministic checksums.

| Measure | Glaucus 0.3.1 | Development |
| --- | ---: | ---: |
| Score from per-workload median rates | 24,606,848.87 | 24,793,791.21 |

The measured aggregate changed by +0.76%. Individual paired score changes were +1.61%, +0.67%, +0.43% and -0.68%. Median throughput increased in 23 of 47 workloads. The wait-until and broadcast-and-wait fan-out workloads decreased by about 12.6% and 12.5%. These results show small aggregate movement alongside item-level regressions.

Glaucus has existing fixed-point reuse in eligible deterministic warp loops. This affects nominal-operation scores. The changing-state, fixed-work programs above additionally verify elapsed time and final state. All [ScratchBench raw output and per-item ranges](scratchbench/) are included.

## Correctness and reproduction

The integrated build passes 22 call-graph regression projects, eight scheduler projects with 60 expected outputs per configuration, 304 numeric-search projects with 46,208 checked outputs, the existing 136 optimizer projects, 25 fixed-point projects, 16 procedure-return cases and the general self-test. Shortened application programs were also checked with upstream Scratch VM 15.3.0.

From this development checkout, run

```sh
node selftest.cjs
node verify-call-graph.cjs
node verify-scheduler.cjs
node verify-procedures.cjs
node verify-optimizer.cjs
node verify-fixed-point.cjs
node validation/general-optimizations/data-search/verify.cjs
node validation/general-optimizations/verify.mjs
```

The subdirectory READMEs provide commands for their archived inputs and independent oracles. To repeat the full performance project and the existing changing-data controls, choose allowed CPU IDs and fresh output directories.

```sh
BASE=$(mktemp -d)/baseline
OUT=$(mktemp -d)
git worktree add --detach "$BASE" 4767e5ca062d17efc6f7265dcf4565caf2443f4c
node validation/general-optimizations/verify.mjs
taskset -c 2 node validation/general-optimizations/official.mjs "$BASE" "$PWD" "$OUT/scratchbench"
python3 validation/v0.3.1/fixed_work.py --base "$BASE" --candidate "$PWD" \
  --stock-workloads validation/v0.3.1/inputs --cpu 5 --pairs 4 --out "$OUT/controls"
```
