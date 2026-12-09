'use strict';

const assert = require('node:assert/strict');
const {compileProject, runProject} = require('./glaucus.cjs');

function builder() {
    const blocks = {}, variables = {};
    let serial = 0;
    const number = value => [1, [4, String(value)]];
    const text = value => [1, [10, value]];
    const ref = id => [2, id];
    function block(opcode, inputs={}, fields={}, extra={}) {
        const id = 'q' + ++serial;
        blocks[id] = {opcode, inputs, fields, next: null, ...extra};
        return id;
    }
    function chain(...ids) {
        for (let i=1; i<ids.length; i++) blocks[ids[i-1]].next = ids[i];
        return ids[0];
    }
    function variable(name) {
        variables[name] = [name, 0];
        return [3, [12, name, name], [10, '']];
    }
    const arg = name => ref(block('argument_reporter_string_number', {}, {VALUE: [name, null]}));
    const report = value => block('data_addtolist', {ITEM: value}, {LIST: ['output', 'output']});
    const call = (name, ...values) => block('procedures_call',
        Object.fromEntries(values.map((v,i) => ['arg'+i, v])), {}, {mutation: {proccode: name}});
    function define(name, names, warp, ...body) {
        const mutation = {proccode: name, argumentids: JSON.stringify(names.map((_,i) => 'arg'+i)),
            argumentnames: JSON.stringify(names), argumentdefaults: JSON.stringify(names.map(() => 'default')),
            warp: String(warp)};
        const proto = block('procedures_prototype', {}, {}, {mutation});
        chain(block('procedures_definition', {custom_block: [1, proto]}), ...body);
    }
    function hat(opcode, field, ...body) {
        return chain(block(opcode, {}, field, {topLevel: true}), ...body);
    }
    const math = (op, left, right) => ref(block('operator_'+op, {NUM1: left, NUM2: right}));
    const gt = (left, right) => ref(block('operator_gt', {OPERAND1: left, OPERAND2: right}));
    const condition = (test, ...body) => block('control_if', {CONDITION: test, SUBSTACK: ref(chain(...body))});
    const stop = scope => block('control_stop', {}, {STOP_OPTION: [scope, null]});
    const broadcast = (name, wait=false) => block(wait ? 'event_broadcastandwait' : 'event_broadcast',
        {BROADCAST_INPUT: [1, [11, name, name]]});
    const add = name => block('data_changevariableby', {VALUE: number(1)}, {VARIABLE: [name, name]});
    function project(sprite=false) {
        const stage = {isStage: true, name: 'Stage', variables: sprite ? {} : variables,
            lists: {output: ['output', []]}, blocks: sprite ? {} : blocks};
        const targets = [stage];
        if (sprite) targets.push({isStage: false, name: 'Sprite', variables, lists: {}, blocks});
        return {targets};
    }
    return {number, text, ref, block, chain, variable, arg, report, call, define, hat,
        math, gt, condition, stop, broadcast, add, project};
}

async function execute(project, expected) {
    const lines = [];
    let clock = 0;
    await runProject(project, {
        fps: 30, printList: 'output', print: value => lines.push(value), say: () => {},
        now: () => clock, sleep: async ms => {clock += ms;}
    });
    assert.deepEqual(lines, expected);
}

