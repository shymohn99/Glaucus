'use strict';
const assert = require('node:assert/strict');
const { runProject } = require('./glaucus.cjs');

function project({ warp, wait, scope, supplied }) {
    const blocks = {};
    let serial = 0;
    function block(opcode, inputs = {}, fields = {}, extra = {}) {
        const id = 'block' + ++serial;
        blocks[id] = { opcode, inputs, fields, next: null, ...extra };
        return id;
    }
    function chain(...ids) {
        for (let i = 1; i < ids.length; ++i) blocks[ids[i - 1]].next = ids[i];
        return ids[0];
    }
    const text = s => [1, [10, s]];
    const ref = id => [2, id];
    const emit = value => block('data_addtolist', { ITEM: value }, { LIST: ['output', 'out'] });
    const stop = value => block('control_stop', {}, { STOP_OPTION: [value, null] });
    const value = () => ref(block('argument_reporter_string_number', {}, { VALUE: ['name', null] }));
    const mutation = { proccode: 'record %s', argumentids: '["arg"]', argumentnames: '["name"]',
        argumentdefaults: '["default"]', warp: String(warp) };
    const proto = block('procedures_prototype', {}, {}, { mutation });
    const definition = block('procedures_definition', { custom_block: [1, proto] });
    const same = block('operator_equals', { OPERAND1: value(), OPERAND2: text(supplied ?? 'default') });
    const body = [definition, emit(value())];
    if (wait) body.push(block('control_wait', { DURATION: [1, [4, '0']] }));
    body.push(block('control_if', { CONDITION: ref(same), SUBSTACK: ref(stop(scope)) }), emit(text('past stop')));
    chain(...body);
    const flag = block('event_whenflagclicked', {}, {}, { topLevel: true });
    const call = block('procedures_call', supplied == null ? {} : { arg: text(supplied) }, {}, { mutation });
    chain(flag, call, emit(text('caller resumed')), stop('this script'), emit(text('past caller stop')));
    return { targets: [{ isStage: true, name: 'Stage', lists: { out: ['output', []] }, variables: {}, blocks }] };
}

async function main() {
    let count = 0;
    for (const warp of [true, false]) for (const wait of [true, false]) {
        for (const scope of ['all', 'this script']) for (const supplied of [undefined, 'sample']) {
            const lines = [];
            let clock = 0;
            await runProject(project({ warp, wait, scope, supplied }), {
                fps: 30, printList: 'output', print: line => lines.push(line), say: () => {},
                now: () => ++clock, sleep: async ms => { clock += ms; }
            });
            const expected = [supplied ?? 'default'];
            if (scope === 'this script') expected.push('caller resumed');
            assert.deepEqual(lines, expected, JSON.stringify({ warp, wait, scope, supplied }));
            ++count;
        }
    }
    console.log('Verified ' + count + ' procedure return and stop cases.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
