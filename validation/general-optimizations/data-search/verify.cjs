'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {performance} = require('node:perf_hooks');
let repositoryRoot = __dirname;
while (!fs.existsSync(path.join(repositoryRoot, 'glaucus.cjs'))) {
    const parent = path.dirname(repositoryRoot);
    if (parent === repositoryRoot) throw Error('Run this file from a Glaucus checkout');
    repositoryRoot = parent;
}
const {runProject} = require(path.join(repositoryRoot, 'glaucus.cjs'));

const values = [
    0, -0, 1, -1, 7, 16, 255, 1.5, -1.5, 1e-7, 1e20, 1e21,
    Number.MIN_VALUE, Number.MAX_VALUE, Number.MAX_SAFE_INTEGER,
    true, false, '', ' ', '\t\n', '\u00a0', '\ufeff', '0', '-0', '0000',
    '1', '01', '1.0', '+1', ' 1 ', '1e0', '1E0', '0x1', '0X1', '0o1', '0b1',
    '7', '007', '7.0', '0x10', '16', '0XFF', '255', '.5', '-1.5',
    '1e-7', '0.0000001', '1E20', '1e21', '5e-324', '1.7976931348623157e+308',
    '9007199254740991', '9007199254740992', 'true', 'TRUE', 'false', 'FALSE',
    'Alpha', 'ALPHA', 'alpha', '\u0130', 'i\u0307', '\u212a', 'k',
    'NaN', 'nan', 'NAN', 'Infinity', 'infinity', '+Infinity', '-Infinity', '-infinity',
    'missing', NaN, Infinity, -Infinity,
];
const widths = [8, 31, 32, 65];
const fixtureFile = path.join(__dirname, 'coercion-reference.json');

function projectFor(records) {
    const blocks = {};
    function block(opcode, inputs = {}, fields = {}, extra = {}) {
        const id = 'b' + Object.keys(blocks).length;
        blocks[id] = {opcode, inputs, fields, next: null, ...extra};
        return id;
    }
    function chain(...ids) {
        for (let i = 1; i < ids.length; ++i) blocks[ids[i - 1]].next = ids[i];
        return ids[0];
    }
    const number = value => [1, [4, value]];
    function scalar(value) {
        if (typeof value === 'boolean') {
            return [2, block('operator_equals', {OPERAND1: number(1), OPERAND2: number(value ? 1 : 2)})];
        }
        if (typeof value === 'number' && !Number.isFinite(value)) {
            const numerator = Number.isNaN(value) ? 0 : value > 0 ? 1 : -1;
            return [2, block('operator_divide', {NUM1: number(numerator), NUM2: number(0)})];
        }
        if (Object.is(value, -0)) {
            return [2, block('operator_multiply', {NUM1: number(-1), NUM2: number(0)})];
        }
        return typeof value === 'number' ? number(value) : [1, [10, value]];
    }
    const initial = [];
    for (const [list, entries] of [['records', records], ['queries', values]]) {
        for (let i = 0; i < entries.length; ++i) {
            initial.push(block('data_addtolist', {ITEM: scalar(entries[i])}, {LIST: [list, list]}));
        }
    }
    const index = [3, [12, 'index', 'index'], [4, 0]];
    const query = () => [2, block('data_itemoflist', {INDEX: index}, {LIST: ['queries', 'queries']})];
    const search = () => [2, block('data_itemnumoflist', {ITEM: query()}, {LIST: ['records', 'records']})];
    const contains = () => [2, block('data_listcontainsitem', {ITEM: query()}, {LIST: ['records', 'records']})];
    const body = chain(
        block('data_changevariableby', {VALUE: number(1)}, {VARIABLE: ['index', 'index']}),
        block('data_addtolist', {ITEM: search()}, {LIST: ['output', 'output']}),
        block('data_addtolist', {ITEM: contains()}, {LIST: ['output', 'output']}),
    );
    const repeat = block('control_repeat', {TIMES: number(values.length), SUBSTACK: [2, body]});
    const mutation = {
        proccode: 'check comparisons', argumentids: '[]', argumentnames: '[]',
        argumentdefaults: '[]', warp: 'true',
    };
    const prototype = block('procedures_prototype', {}, {}, {mutation, shadow: true});
    chain(block('procedures_definition', {custom_block: [1, prototype]}, {}, {topLevel: true}), ...initial, repeat);
    chain(block('event_whenflagclicked', {}, {}, {topLevel: true}), block('procedures_call', {}, {}, {mutation}));
    return {
        targets: [{
            isStage: true, name: 'Stage', variables: {index: ['index', 0]},
            lists: {records: ['records', []], queries: ['queries', []], output: ['output', []]},
            blocks,
        }],
    };
}

async function main() {
    const referencePath = process.argv[2];
    const reference = referencePath ? require(path.resolve(referencePath)) : null;
    const fixture = reference ? {
        source: 'scratch-vm/src/util/cast.js',
        source_sha256: crypto.createHash('sha256').update(fs.readFileSync(referencePath)).digest('hex'),
        expected: [],
    } : JSON.parse(fs.readFileSync(fixtureFile));
    let caseIndex = 0;
    for (const width of widths) {
        for (const value of values) {
            const records = Array.from({length: width}, (_, i) => 'unmatched-entry-' + i);
            records[3] = value;
            records[width - 1] = value;
            const expected = reference ? values.flatMap(key => {
                const position = records.findIndex(entry => reference.compare(entry, key) === 0) + 1;
                return [String(position), String(position > 0)];
            }) : fixture.expected[caseIndex];
            if (reference) fixture.expected.push(expected);
            const output = [];
            await runProject(projectFor(records), {
                fps: 30, printList: 'output', nativeLoops: false, optimizeLoops: false,
                now: () => performance.now(),
                sleep: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
                print: line => output.push(line), say: () => {},
            });
            assert.deepEqual(output, expected, 'case ' + caseIndex + ', width ' + width + ', value ' + String(value));
            ++caseIndex;
        }
    }
    assert.equal(fixture.expected.length, caseIndex);
    if (reference) fs.writeFileSync(fixtureFile, JSON.stringify(fixture) + '\n');
    console.log(JSON.stringify({projects: caseIndex, searches: caseIndex * values.length, output_checks: caseIndex * values.length * 2, matches: true}));
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
