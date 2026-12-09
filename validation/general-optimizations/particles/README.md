# Particle integration with nested custom blocks

The project advances 128 particles through 1,200,000 changing updates. Nested custom blocks update acceleration, velocity, position and wrap-around coordinates. Every final position and velocity is observable. A Python integer simulation computes all 258 expected output values.

Eight counterbalanced fresh CLI pairs on logical CPU 6 measured Glaucus 0.3.1 at 253.63 ms and the integrated development build at 164.43 ms. Both versions matched all expected outputs in every run. The development build finished 1.543 times sooner. Timings include process start, project loading, compilation, execution, output and exit.

The 4,096-step program was also run with the unmodified upstream Scratch VM 15.3.0 and its declared text-encoding 0.7.0 dependency. All 258 values matched the Python reference and both Glaucus builds. The valid SB3 files have an inert SVG backdrop. The initial fixture omitted that required metadata, which was corrected before these final measurements. The block programs and independent expected values were preserved.

xyo-cpp 1.3.7 produced 30 different values on the 4,096-step program and 44 different values on the full program, in both Hotspot and default modes. Its outputs and differences are recorded in reference-results.json. The Glaucus before-and-after timing report is particles-pairs.json.

## Reproduce

Run from this directory and choose an allowed logical CPU.

```sh
python3 particles.py particles.sb3 --steps 1200000
python3 particles.py particles-short.sb3 --steps 4096
python3 compare-particles.py --base /path/to/v0.3.1 --candidate /path/to/development \
  --output repeat.json --cpu 6
```

The comparison checks the project digest and every output line. To cross-check the smaller input, install Scratch VM 15.3.0 and its normal dependencies and run

```sh
node run-scratch.cjs /path/to/scratch-vm/dist/node/scratch-vm.js particles-short.sb3
```

The archived reference report records source, dependency, input and runtime hashes. All calculations use integers within the exactly representable Scratch numeric range.
