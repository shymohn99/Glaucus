# Run Glaucus 0.3.1 on ScratchBench

Glaucus runs headless Scratch 3 projects in Node.js. Its ScratchBench adapter starts the supplied project at 30 fps and streams its output list. On Linux the runtime can compile eligible numeric loops with the system C compiler. The JavaScript backend also runs without a C toolchain.

## Run the submitted adapter

Use Node.js 24 and the dependencies from the ScratchBench checkout. The registration change is in [pull request #9](https://github.com/gradylink/scratch-bench/pull/9). From a checkout containing that adapter, run

```sh
bun run bench --runtime glaucus --suite performance
```

The adapter fetches the tagged Glaucus source on first setup, checks its commit and uses the verified copy for subsequent offline runs. Please record the CPU, Node.js version, C compiler and runtime commit with the results.

## Run the vendored adapter

The standalone registration.patch includes the runtime sources, adapter and regression tests. Apply it to Mistium ScratchBench revision `5912806787ca0fc04dca19ee3b0f03299fa8c941`. Run these commands from that checkout.

```sh
git apply --check /path/to/registration.patch
git apply /path/to/registration.patch
node runtimes/glaucus/glaucus.cjs --version
bun run bench --runtime glaucus --suite performance
```

For runtime regression commands, read `runtimes/glaucus/README.md` in the patched checkout. The release evaluation covers the 47 headless performance workloads and additional fixed-work Scratch projects with changing data. Eligible deterministic warp loops can reuse an unchanged state. Scores measure the work that the project reports. The official rankings are measured and published by the operator.

[Performance data and reproduction instructions](validation/v0.3.1/)