async function main() {
    let cases = 0;
    for (const outerWarp of [false, true]) for (const innerWarp of [false, true]) {
        for (const reverse of [false, true]) {
            const b = builder();
            const definitions = [
                () => b.define('outer %s', ['input'], outerWarp,
                    b.call('middle %s', b.arg('input')), b.report(b.text('outer returned'))),
                () => b.define('middle %s', ['input'], innerWarp,
                    b.condition(b.gt(b.number(1), b.number(0)), b.call('leaf %s', b.arg('input'))),
                    b.report(b.text('middle returned'))),
                () => b.define('leaf %s', ['input'], innerWarp,
                    b.report(b.arg('input')), b.stop('this script'), b.report(b.text('unreachable')))
            ];
            for (const define of reverse ? definitions.reverse() : definitions) define();
            b.hat('event_whenflagclicked', {}, b.call('outer %s', b.text('007')), b.call('outer %s'),
                b.report(b.text('hat returned')));
            await execute(b.project(), ['007', 'middle returned', 'outer returned',
                'default', 'middle returned', 'outer returned', 'hat returned']);
            cases++;
        }
    }
    {
        const b = builder();
        b.define('outer %n %n', ['first', 'second'], true,
            b.call('middle %n %n', b.arg('first'), b.arg('second')));
        b.define('middle %n %n', ['first', 'second'], false,
            b.call('leaf %n %n', b.arg('first'), b.arg('second')));
        b.define('leaf %n %n', ['first', 'second'], false,
            b.report(b.arg('first')), b.report(b.arg('second')), b.report(b.arg('first')));
        const random = () => b.ref(b.block('operator_random', {FROM: b.number(0), TO: b.number(100)}));
        b.hat('event_whenflagclicked', {}, b.call('outer %n %n', random(), random()));
        const saved = Math.random;
        let draws = 0;
        Math.random = () => (++draws) / 10;
        try {
            await execute(b.project(), ['10', '20', '10']);
            assert.equal(draws, 2, 'arguments are evaluated once in their original order');
        } finally {Math.random = saved;}
        cases++;
    }
    for (const warp of [false, true]) {
        const b = builder();
        b.define('outer %s', ['value'], warp, b.call('middle %s', b.arg('value')),
            b.report(b.text('unreachable outer')));
        b.define('middle %s', ['value'], warp, b.call('leaf %s', b.arg('value')),
            b.report(b.text('unreachable middle')));
        b.define('leaf %s', ['value'], warp, b.report(b.arg('value')), b.stop('all'));
        b.hat('event_whenflagclicked', {}, b.call('outer %s', b.text('stopped')),
            b.report(b.text('unreachable hat')));
        await execute(b.project(), ['stopped']);
        cases++;
    }
    {
        const b = builder();
        b.define('outer %s', ['value'], true, b.call('inner %s', b.arg('value')),
            b.report(b.text('unreachable clone')));
        b.define('inner %s', ['value'], false, b.report(b.arg('value')), b.block('control_delete_this_clone'));
        b.hat('event_whenflagclicked', {}, b.block('control_create_clone_of',
            {CLONE_OPTION: b.text('_myself_')}), b.report(b.text('created')));
        b.hat('control_start_as_clone', {}, b.call('outer %s', b.text('deleted')),
            b.report(b.text('unreachable clone hat')));
        await execute(b.project(true), ['created', 'deleted']);
        cases++;
    }
    {
        const b = builder();
        b.variable('arrivals');
        b.define('outer %n', ['unused'], false, b.call('inner %n', b.arg('unused')),
            b.report(b.variable('arrivals')));
        b.define('inner %n', ['unused'], true, b.add('arrivals'),
            b.condition(b.gt(b.number(2), b.variable('arrivals')), b.broadcast('again')));
        b.hat('event_whenflagclicked', {}, b.broadcast('again', true), b.report(b.text('sender finished')));
        b.hat('event_whenbroadcastreceived', {BROADCAST_OPTION: ['again', 'again']},
            b.call('outer %n', b.number(0)));
        await execute(b.project(), ['2', 'sender finished']);
        cases++;
    }
    for (const callerWarp of [false, true]) for (const calleeWarp of [false, true]) {
        const b = builder();
        b.define('outer %s', ['value'], callerWarp, b.call('middle %s', b.arg('value')),
            b.report(b.text('caller')));
        b.define('middle %s', ['value'], calleeWarp, b.call('leaf %s', b.arg('value')));
        const repeat = b.block('control_repeat', {TIMES: b.number(2), SUBSTACK: b.ref(b.report(b.arg('value')))});
        b.define('leaf %s', ['value'], false, repeat);
        b.hat('event_whenflagclicked', {}, b.call('outer %s', b.text('leaf')));
        b.hat('event_whenflagclicked', {}, b.report(b.text('peer')));
        await execute(b.project(), callerWarp || calleeWarp ?
            ['leaf', 'leaf', 'caller', 'peer'] : ['leaf', 'peer', 'leaf', 'caller']);
        cases++;
    }
    {
        const b = builder();
        b.define('outer %s', ['value'], true, b.call('inner %s', b.arg('value')), b.report(b.text('returned')));
        b.define('inner %s', ['value'], true, b.report(b.arg('value')),
            b.block('control_wait', {DURATION: b.number(0)}), b.report(b.arg('value')));
        b.hat('event_whenflagclicked', {}, b.call('outer %s', b.text('waiting')));
        b.hat('event_whenflagclicked', {}, b.report(b.text('peer')));
        await execute(b.project(), ['waiting', 'peer', 'waiting', 'returned']);
        cases++;
    }
    for (const mutual of [false, true]) {
        const b = builder();
        const left = 'left %n', right = mutual ? 'right %n' : left;
        b.define(left, ['n'], true,
            b.condition(b.gt(b.arg('n'), b.number(0)), b.call(right, b.math('subtract', b.arg('n'), b.number(1)))),
            b.report(b.arg('n')));
        if (mutual) b.define(right, ['n'], false, b.call(left, b.arg('n')));
        b.hat('event_whenflagclicked', {}, b.call(left, b.number(24)));
        const project = b.project();
        assert.match(compileProject(project), /function\* p0_0W/, 'recursive procedures keep their generator frame');
        await execute(project, Array.from({length: 25}, (_,i) => String(i)));
        cases++;
    }
    {
        const b = builder();
        b.define('outer %s', ['value'], false, b.call('missing %s', b.arg('value')), b.report(b.arg('value')));
        b.hat('event_whenflagclicked', {}, b.call('outer %s', b.text('completed')));
        await execute(b.project(), ['completed']);
        cases++;
    }
    {
        const b = builder(), depth = 6000;
        for (let i=0; i<depth; i++) {
            b.define('helper '+i, [], true, ...(i+1<depth ? [b.call('helper '+(i+1))] : []));
        }
        const source = compileProject(b.project());
        assert.doesNotThrow(() => new Function('rt', 'pr', 'options', source),
            'deep unused call graphs compile without overflowing the compiler stack');
        cases++;
    }
    console.log(cases + ' call-graph projects matched independent expected outputs.');
}

main().catch(error => {console.error(error); process.exitCode = 1;});
