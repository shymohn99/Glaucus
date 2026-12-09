# Register Glaucus VM 0.3.0 for ScratchBench performance

`registration.patch` adds the Glaucus headless runtime and its adapter to the runtime registry under the ID `glaucus`. The adapter launches Node.js 24 at 30 FPS and streams the project's output list. The Linux native loop backend builds locally at project startup when `cc` is available. The JavaScript backend works without a C toolchain. Please record the Node version, C compiler and CPU with the official results.

Apply the patch to the Mistium ScratchBench checkout at revision `5912806787ca0fc04dca19ee3b0f03299fa8c941` and run from the repository root.

```sh
git apply --check /path/to/registration.patch
git apply /path/to/registration.patch
node runtimes/glaucus/glaucus.cjs --version
bun run bench --runtime glaucus --suite performance
```

`runtimes/glaucus/README.md` lists the standalone correctness tests. The release covers the 47 performance workloads. Graphics, audio, the full parity suite and real-project replays remain outside its coverage. Official placement requires measurement and publication by the operator.

[ScratchBench pull request #9](https://github.com/gradylink/scratch-bench/pull/9) uses a smaller adapter that fetches the code from the original v0.3.0 tag. The patch above includes the runtime sources from this checkout and uses the current CLI filename.
