# Nested custom-block validation

Measured on December 9, 2026 against Glaucus 0.3.1 and the xyo-cpp 1.3.7 Linux executable. The candidate was the frozen integrated Glaucus 0.3.2 development build. The raw report records every measured runtime file's SHA-256 hash and confirms those files stayed unchanged throughout measurement.

The compiler proves that a custom block and every statically reachable custom block contain no suspension point. Eligible calls compile to normal JavaScript functions. This extends the direct-call path introduced for leaf custom blocks in Glaucus 0.3.1.

The proof follows both sides of conditional blocks, caches each procedure's result and rejects call cycles. It follows at most 256 nested call edges before using the existing generator path. That limit protects compilation of very deep graphs, including unused procedures. Each function keeps its argument bindings and procedure-return boundary.

## Changing-state applications

Both applications and their independent Python calculations were defined before compiler performance measurements. Each application processes one million records and prints its final results to a list named output.

| Application | Work and independent reference |
| --- | --- |
| Sensor processing | Samples are calibrated against a 17-cell history ring, classified, stored and incorporated into a checksum through three levels of custom blocks. Each sample changes the input, history and checksum. The Python reference checks the checksum, both class counts and all 17 history values. |
| Invoice ledger | Orders select one of 13 prices and one of five quantities, apply a quantity discount, update revenue and generate a receipt checksum through nested custom blocks. The Python reference checks revenue, receipt checksum and order count. |

Short versions with 13 records also matched upstream Scratch VM 15.3.0. The recorded Scratch outputs are in results/scratch-reference.json. The generator can reproduce either input size.

## Final results

Each row is a separate comparison with six pairs. Pair order alternates, and every pair starts a new process for both implementations. Values are median full CLI wall times in milliseconds. The speedup divides the comparison runtime's median by the candidate's median.

| Application | Comparison runtime | Candidate ms | Comparison ms | Candidate speedup | Candidate faster pairs |
| --- | --- | ---: | ---: | ---: | ---: |
| Sensor processing | Glaucus 0.3.1 | 121.185 | 214.519 | 1.770× | 6/6 |
| Sensor processing | xyo-cpp Hotspot | 108.862 | 137.647 | 1.264× | 6/6 |
| Sensor processing | xyo-cpp default | 114.260 | 192.050 | 1.681× | 6/6 |
| Invoice ledger | Glaucus 0.3.1 | 103.591 | 208.488 | 2.013× | 6/6 |
| Invoice ledger | xyo-cpp Hotspot | 107.229 | 119.222 | 1.112× | 5/6 |
| Invoice ledger | xyo-cpp default | 107.118 | 133.330 | 1.245× | 5/6 |

All 72 process outputs matched the independent expected values. Each accepted sample records an output hash. All six Glaucus source/module hashes for each version and the xyo executable hash are recorded in results/paired.json.

The timed interval includes process startup, loading, compilation, execution, output and exit. Runs used logical CPU 4, 30 FPS, Node.js v24.22.3 and an AMD EPYC 9V74 host. Host load and CPU frequency were uncontrolled. Candidate medians differ between rows because each comparison has fresh candidate measurements. These measurements cover the two applications described here.

## Correctness

The accompanying repository test, verify-call-graph.cjs, checks 22 projects. Cases cover caller/callee definition order, mixed warp declarations, default arguments, random arguments evaluated once in order, nested procedure returns, stopping all execution, clone deletion, self-restarting broadcasts, nested loops and waits, self-recursion, mutual recursion, missing definitions and a 6,000-procedure unused call chain.

The original 21 behavior cases also pass on Glaucus 0.3.1. A separate particle simulation supplied during review matched all 258 independently calculated values on the compiler candidate.

The compiler emits the established generator calls when reachable operations include loops, waits, broadcast-and-wait or recursion. Warp inheritance continues through those calls. Direct function calls preserve the ordered statements and function-return boundaries of the previously generated non-suspending procedures.

## Reproduce

Use Python 3.8 or newer, Node.js and both runtime distributions. Keep each Glaucus CLI alongside its matching runtime modules. Run the following from this folder.

    python3 workloads.py --count 1000000 --out inputs
    python3 crossruntime.py \
      --base /path/to/v0.3.1/glaucus.cjs \
      --candidate /path/to/candidate/glaucus.cjs \
      --xyo /path/to/xyo \
      --pairs 6 --cpu 4 --out comparisons.json

Choose a permitted logical CPU on your Linux host, or omit the CPU argument. The runner tests xyo-cpp with XYO_JIT_MODE=hotspot and with its default configuration. Use the argument --xyo-modes hotspot to select one mode. The script checks every line of output before recording a successful timing.

To regenerate the small Scratch VM cross-check inputs, run the generator with --count 13 and a separate output directory. Run node verify-call-graph.cjs from the candidate repository for the targeted compiler regressions.
