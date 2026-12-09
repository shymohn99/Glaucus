"""Generate changing-state applications with nested Scratch custom blocks.

Both inputs and Python reference outputs are defined before testing the compiler.
The projects contain no timing reporters or compiler-specific settings.
"""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile


class Project:
    def __init__(self):
        self.blocks = {}
        self.variables = {}
        self.lists = {'output': ['output', []]}
        self.procedures = {}

    def block(self, opcode, inputs=None, fields=None, **extra):
        key = 'b' + str(len(self.blocks))
        self.blocks[key] = dict(opcode=opcode, inputs=inputs or {}, fields=fields or {},
                                next=None, parent=None, shadow=False, topLevel=False, **extra)
        for value in (inputs or {}).values():
            if isinstance(value[1], str) and value[1] in self.blocks:
                self.blocks[value[1]]['parent'] = key
        return key

    def chain(self, *ids):
        for left, right in zip(ids, ids[1:]):
            self.blocks[left]['next'] = right
            self.blocks[right]['parent'] = left
        return ids[0]

    def ref(self, key):
        return [2, key]

    def number(self, value):
        return [1, [4, str(value)]]

    def string(self, value):
        return [1, [10, value]]

    def variable(self, name, initial=0):
        self.variables.setdefault(name, [name, initial])
        return [3, [12, name, name], [10, '']]

    def argument(self, name):
        return self.ref(self.block('argument_reporter_string_number', fields={'VALUE': [name, None]}))

    def math(self, op, left, right):
        return self.ref(self.block('operator_' + op, {'NUM1': left, 'NUM2': right}))

    def set(self, name, value):
        self.variable(name)
        return self.block('data_setvariableto', {'VALUE': value}, {'VARIABLE': [name, name]})

    def add(self, name, value):
        self.variable(name)
        return self.block('data_changevariableby', {'VALUE': value}, {'VARIABLE': [name, name]})

    def item(self, name, index):
        return self.ref(self.block('data_itemoflist', {'INDEX': index}, {'LIST': [name, name]}))

    def replace(self, name, index, value):
        return self.block('data_replaceitemoflist', {'INDEX': index, 'ITEM': value}, {'LIST': [name, name]})

    def repeat(self, count, *body):
        return self.block('control_repeat', {'TIMES': self.number(count), 'SUBSTACK': self.ref(self.chain(*body))})

    def condition(self, op, left, right):
        return self.ref(self.block('operator_' + op, {'OPERAND1': left, 'OPERAND2': right}))

    def choose(self, condition, yes, no):
        return self.block('control_if_else', {'CONDITION': condition, 'SUBSTACK': self.ref(yes), 'SUBSTACK2': self.ref(no)})

    def call(self, name, *arguments):
        return self.block('procedures_call', {'arg'+str(i): arg for i, arg in enumerate(arguments)},
                          mutation={'tagName': 'mutation', 'children': [], 'proccode': name})

    def define(self, name, argument_names, *body):
        ids = ['arg'+str(i) for i in range(len(argument_names))]
        mutation = dict(tagName='mutation', children=[], proccode=name, argumentids=json.dumps(ids), argumentnames=json.dumps(argument_names),
                        argumentdefaults=json.dumps([0]*len(ids)), warp='true')
        proto = self.block('procedures_prototype', mutation=mutation)
        definition = self.block('procedures_definition', {'custom_block': [1, proto]})
        self.blocks[definition].update(topLevel=True, x=0, y=100)
        if body:
            self.chain(definition, *body)
        self.procedures[name] = mutation

    def report(self, value):
        return self.block('data_addtolist', {'ITEM': value}, {'LIST': ['output', 'output']})

    def flag(self, *body):
        key = self.block('event_whenflagclicked')
        self.blocks[key].update(topLevel=True, x=0, y=0)
        self.chain(key, *body)

    def files(self):
        for block in self.blocks.values():
            if block['opcode'] == 'procedures_call':
                block['mutation'] = self.procedures[block['mutation']['proccode']].copy()
        svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><path fill="#fff" d="M0 0h2v2H0z"/></svg>'
        asset = hashlib.md5(svg).hexdigest()
        costume = dict(name='backdrop', assetId=asset, md5ext=asset+'.svg', dataFormat='svg',
                       rotationCenterX=1, rotationCenterY=1, bitmapResolution=1)
        stage = dict(isStage=True, name='Stage', variables=self.variables, lists=self.lists,
                     blocks=self.blocks, broadcasts={}, comments={}, currentCostume=0,
                     costumes=[costume], sounds=[], volume=100, layerOrder=0, tempo=60,
                     videoTransparency=50, videoState='on', textToSpeechLanguage=None)
        project = dict(targets=[stage], monitors=[], extensions=[], meta={'semver': '3.0.0', 'vm': '0.2.0'})
        return {'project.json': json.dumps(project, separators=(',', ':')).encode(), asset+'.svg': svg}


