"""Create a changing population of sensors with independently simulated state."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import zipfile

from scratch_blocks import Blocks, lit, var


def build(template, path, rounds, staggered=False):
    with zipfile.ZipFile(template) as archive:
        source = json.loads(archive.read('project.json'))
        assets = {name: archive.read(name) for name in archive.namelist() if name != 'project.json'}
    stage, sensor = deepcopy(source['targets'][:2])
    for order, target in enumerate((stage, sensor)):
        target.update(variables={}, lists={}, broadcasts={}, blocks={}, comments={}, layerOrder=order)
    sensor['name'] = 'Sensor'
    channels = ('sample', 'decay', 'bias', 'audit', 'flush')
    stage['broadcasts'] = {name: name for name in channels}
    global_state = dict(issued=0, born=0, retired=0, turn=0, impulse=17, total=0, audits=0)
    local_state = dict(active=0, ident=0, state=0, age=0)
    if staggered:
        local_state['lifetime'] = 0
    stage['variables'] = {name: [name, initial] for name, initial in global_state.items()}
    stage['lists'] = {'output': ['output', []]}
    sensor['variables'] = {name: [name, initial] for name, initial in local_state.items()}
    producer, consumer = Blocks(), Blocks()
    stage['blocks'], sensor['blocks'] = producer.blocks, consumer.blocks

    def modulo(builder, value, modulus):
        return builder.op('mod', value, lit(modulus))

    def broadcast(name):
        return producer.block('event_broadcastandwait', {'BROADCAST_INPUT': [1, [11, name, name]]})

    mutation = dict(tagName='mutation', children=[], proccode='create sensors', argumentids='[]', warp='true')
    prototype = producer.block('procedures_prototype', mutation={**mutation, 'argumentnames': '[]', 'argumentdefaults': '[]'}, shadow=True)
    definition = producer.block('procedures_definition', {'custom_block': [1, prototype]}, topLevel=True, x=180, y=20)
    menu = producer.block('control_create_clone_of_menu', fields={'CLONE_OPTION': ['Sensor', None]}, shadow=True)
    create = producer.block('control_create_clone_of', {'CLONE_OPTION': [1, menu]})
    producer.stack(definition, producer.repeat(8, create), producer.add('issued', lit(8)))
    ready = producer.op('equals', var('born'), var('issued'), 'OPERAND')

    def periodic(period, channel):
        test = producer.op('equals', modulo(producer, var('turn'), period), lit(0), 'OPERAND')
        return producer.block('control_if', {'CONDITION': test, 'SUBSTACK': [2, broadcast(channel)]})

    step = [producer.add('turn', lit(1)), producer.block('procedures_call', mutation=mutation),
            producer.block('control_wait_until', {'CONDITION': ready}),
            producer.put('impulse', modulo(producer, producer.op('add', producer.op('multiply', var('impulse'), lit(11)), lit(19)), 4093)),
            broadcast('sample'), periodic(5, 'decay'), periodic(11, 'bias'), periodic(17, 'audit')]
    producer.stack(producer.top('event_whenflagclicked'), producer.repeat(rounds, *step), broadcast('flush'),
                   *(producer.emit(name) for name in ('born', 'retired', 'total', 'audits')))
    initialize = [consumer.add('born', lit(1)), consumer.put('active', lit(1)), consumer.put('ident', var('born')),
                  consumer.put('state', modulo(consumer, consumer.op('multiply', var('ident'), lit(13)), 65521))]
    if staggered:
        initialize.append(consumer.put('lifetime', consumer.op('add', modulo(consumer, var('ident'), 17), lit(15))))
    consumer.stack(consumer.top('control_start_as_clone'), *initialize)

    def retire():
        return [consumer.add('total', var('state')), consumer.add('retired', lit(1)), consumer.block('control_delete_this_clone')]

    new_state = modulo(consumer, consumer.op('add', consumer.op('add', consumer.op('multiply', var('state'), lit(3)), var('impulse')), var('ident')), 65521)
    age_limit = consumer.op('equals', var('age'), var('lifetime') if staggered else lit(32), 'OPERAND')
    scripts = {
        'sample': [consumer.put('state', new_state), consumer.add('age', lit(1)),
                   consumer.block('control_if', {'CONDITION': age_limit, 'SUBSTACK': [2, consumer.stack(*retire())]})],
        'decay': [consumer.put('state', modulo(consumer, consumer.op('multiply', var('state'), lit(5)), 65521))],
        'bias': [consumer.put('state', modulo(consumer, consumer.op('add', var('state'), var('turn')), 65521))],
        'audit': [consumer.add('audits', consumer.op('add', var('state'), var('ident')))],
        'flush': retire(),
    }
    for channel, body in scripts.items():
        enabled = consumer.op('equals', var('active'), lit(1), 'OPERAND')
        hat = consumer.top('event_whenbroadcastreceived', {'BROADCAST_OPTION': [channel, channel]})
        consumer.stack(hat, consumer.block('control_if', {'CONDITION': enabled, 'SUBSTACK': [2, consumer.stack(*body)]}))
    program = {**source, 'targets': [stage, sensor], 'monitors': []}
    with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('project.json', json.dumps(program, separators=(',', ':')))
        for name, content in assets.items():
            archive.writestr(name, content)

    population = []
    births = total = audits = 0
    impulse = 17
    for turn in range(1, rounds + 1):
        for _ in range(8):
            births += 1
            population.append({'id': births, 'state': births * 13 % 65521, 'age': 0})
        impulse = (impulse * 11 + 19) % 4093
        survivors = []
        for record in population:
            record['state'] = (record['state'] * 3 + impulse + record['id']) % 65521
            record['age'] += 1
            if record['age'] == (record['id'] % 17 + 15 if staggered else 32):
                total += record['state']
            else:
                survivors.append(record)
        population = survivors
        for record in population:
            if turn % 5 == 0:
                record['state'] = record['state'] * 5 % 65521
            if turn % 11 == 0:
                record['state'] = (record['state'] + turn) % 65521
            if turn % 17 == 0:
                audits += record['state'] + record['id']
    total += sum(record['state'] for record in population)
    return list(map(str, (births, births, total, audits)))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('template', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--rounds', type=int, default=10000)
    parser.add_argument('--staggered', action='store_true')
    args = parser.parse_args()
    args.destination.mkdir(parents=True, exist_ok=True)
    label = 'staggered' if args.staggered else 'sensors'
    expected = build(args.template, args.destination / (label + '.sb3'), args.rounds, args.staggered)
    checks = args.destination / 'checks.json'
    values = json.loads(checks.read_text()) if checks.exists() else {}
    values[label] = expected
    checks.write_text(json.dumps(values, indent=2) + '\n')
    print(expected)
