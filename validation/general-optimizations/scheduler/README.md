# Stateful scheduler validation

Glaucus v0.3.2-dev improves the two longer changing-population projects by 17.4% and 18.6% over v0.3.1 in this run. The shorter fixed-lifetime project regresses by 4.8%. xyo-cpp Hotspot produces the same independently calculated results for every completed comparison.

The baseline is Glaucus commit `4767e5ca062d17efc6f7265dcf4565caf2443f4c`. The candidate includes ordered broadcast subscriptions and the integrated compiler and numeric-list changes. The raw reports record SHA-256 hashes of every runtime source file, project archive and xyo executable.

## Work performed by each project

The producer creates eight sensor clones per round and waits for their queued initialization scripts. Every sensor receives a unique identifier, retains its own rolling state and age, and participates in five event channels. The sample input changes each round. Other channels apply periodic decay, periodic bias, periodic audits and final collection. Expiring sensors contribute their final state to a global total and delete themselves.

One project assigns a 32-sample lifetime, reaching 256 simultaneously live clones. The other assigns lifetimes from 15 to 31 samples using each identifier, so deletion occurs at different positions in registration order. Both programs return births, retirements, collected state and cumulative audit values. Python independently simulates the entire population to calculate the expected outputs. The aggregate sums use exactly representable integers.

The 47-round reference programs agree among the upstream Node distribution of `@scratch/scratch-vm` 15.3.0, Glaucus v0.3.2-dev, xyo-cpp Hotspot and the Python simulation. The reference programs and complete outputs are in `reference/`.

## Long before-and-after comparison

Each project executes 40,000 producer rounds and creates and retires 320,000 sensors. The test uses four baseline/candidate pairs, alternating their order. Both runtimes start as fresh Node.js CLI processes on Linux logical CPU 3 with 30 FPS. Wall time covers process launch through exit, including compilation, work and output. Child CPU time includes user and system CPU time.

| Model | v0.3.1 median wall ms | Candidate median wall ms | Wall speedup | v0.3.1 median CPU ms | Candidate median CPU ms | Faster candidate pairs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 32-sample lifetime | 1707.51 | 1454.40 | 1.174× | 1331.86 | 1155.20 | 4 / 4 |
| Staggered lifetime | 1400.66 | 1180.84 | 1.186× | 1108.52 | 927.64 | 4 / 4 |

All 16 Glaucus executions matched all four expected outputs. The candidate also used less child CPU time in every pair. `results.json` contains each actual output, timing, execution order and source hash.

The run initially included xyo Hotspot and completed one full-size sample for each model. Their wall times were 73,423.62 ms and 55,610.24 ms, with exact expected outputs. These observations are retained in `full-size-xyo.json` and the full raw report. An additional Hotspot execution was interrupted, and the saved Glaucus matrix resumed at the next missing execution. `results.json` records the resumption. The direct repeated comparison below uses a smaller fixed workload for all engines.

## Direct xyo-cpp comparison

Every engine executes the same 2,500-round project, creating and retiring 20,000 sensors. Four pairs use alternating Glaucus order and rotate xyo Hotspot through the three execution positions. The CPU, FPS and fresh-process rules match the long comparison. xyo-cpp 1.3.7 runs with `XYO_JIT_MODE=hotspot`. The xyo executable hash is recorded in `direct-results.json`.

| Model | v0.3.1 median wall ms | Candidate median wall ms | xyo Hotspot median wall ms | Candidate speedup over v0.3.1 | Candidate speedup over xyo |
| --- | ---: | ---: | ---: | ---: | ---: |
| 32-sample lifetime | 228.87 | 240.41 | 3511.74 | 0.952× | 14.608× |
| Staggered lifetime | 240.34 | 207.87 | 2662.31 | 1.156× | 12.807× |

| Model | v0.3.1 median CPU ms | Candidate median CPU ms | xyo Hotspot median CPU ms |
| --- | ---: | ---: | ---: |
| 32-sample lifetime | 197.44 | 219.27 | 3121.81 |
| Staggered lifetime | 215.12 | 185.82 | 2327.49 |

All 24 executions returned the independent expected outputs. The candidate beat v0.3.1 in one of four short fixed-lifetime pairs and two of four staggered-lifetime pairs. It beat xyo in all eight direct comparisons. The fixed-lifetime result shows that the change can cost time at the smaller workload size. The gains depend on workload length and event lifetime patterns. Shared-host load and CPU clocks were uncontrolled, and four pairs give limited precision for smaller effects.

## Implementation and developmental evidence

Ordered broadcast membership uses a doubly linked list per channel. Retiring an actor removes only that actor's subscriptions. Surviving actors retain their registration order, and pooled clones append their subscriptions at the end. This replaces the previous scan of every live subscriber in each affected channel after a deletion.

The scheduler regression checks two interleaved sprite types with two hats on the same channel. It verifies cancellation of an already queued second hat when a clone deletes itself, continued execution of surviving actors in order, and registration of reused clones at the end. The scheduler suite passed eight projects with 60 expected outputs in each of two configurations, and the existing self-test passed 14 outputs.

The `development/` directory includes the scheduler-only patch, the original noisy short measurements, the longer confirmation, previous event and clone regression checks, and a profile summary. The first short population run showed a 1.150× speedup. A later noisy run gave 0.990× and 1.087×. Those results prompted the longer fixed-candidate measurement. The developmental README records all trials, including the small literal-message slowdown in the earlier regression checks.

## Reproduction

The archived SB3 files can be used directly. Node.js 24 and Python 3 are sufficient for the Glaucus comparison. `compare.py` uses Linux CPU affinity and accepts an even number of pairs. Pick an allowed logical CPU for the host.

```sh
python3 compare.py /path/to/v0.3.1/glaucus.cjs /path/to/candidate/glaucus.cjs inputs new-long.json --cpu 3 --pairs 4
python3 compare.py /path/to/v0.3.1/glaucus.cjs /path/to/candidate/glaucus.cjs direct-inputs new-direct.json --xyo /path/to/xyo --cpu 3 --pairs 4
node /path/to/candidate/selftest.cjs
node /path/to/candidate/verify-scheduler.cjs
```

To rebuild the projects, provide the release `performance.sb3` for stage and sprite metadata and costume assets. `sensors.py` and `scratch_blocks.py` generate all block programs.

```sh
python3 sensors.py /path/to/performance.sb3 inputs --rounds 40000
python3 sensors.py /path/to/performance.sb3 inputs --rounds 40000 --staggered
python3 sensors.py /path/to/performance.sb3 direct-inputs --rounds 2500
python3 sensors.py /path/to/performance.sb3 direct-inputs --rounds 2500 --staggered
python3 sensors.py /path/to/performance.sb3 reference --rounds 47
python3 sensors.py /path/to/performance.sb3 reference --rounds 47 --staggered
```

The runner saves after each completed execution, checks complete output values and records source hashes before timing. Its `--resume` option verifies the CPU, project, runtime hashes and pair count before continuing a saved run.
