# Numeric list-search normalization

Measured on December 9, 2026 against Glaucus v0.3.1, commit `4767e5ca062d17efc6f7265dcf4565caf2443f4c`.

## Runtime change

Indexed list search already stores each element in numeric and case-insensitive text maps to implement Scratch equality. A finite number or numeric string can resolve directly through the numeric map. For those query types, every case-insensitive text match also has the same numeric value. The new guard avoids repeating string conversion, lowercase conversion and a second map lookup. Boolean, whitespace and nonfinite queries use the existing text-aware comparison.

Numeric normalization now trims a string only when numeric conversion produced zero. This preserves Scratch's distinction between zero and blank text while avoiding a trim for nonzero numbers and nonnumeric text. Both changes apply to all projects using indexed list search.

## Isolated-change fixed-work results

The three projects and Python oracles were defined before candidate timing. This table measures the numeric list-search changes alone against v0.3.1. Each uses evolving queries, includes absent identifiers and records checksums of returned positions. The growing-directory project appends identifiers between query batches and uses different leading-zero formats for stored values and search keys. The two static directories differ in the representation of their keys.

| Project | Glaucus v0.3.1 | Candidate | Speedup | Faster candidate pairs |
| :--- | ---: | ---: | ---: | ---: |
| Numeric directory, 4,000,000 changing queries | 469.28 ms | 279.54 ms | 1.679× | 6/6 |
| Growing directory, 2,097,152 padded-string queries | 391.15 ms | 286.17 ms | 1.367× | 6/6 |
| Text directory, 4,000,000 changing queries | 1,082.76 ms | 1,046.07 ms | 1.035× | 4/6 |

Every one of the 36 complete process outputs matched the independent Python oracle. Timings include process launch, loading, compilation, execution, printing and exit. Six rounds alternate baseline-first and candidate-first, and shuffle the project order with recorded fixed seeds. All trials use logical CPU 7, 30 fps and Node.js v24.22.3. Host load and clock frequency remain uncontrolled. All trials are included. The text-directory timing ranges overlap, and its small median change has weaker support than the numeric-key improvements.

The complete samples, median ranges, source hashes and project hashes are in [comparison.json](comparison.json). The exact runtime-only change is [runtime.patch](runtime.patch).

## Correctness

The focused test runs 304 projects through the normal `runProject` entry point. It checks 23,104 list positions and 23,104 contains results across list lengths 8, 31, 32 and 65. The inputs include positive and negative numbers, fractions, signed zero, subnormal and large values, whitespace, numeric string formats, case folding, booleans, NaN and both infinities. Each target occurs twice to check the first returned position. The checked-in expected results were independently generated using the Scratch VM Cast comparator. Its source SHA-256 is `a62f91e1da7c0dd653780b5af073ace608e0cf36f7113e741a8718569cd04c77`.

The existing 136-project optimizer suite also passed with optimization enabled and disabled. Its list-search cases cover append, replacement, insertion, removal, self-referential write arguments and the maximum list size.

## Reproduce

Run these commands from this validation directory inside the candidate repository checkout. The focused verification consumes the checked-in expectations and requires Node.js. The fixed-work generator also uses Python 3 and the existing `validation/v0.3.1/fixed_work.py` Scratch serializer.

```sh
REPO=$(git rev-parse --show-toplevel)
node verify.cjs
node "$REPO/verify-optimizer.cjs"

BASE=$(mktemp -d)/base
OUT=$(mktemp -d)
git worktree add --detach "$BASE" 4767e5ca062d17efc6f7265dcf4565caf2443f4c
python3 measure.py generate "$OUT/inputs"
python3 measure.py measure \
  --inputs "$OUT/inputs" --base "$BASE/glaucus.cjs" \
  --candidate "$REPO/glaucus.cjs" --rounds 6 --cpu 7 \
  --output "$OUT/comparison.json"
```

Choose an allowed CPU ID for your host. To reproduce the isolated-change table, apply `runtime.patch` to a second checkout of the baseline commit and supply that checkout to `--candidate`. To regenerate the coercion expectations against an independently installed Scratch VM, pass the path of its `src/util/cast.js` to `verify.cjs`. That invocation verifies the running candidate against the reference and writes the new expectation file.

## Combined development candidate and xyo-cpp

The frozen Glaucus 0.3.2-dev candidate includes the numeric list-search change together with the call-graph and scheduler changes. Its `glaucus.cjs` SHA-256 is `314bdbd8a80077d4f1d95e221888fed2e345ff059fdf7f76f0ef89f5281c398c`. All six runtime module hashes appear in [final-comparison.json](final-comparison.json).

This panel uses 500,000 queries in each 4,096-entry directory, and 2,048 growing-directory batches with 128 queries per batch. The final growing directory still contains 2,080 entries. Query counts were reduced to make the xyo-cpp comparison practical after the full 4,000,000-query text preflight exceeded 25 seconds. Every runtime executes identical inputs within this panel. Each of the six runtime execution orders is used once per project. All 54 process outputs match the Python oracle.

| Project | v0.3.1 | Combined candidate | xyo-cpp 1.3.7 Hotspot | Candidate speedup over v0.3.1 | Candidate speedup over xyo | Faster pairs over v0.3.1 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Numeric directory | 131.80 ms | 107.21 ms | 425.32 ms | 1.229× | 3.967× | 6/6 |
| Growing numeric strings | 134.42 ms | 131.31 ms | 1,148.17 ms | 1.024× | 8.744× | 4/6 |
| Text directory | 217.12 ms | 211.80 ms | 27,156.10 ms | 1.025× | 128.216× | 4/6 |

The candidate is faster than xyo-cpp in all six pairs for every project. Indexed list lookup was already present in v0.3.1, so these xyo-cpp ratios describe the whole runtimes on the given inputs. The smaller growing and text workloads give overlapping before-and-after time ranges and four wins in six pairs. The numeric-directory improvement is consistent across all six pairs, with nonoverlapping ranges.

The xyo-cpp Linux executable SHA-256 is `aab4db0e7323b5dc430444ba09e67b51e64c858fbf4b31400e102c00fca26dd6`. All xyo-cpp launches clear inherited `XYO_` options and set `XYO_JIT_MODE=hotspot`. The panel uses logical CPU 7 and includes every trial.

From this validation directory, reproduce the combined comparison with the development candidate checked out. Set `XYO` to the executable path, and use the same baseline worktree as above.

```sh
REPO=$(git rev-parse --show-toplevel)
OUT=$(mktemp -d)
XYO=/absolute/path/to/xyo
python3 measure.py generate "$OUT/inputs" --directory-queries 500000 --growing-queries 128
python3 measure.py measure \
  --inputs "$OUT/inputs" --base "$BASE/glaucus.cjs" \
  --candidate "$REPO/glaucus.cjs" --xyo "$XYO" --rounds 6 --cpu 7 \
  --output "$OUT/final-comparison.json"
```
