# Development measurements

These measurements document the scheduler change before it was combined with the other v0.3.2-dev changes. Apply `scheduler.patch` to Glaucus v0.3.1 at commit `4767e5ca062d17efc6f7265dcf4565caf2443f4c` to recreate that scheduler candidate. `metadata.json` records source hashes. The profile summary locates the original full subscriber scan and the resulting reduction in compaction work.

| File | Workload and result |
| --- | --- |
| `listener-trial.json` | First 10,000-round sensor run, eight alternating pairs on CPU 3. Baseline 523.83 ms, candidate 455.59 ms, 1.150× median speedup, seven faster candidate pairs. |
| `population-trials.json` | Second short run, eight alternating pairs on CPU 3. Fixed lifetimes 535.30 to 540.53 ms, 0.990× speedup, four faster candidate pairs. Staggered lifetimes 474.11 to 435.98 ms, 1.087× speedup, five faster candidate pairs. Individual ratios ranged from 0.74 to 1.64. |
| `long-scheduler-only.json` | The same runtime with 40,000 rounds and child CPU measurements. Four alternating pairs on CPU 3. Fixed lifetimes 1571.73 to 1422.98 ms, staggered lifetimes 1271.16 to 1147.62 ms. All eight paired wall and CPU comparisons improved. |
| `standard-events-trial.json` | Previously published changing event workloads, eight alternating pairs on CPU 1. Median speedups were 0.979× for one literal-message subscriber, 1.057× for a dynamic message, 1.063× for 24 subscribers, and 1.011× for message bursts. |
| `previous-clones-trial.json` | Previously published stateful clone workloads, eight alternating pairs on CPU 3. Median speedups were 1.028× for independently updating clones and 1.063× for broadcast update phases. |

Every baseline and candidate output matched the independent expected values. The literal-message regression check had a 2.1% median slowdown. Its candidate was faster in three of eight pairs. The other smaller changes also varied between pairs. The longer sensor measurement followed the noisy shorter run to check the performance mechanism without changing the candidate logic. A source comment was added after measurement.

The `bench.py` runner produced the four shorter-trial files. The `cpu-pairs.py` runner produced the longer scheduler-only trial. The final integrated measurements use the parent directory's `compare.py` and are recorded separately in `results.json`.

The prior event and clone SB3 projects are archived in the v0.3.1 repository under `validation/v0.3.1/scheduler/` and `validation/v0.3.1/clones/`. The current sensor generator is in the parent directory. It regenerates the shorter projects by passing `--rounds 10000`.
