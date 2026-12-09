'use strict';

// Find the state that a deterministic warp-loop iteration can change, including
// transitive custom blocks. A fixed point is proven at runtime by exact value
// comparison after an actual, uninterrupted execution. Independent scalar
// inductions are kept live. Their values must be invisible to the other work.
function analyzeFixedPoint(first, blocks, procedures, storage) {
    const data = new Set(['data_setvariableto','data_changevariableby','data_addtolist',
        'data_insertatlist','data_deleteoflist','data_deletealloflist','data_replaceitemoflist']);
    const control = new Set(['control_if','control_if_else','control_repeat','control_while',
        'control_repeat_until','control_for_each']);
    const reporters = new Set(['data_variable','data_listcontents','data_lengthoflist',
        'data_itemoflist','data_itemnumoflist','data_listcontainsitem','argument_reporter_string_number',
        'argument_reporter_boolean','operator_add','operator_subtract','operator_multiply',
        'operator_divide','operator_mod','operator_round','operator_equals','operator_lt','operator_gt',
        'operator_not','operator_and','operator_or','operator_join','operator_length','operator_letter_of',
        'operator_contains','operator_mathop','text','math_number','math_positive_number',
        'math_whole_number','math_integer','math_angle']);
    const reject = Symbol();
    function effects(root) {
        const seen = new Set(), traversed = new Set(), called = new Set(), reads = new Set(), writes = new Set();
        const lists = new Set(), appends = new Set();
        let costly = false, indexed = false;
        function visitInput(raw) {
            if (raw == null) return;
            if (Array.isArray(raw)) {
                if (raw[0] === 12) reads.add(storage([raw[1],raw[2]]));
                return;
            }
            const b = blocks[raw];
            if (!b || !reporters.has(b.opcode)) throw reject;
            if (seen.has(raw)) return;
            seen.add(raw);
            if (b.fields?.VARIABLE) reads.add(storage(b.fields.VARIABLE));
            if (b.opcode === 'data_itemoflist') indexed = true;
            for (const input of Object.values(b.inputs || {})) visitInput(input[1]);
        }
        function visitStatement(id) {
            if (seen.has(id)) return;
            seen.add(id);
            const b = blocks[id];
            if (!b) throw reject;
            if (b.opcode === 'procedures_call') {
                const p = procedures.get(b.mutation?.proccode);
                if (p && !called.has(p)) {
                    called.add(p);
                    visitStack(p.start);
                }
                costly = true;
            } else if (!data.has(b.opcode) && !control.has(b.opcode)) throw reject;
            if (b.fields?.VARIABLE) {
                const slot = storage(b.fields.VARIABLE);
                writes.add(slot);
                if (b.opcode === 'data_changevariableby') reads.add(slot);
            }
            if (b.fields?.LIST) {
                const list = storage(b.fields.LIST,true);
                lists.add(list);
                if (b.opcode === 'data_addtolist') appends.add(list);
                if (b.opcode !== 'data_addtolist' && b.opcode !== 'data_deletealloflist') indexed = true;
            }
            if (b.opcode.startsWith('control_') && !b.opcode.startsWith('control_if')) costly = true;
            for (const [key,input] of Object.entries(b.inputs || {})) {
                if (key.startsWith('SUBSTACK')) visitStack(input[1]);
                else visitInput(input[1]);
            }
        }
        function visitStack(id) {
            for (;id;id=blocks[id].next) {
                if (traversed.has(id)) return;
                traversed.add(id);
                visitStatement(id);
            }
        }
        visitStatement(root);
        return {reads,writes,lists,appends,costly,indexed};
    }

    const parts = [];
    try {
        const seen = new Set();
        for (let id=first;id;id=blocks[id].next) {
            if (seen.has(id)) return null;
            seen.add(id);
            parts.push({id,...effects(id)});
        }
    } catch (e) { if (e === reject) return null; throw e; }
    if (!parts.some(p=>p.costly)) return null;
    const steps = [], writes = new Set(), lists = new Set(), appends = new Set();
    let indexed = false;
    for (const part of parts) {
        const b = blocks[part.id], value = b.inputs?.VALUE?.[1];
        if (b.opcode === 'data_changevariableby' && Array.isArray(value) && value[0]>=4 && value[0]<=8) {
            const slot = storage(b.fields.VARIABLE);
            if (!parts.some(p=>p!==part && (p.reads.has(slot) || p.writes.has(slot)))) {
                steps.push(part.id);
                continue;
            }
        }
        for (const key of part.writes) writes.add(key);
        for (const key of part.lists) lists.add(key);
        for (const key of part.appends) appends.add(key);
        indexed ||= part.indexed;
    }
    return {steps,writes:[...writes],lists:[...lists],appends:[...appends],indexed};
}

function sameList(before, after) {
    if (before.length !== after.length) return false;
    for (let i=0;i<before.length;++i) if (!Object.is(before[i],after[i])) return false;
    return true;
}

module.exports = {analyzeFixedPoint, sameList};
