# Fixed-work Scratch projects

Each Scratch 3 project performs a fixed amount of work, prints the result to a list named `output`, and exits. The comparison script launches a fresh command-line process for each measurement and checks every printed line against an independent Python calculation. The timed interval includes startup, project loading, compilation, execution, output and process exit. Python computes the reference values outside the timed interval.

| Project | Work and result |
| --- | --- |
| Event catalogue | 8,000 events arrive in a permuted order with 4,000 distinct names. A case-insensitive search of the growing list deduplicates the events. The program reports the catalogue size, sum of first-seen positions, and first and last names. The oracle uses a Python dictionary. |
| Record stream | A custom block with a parameter incorporates each of 2,000,000 changing record IDs into a checksum. The oracle calculates the recurrence with Python integers and checks the checksum and record count. |
| Fractional motion | 24,000,000 time steps read and write a ring of 17 cells. The program wraps coordinates using a positive divisor with predominantly negative fractional numerators. The oracle uses integers scaled by eight and checks the final coordinate and all 17 cells. |

## Running the comparison

Use Python 3.8 or newer, Node.js, Glaucus and the xyo-cpp CLI. Keep the two Glaucus CLI files alongside their matching runtime modules. Pass paths to the installed programs.

```sh
python3 compare.py \
  --glaucus /path/to/current/glaucus.cjs \
  --previous /path/to/v0.3.0/glaucus.cjs \
  --xyo /path/to/xyo \
  --rounds 6 \
  --output comparison.json
```

The default xyo-cpp configuration sets `XYO_JIT_MODE=hotspot`, as used by the ScratchBench adapter. `--xyo-mode default` uses the executable's default behavior. All commands use 30 FPS. On Linux, `--cpu N` pins the driver and its children to logical CPU N.

Each complete six-round cycle uses every three-runtime execution order once. With two runtimes, order alternates each round. Omit `--previous` or `--xyo` to measure a subset. `--cases catalogue records` selects only those two workloads. The output JSON records per-process wall times, runtime and input hashes, expected output, medians, configuration, and the start and end timestamps.

## Measurements

- `results/three-engine-comparison.json` contains the six-round comparison of the integrated release candidate, Glaucus v0.3.0 and xyo-cpp v1.3.7 in hotspot mode on all three inputs.
- `results/hotspot.json` contains a separate six-pair comparison of the integrated release candidate with xyo-cpp on the catalogue and record stream. The reported ratio divides xyo wall time by Glaucus wall time.
- `results/catalogue-development-ab.json` and `results/fractional-development-ab.json` contain earlier comparisons of v0.3.0 (`base`) with the compiler and list-index changes in isolation (`new`). They exclude the custom-call and scheduler changes in the integrated candidate.

These files report local wall-clock measurements. Output equality is checked independently of timing. Individual samples and rankings can vary across machines and runs.
