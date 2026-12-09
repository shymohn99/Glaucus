"""Build a changing-state particle simulation and an independent integer oracle."""

import argparse
import hashlib
import json
from pathlib import Path
import zipfile


BACKDROP_SVG = b'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><path fill="#fff" d="M0 0h2v2H0z"/></svg>'
BACKDROP_ID = hashlib.md5(BACKDROP_SVG).hexdigest()


class Blocks:
    def __init__(self):
        self.blocks = {}
        self.procedures = {}

    def block(self, opcode, inputs=None, fields=None, **extra):
        key = f"node{len(self.blocks)}"
        self.blocks[key] = dict(opcode=opcode, inputs=inputs or {}, fields=fields or {},
                               next=None, parent=None, shadow=False, topLevel=False, **extra)
        for wrapper in self.blocks[key]["inputs"].values():
            child = wrapper[1]
            if isinstance(child, str):
                self.blocks[child]["parent"] = key
        return key

    def chain(self, *nodes):
        for first, second in zip(nodes, nodes[1:]):
            self.blocks[first]["next"] = second
            self.blocks[second]["parent"] = first
        return nodes[0]

    def op(self, operation, left, right):
        prefix = "OPERAND" if operation in ("gt", "lt", "equals") else "NUM"
        return ref(self.block("operator_" + operation,
                              {prefix + "1": left, prefix + "2": right}))

    def parameter(self, name):
        return ref(self.block("argument_reporter_string_number", fields={"VALUE": [name, None]}))

    def define(self, name, arguments, body, warp=False):
        mutation = dict(tagName="mutation", children=[], proccode=name,
                        argumentids=json.dumps([f"arg{i}" for i in range(len(arguments))]),
                        argumentnames=json.dumps(arguments),
                        argumentdefaults=json.dumps([0 for _ in arguments]), warp=str(warp).lower())
        inputs = {}
        for i, argument in enumerate(arguments):
            reporter = self.block("argument_reporter_string_number", fields={"VALUE": [argument, None]})
            self.blocks[reporter]["shadow"] = True
            inputs[f"arg{i}"] = [1, reporter]
        proto = self.block("procedures_prototype", inputs)
        self.blocks[proto].update(shadow=True, mutation=mutation)
        definition = self.block("procedures_definition", {"custom_block": [1, proto]})
        self.blocks[definition].update(topLevel=True, x=0, y=len(self.procedures) * 80)
        self.chain(definition, *body)
        self.procedures[name] = mutation

    def call(self, name, *arguments):
        key = self.block("procedures_call", {f"arg{i}": arg for i, arg in enumerate(arguments)})
        self.blocks[key]["mutation"] = self.procedures[name]
        return key

    def set(self, name, value):
        return self.block("data_setvariableto", {"VALUE": value}, {"VARIABLE": [name, name]})

    def item(self, name, position):
        return ref(self.block("data_itemoflist", {"INDEX": position}, {"LIST": [name, name]}))

    def put(self, name, position, value):
        return self.block("data_replaceitemoflist", {"INDEX": position, "ITEM": value},
                          {"LIST": [name, name]})

    def emit(self, value):
        return self.block("data_addtolist", {"ITEM": value}, {"LIST": ["output", "output"]})

    def choose(self, condition, *body):
        return self.block("control_if", {"CONDITION": condition, "SUBSTACK": ref(self.chain(*body))})


def num(value):
    return [1, [4, str(value)]]


def var(name):
    return [3, [12, name, name], [4, "0"]]


def ref(key):
    return [2, key]


