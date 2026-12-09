# Fixed-work scheduler checks

Four new Scratch projects exercise event dispatch with changing observable state. The project generator builds the entire program from scratch and reuses only the stage metadata and graphic assets of the supplied `performance.sb3` archive. Each receiver updates a rolling checksum using a changing payload and its subscriber index. Reordering, repeating or dropping a receiver can change the final value. A separate Python recurrence computes the expected output.

| Project | Work |
| --- | --- |
| `single.sb3` | 450,000 changing payloads, one state-updating subscriber, one checkpoint subscriber, literal message names. |
| `dynamic.sb3` | The same event count and updates, with the main message name supplied by a variable. |
| `multi.sb3` | 60,000 changing payloads, 24 state-updating subscribers in order and one checkpoint subscriber. |
| `burst.sb3` | 40,000 bursts of 16 broadcasts in a warp procedure. Receiving scripts restart on repeated delivery; five subscribers process the last payload of each burst. |

The generated projects use the Scratch SB3 broadcast menu encoding, including the broadcast stage ID on each receiver and the menu shadow for a dynamic message.

The benchmark runs the baseline and candidate as fresh Node.js 24 CLI processes on a single Linux logical CPU with `--fps 30 --print-list output`. Timings include compilation, startup, scheduling, work, output and exit. Each project is run in eight interleaved pairs, with the order reversed each round. The order of the four projects is shuffled with a fixed seed. All project outputs are checked after every launch. Run against two Glaucus checkouts using

```sh
python3 bench.py /path/to/baseline/glaucus.cjs /path/to/candidate/glaucus.cjs new-results.json --cpu 5 --rounds 8
```

`combined.json` contains the measured CLI times in milliseconds and the underlying pair order. `checks.json` contains the independent expected outputs. The archived SB3 files can be used directly. To regenerate their block programs, run `python3 events.py /path/to/performance.sb3`.


`short-reference.json` compares eight outer iterations of each program using the upstream Node distribution of @scratch/scratch-vm 15.3.0, Glaucus 0.3.1 and xyo-cpp Hotspot. Both Glaucus and the Scratch VM returned the independent expected output in all four projects. In the 24-subscriber project, the ordered checksum is 10530 in the Scratch VM and Glaucus and 23351 in xyo-cpp. An order-sensitive checksum compares the serial updates made by each subscriber. The xyo-cpp outputs match the other three probes. Use the 24-subscriber timings only for comparisons between Glaucus versions. The small probes are the same SB3 files as the measured projects with the outer repeat count reduced to eight.
