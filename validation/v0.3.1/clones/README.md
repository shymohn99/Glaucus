# Stateful clone lifetime checks

Two newly generated Scratch projects create 384,000 particles each in 12,000 groups of 32. A warp procedure queues a bounded group of clone initializations, then returns. The producer waits for a global completion count before starting the next group. Every clone receives a unique sequence number during initialization, derives position and velocity from that number, performs three updates, contributes its position and squared velocity to aggregate results, and deletes itself.

The independent-lifetime project performs three ordinary yielding repeat iterations inside each clone-start script. The phase-driven project waits for all clone-start scripts to finish, broadcasts three advance phases, broadcasts a collect phase, then waits for all clones to retire. Its template sprite rejects phase messages until its clone-local active flag is set. Both projects preserve state differences across generations.

The expected output is computed independently in Python.

```text
384000
384000
785352628
8404347666
```

## Comparison

Each version starts as a fresh Node.js CLI process pinned to logical CPU 3, with `--fps 30 --print-list output`. The runs alternate baseline/candidate order between eight pairs. Timing includes process startup, compilation, execution and exit. `combined.json` contains all measurements. All 32 program launches matched all four expected values.

| Project | v0.3.0 median ms | v0.3.1 median ms | Median throughput change | Faster v0.3.1 pairs |
| --- | ---: | ---: | ---: | ---: |
| Independent lifetime | 519.01 | 515.52 | +0.68% | 5 / 8 |
| Phase-driven lifetime | 407.37 | 410.83 | −0.84% | 5 / 8 |

The changes are small relative to the observed run-to-run variability. The approximately 28% slowdown in the separate official clone-churn workload did not recur in these two stateful lifecycle programs.

The smaller two-generation programs in `short/` check the entire lifecycle with the upstream Node distribution of `@scratch/scratch-vm` 15.3.0 and xyo-cpp Hotspot. Both reference runtimes and Glaucus returned `[64, 64, 31911, 1446218]` for each program. The full-length A/B timings use Glaucus exclusively.

## Reproduction

Run the generator with a Scratch project that has a stage and at least one sprite, such as the release `performance.sb3`.

```sh
python3 make-clones.py /path/to/performance.sb3 . --epochs 12000
python3 make-clones.py /path/to/performance.sb3 short --epochs 2
python3 bench.py /path/to/v0.3.0/glaucus.cjs /path/to/v0.3.1/glaucus.cjs repeated-results.json --cpu 3 --rounds 8
```