def sensors(count):
    p = Project()
    n, v, a, m = p.number, p.variable, p.argument, p.math
    history = [(17*i*i + 31*i + 5) % 257 for i in range(17)]
    p.lists['history'] = ['history', history.copy()]
    p.variable('checksum', 17)
    # Define callers before callees to check that graph analysis is order independent.
    p.define('accept sample %n %n', ['sequence', 'previous'],
        p.call('calibrate %n %n', m('mod', m('multiply', a('sequence'), n(13)), n(4093)), a('previous')),
        p.choose(p.condition('gt', v('reading'), n(2500)),
                 p.add('high samples', n(1)), p.add('low samples', n(1))),
        p.call('record value %n %n', v('reading'), a('sequence')))
    p.define('calibrate %n %n', ['raw', 'previous'],
        p.call('store reading %n', m('mod', m('add', m('multiply', a('raw'), n(3)), a('previous')), n(4093))))
    p.define('record value %n %n', ['reading', 'sequence'],
        p.call('store checksum %n', m('mod', m('add', m('add', m('multiply', v('checksum'), n(33)),
                    m('multiply', a('reading'), n(17))), a('sequence')), n(1000003))))
    p.define('store reading %n', ['value'], p.set('reading', a('value')))
    p.define('store checksum %n', ['value'], p.set('checksum', a('value')))
    p.define('process sensors', [],
        p.repeat(count, p.add('sequence', n(1)),
                 p.set('position', m('add', m('mod', v('sequence'), n(17)), n(1))),
                 p.call('accept sample %n %n', v('sequence'), p.item('history', v('position'))),
                 p.replace('history', v('position'), v('reading'))))
    dump = [p.report(v(name)) for name in ['checksum', 'high samples', 'low samples']]
    dump += [p.report(p.item('history', n(i))) for i in range(1, 18)]
    p.flag(p.call('process sensors'), *dump)
    checksum, high = 17, 0
    for sequence in range(1, count+1):
        i = sequence % 17
        reading = ((sequence*13 % 4093)*3 + history[i]) % 4093
        high += reading > 2500
        checksum = (checksum*33 + reading*17 + sequence) % 1000003
        history[i] = reading
    return p.files(), list(map(str, [checksum, high, count-high, *history]))


def ledger(count):
    p = Project()
    n, v, a, m = p.number, p.variable, p.argument, p.math
    prices = [113, 205, 79, 441, 305, 17, 632, 955, 221, 515, 127, 39, 707]
    p.lists['prices'] = ['prices', prices.copy()]
    # Each order obtains its price, applies a quantity discount and updates both
    # the revenue and a receipt checksum through independently reusable blocks.
    p.variable('receipt checksum', 11)
    p.define('process order %n %n', ['sku', 'quantity'],
        p.call('price order %n %n', p.item('prices', a('sku')), a('quantity')),
        p.call('post invoice %n %n', v('invoice amount'), a('sku')))
    p.define('price order %n %n', ['price', 'quantity'],
        p.choose(p.condition('gt', a('quantity'), n(3)),
            p.call('multiply price %n %n', m('subtract', a('price'), n(7)), a('quantity')),
            p.call('multiply price %n %n', a('price'), a('quantity'))))
    p.define('multiply price %n %n', ['price', 'quantity'],
        p.set('invoice amount', m('multiply', a('price'), a('quantity'))))
    p.define('post invoice %n %n', ['amount', 'sku'],
        p.add('revenue', a('amount')),
        p.call('update receipt %n', m('add', a('amount'), m('multiply', a('sku'), n(31)))))
    p.define('update receipt %n', ['value'],
        p.set('receipt checksum', m('mod', m('add', m('multiply', v('receipt checksum'), n(17)), a('value')), n(1048583))))
    p.define('process orders', [],
        p.repeat(count, p.add('order', n(1)),
            p.call('process order %n %n', m('add', m('mod', m('multiply', v('order'), n(7)), n(13)), n(1)),
                   m('add', m('mod', v('order'), n(5)), n(1)))))
    p.flag(p.call('process orders'), p.report(v('revenue')), p.report(v('receipt checksum')), p.report(v('order')))
    revenue, checksum = 0, 11
    for order in range(1, count+1):
        sku, quantity = order*7 % 13, order % 5 + 1
        price = prices[sku] - (7 if quantity > 3 else 0)
        amount = price * quantity
        revenue += amount
        checksum = (checksum*17 + amount + (sku+1)*31) % 1048583
    return p.files(), list(map(str, [revenue, checksum, count]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--count', type=int, default=1000000)
    parser.add_argument('--out', type=Path, default=Path(__file__).parent/'inputs')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    report = {}
    for name, create in [('sensors', sensors), ('ledger', ledger)]:
        files, expected = create(args.count)
        path = args.out / (name+'.sb3')
        with zipfile.ZipFile(path, 'w') as z:
            for file, content in files.items():
                info = zipfile.ZipInfo(file, date_time=(2026, 12, 9, 0, 0, 0))
                z.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED)
        report[name] = dict(count=args.count, expected=expected,
                            sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    (args.out/'expected.json').write_text(json.dumps(report, indent=2)+'\n')