def build(steps):
    b = Blocks()
    p = b.parameter
    b.define("wrap position %n %n", ["particle", "coordinate"], [
        b.set("coordinate", p("coordinate")),
        b.choose(b.op("lt", var("coordinate"), num(0)),
                 b.set("coordinate", b.op("add", var("coordinate"), num(4093)))),
        b.choose(b.op("gt", var("coordinate"), num(4092)),
                 b.set("coordinate", b.op("subtract", var("coordinate"), num(4093)))),
        b.put("positions", p("particle"), var("coordinate")),
    ])
    b.define("move particle %n", ["particle"], [
        b.call("wrap position %n %n", p("particle"),
               b.op("add", b.item("positions", p("particle")), b.item("velocities", p("particle")))),
    ])
    b.define("accelerate %n %n", ["particle", "force"], [
        b.set("velocity", b.op("add", b.item("velocities", p("particle")), p("force"))),
        b.choose(b.op("gt", var("velocity"), num(31)), b.set("velocity", num(-31))),
        b.choose(b.op("lt", var("velocity"), num(-31)), b.set("velocity", num(31))),
        b.put("velocities", p("particle"), var("velocity")),
    ])
    b.define("advance %n %n", ["particle", "wind"], [
        b.call("accelerate %n %n", p("particle"), b.op("subtract", b.op("mod", p("wind"), num(7)), num(3))),
        b.call("move particle %n", p("particle")),
    ])
    body = b.chain(
        b.set("sequence", b.op("add", var("sequence"), num(1))),
        b.set("wind", b.op("mod", b.op("add", b.op("multiply", var("wind"), num(37)), num(17)), num(257))),
        b.call("advance %n %n", b.op("add", b.op("mod", var("sequence"), num(128)), num(1)), var("wind")),
    )
    b.define("simulate", [], [b.block("control_repeat", {"TIMES": num(steps), "SUBSTACK": ref(body)})], warp=True)
    flag = b.block("event_whenflagclicked")
    b.blocks[flag].update(topLevel=True, x=500, y=0)
    nodes = [flag, b.call("simulate"), b.emit(var("sequence")), b.emit(var("wind"))]
    for name in ("positions", "velocities"):
        for i in range(128):
            nodes.append(b.emit(b.item(name, num(i + 1))))
    b.chain(*nodes)
    positions = [i * 13 % 4093 for i in range(128)]
    velocities = [i * 7 % 31 - 15 for i in range(128)]
    costume = dict(name="backdrop", assetId=BACKDROP_ID, md5ext=BACKDROP_ID + ".svg",
                   dataFormat="svg", bitmapResolution=1, rotationCenterX=1, rotationCenterY=1)
    stage = dict(isStage=True, name="Stage", variables={k: [k, v] for k, v in
                 dict(sequence=0, wind=7, coordinate=0, velocity=0).items()},
                 lists={k: [k, v.copy()] for k, v in dict(output=[], positions=positions, velocities=velocities).items()},
                 broadcasts={}, blocks=b.blocks, comments={}, currentCostume=0, costumes=[costume], sounds=[],
                 volume=100, layerOrder=0, tempo=60, videoTransparency=50, videoState="on",
                 textToSpeechLanguage=None)
    project = dict(targets=[stage], monitors=[], extensions=[], meta={"semver": "3.0.0"})
    wind = 7
    for sequence in range(1, steps + 1):
        i = sequence % 128
        wind = (wind * 37 + 17) % 257
        velocity = velocities[i] + wind % 7 - 3
        if velocity > 31:
            velocity = -31
        if velocity < -31:
            velocity = 31
        velocities[i] = velocity
        positions[i] = (positions[i] + velocity) % 4093
    return project, [str(v) for v in [steps, wind, *positions, *velocities]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--steps", type=int, default=1200000)
    args = parser.parse_args()
    project, expected = build(args.steps)
    with zipfile.ZipFile(args.output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        entry = zipfile.ZipInfo("project.json", (2026, 1, 1, 0, 0, 0))
        archive.writestr(entry, json.dumps(project, separators=(",", ":")), compress_type=zipfile.ZIP_DEFLATED)
        asset = zipfile.ZipInfo(BACKDROP_ID + ".svg", (2026, 1, 1, 0, 0, 0))
        archive.writestr(asset, BACKDROP_SVG, compress_type=zipfile.ZIP_DEFLATED)
    description = dict(steps=args.steps, expected=expected, sha256=hashlib.sha256(args.output.read_bytes()).hexdigest())
    args.output.with_suffix(".json").write_text(json.dumps(description, indent=2) + "\n")
    print(args.output, args.steps, len(expected), "checked outputs")


if __name__ == "__main__":
    main()
