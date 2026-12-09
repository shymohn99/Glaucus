'use strict';

const maximum = BigInt(Number.MAX_SAFE_INTEGER);

function literalInteger(input) {
    if (!Array.isArray(input) || input[0] < 4 || input[0] > 8) return null;
    const n = Number(input[1]);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// Solve straight-line integer recurrences in a warp repeat. Every intermediate
// Scratch arithmetic operation must have an exact binary64 result for the guard.
function planRecurrence(blocks, start, rawCount, resolve) {
    const count = literalInteger(rawCount);
    if (count === null || count < 32 || count > 65536) return null;
    const names = new Map(), changed = new Set(), reductions = new Set(), operations = [];
    let modulus = null;
    function variable(field) {
        const name = resolve(field);
        if (!names.has(name)) names.set(name, names.size);
        return names.get(name);
    }
    function read(input) {
        const n = literalInteger(input);
        if (n !== null && n <= 65536) {
            // An unnormalized Scratch number shadow can be observable as text after a copy.
            if (typeof input[1] !== 'number' && String(n) !== input[1]) return null;
            return { constant: BigInt(n) };
        }
        if (Array.isArray(input) && input[0] === 12) return { slot: variable([input[1], input[2]]) };
        const b = typeof input === 'string' ? blocks[input] : null;
        if (!b) return null;
        if (b.opcode === 'data_variable') return { slot: variable(b.fields.VARIABLE) };
        if (b.opcode !== 'operator_add' && b.opcode !== 'operator_multiply') return null;
        const left = read(b.inputs.NUM1?.[1]), right = read(b.inputs.NUM2?.[1]);
        if (!left || !right) return null;
        if (b.opcode === 'operator_add') return { left, right };
        if (left.constant !== undefined) return { scale: left.constant, value: right };
        if (right.constant !== undefined) return { scale: right.constant, value: left };
        return null;
    }
    const seen = new Set();
    for (let id = start; id; id = blocks[id].next) {
        if (seen.has(id) || seen.size >= 64) return null;
        seen.add(id);
        const b = blocks[id];
        if (!b || !['data_setvariableto', 'data_changevariableby'].includes(b.opcode)) return null;
        const dest = variable(b.fields.VARIABLE);
        const input = b.inputs.VALUE?.[1], rhs = typeof input === 'string' ? blocks[input] : null;
        if (rhs?.opcode === 'operator_mod' && b.opcode === 'data_setvariableto') {
            const divisor = literalInteger(rhs.inputs.NUM2?.[1]), value = read(rhs.inputs.NUM1?.[1]);
            if (!divisor || divisor > 4000000 || value?.slot !== dest || !changed.has(dest)) return null;
            if (modulus !== null && modulus !== divisor) return null;
            modulus = divisor;
            reductions.add(dest);
        } else {
            if (modulus !== null) return null;
            const value = read(input);
            if (!value) return null;
            changed.add(dest);
            operations.push({ dest, value, add: b.opcode === 'data_changevariableby' });
        }
    }
    if (!operations.length || names.size > 12 || (modulus && changed.size !== reductions.size)) return null;
    const size = names.size + 1, last = size - 1;
    const identity = () => Array.from({length:size}, (_, i) => Array.from({length:size}, (_, j) => BigInt(i === j)));
    let rows = identity(), maxOffset = 0n, safe = true;
    function rowFor(node) {
        let row;
        if (node.constant !== undefined) {
            row = Array(size).fill(0n);
            row[last] = node.constant;
        } else if (node.slot !== undefined) return rows[node.slot];
        else if (node.scale !== undefined) row = rowFor(node.value).map(x => x * node.scale);
        else {
            const left = rowFor(node.left), right = rowFor(node.right);
            row = left.map((x, i) => x + right[i]);
        }
        checkRow(row);
        return row;
    }
    function checkRow(row) {
        const coefficientSum = row.slice(0, last).reduce((a,b) => a+b, 0n);
        if (modulus) {
            if (coefficientSum * BigInt(modulus - 1) + row[last] > maximum) safe = false;
        } else {
            if (coefficientSum > 1n) safe = false;
            if (row[last] > maxOffset) maxOffset = row[last];
        }
    }
    for (const op of operations) {
        const right = rowFor(op.value);
        const updated = op.add ? rows[op.dest].map((x,i) => x + right[i]) : right;
        checkRow(updated);
        if (!safe) return null;
        rows[op.dest] = updated;
    }
    const mod = modulus ? BigInt(modulus) : null;
    function multiply(a,b) {
        return a.map(row => row.map((_,j) => {
            let sum=0n;
            for(let k=0;k<size;k++) sum+=row[k]*b[k][j];
            return mod ? sum % mod : sum;
        }));
    }
    let product = identity();
    for (let n = count; n; n = Math.floor(n / 2)) {
        if (n % 2) product = multiply(product, rows);
        if (n > 1) rows = multiply(rows, rows);
    }
    const ceiling = mod ? mod-1n : maximum-maxOffset*BigInt(count);
    if (ceiling < 0n) return null;
    const slots = [...names.keys()];
    const updates = [];
    for (const dest of changed) {
        const row = product[dest];
        if (row.slice(0,last).reduce((a,b)=>a+b,0n)*ceiling+row[last] > maximum) return null;
        const terms = [];
        for (let j=0;j<last;j++) {
            if (row[j]===1n) terms.push(slots[j]);
            if (row[j]>1n) terms.push(slots[j]+'*'+row[j]);
        }
        if (row[last] || !terms.length) terms.push(String(row[last]));
        const sum = terms.join('+');
        updates.push({ dest: slots[dest], rhs: mod ? '('+sum+')%'+mod : sum });
    }
    return { slots, ceiling: Number(ceiling), updates };
}


// Compile-time evaluation for small scalar warp loops with literal inputs.
// Expressions are emitted by the same compiler as runtime expressions. Lists,
// calls, clocks, randomness and thread operations cannot enter this evaluator.
function constantLoop(blocks, first, countInput, seeds, resolve, emitValue, pr, budget) {
    const count = literalInteger(countInput);
    if (!seeds.size || count === null || count < 2 || count > 65536 || budget.left < 1) return null;
    const pureReporters = new Set([
        'data_variable','operator_add','operator_subtract','operator_multiply','operator_divide',
        'operator_mod','operator_round','operator_equals','operator_lt','operator_gt',
        'operator_not','operator_and','operator_or','operator_join','operator_length',
        'operator_letter_of','operator_contains','operator_mathop','text','math_number',
        'math_integer','math_whole_number','math_positive_number','math_angle'
    ]);
    const statements = new Set(['data_setvariableto','data_changevariableby','control_if',
        'control_if_else','control_repeat','control_repeat_until','control_while']);
    const slots = new Map(), seen = new Set(), unavailable = Symbol();
    function slot(field) {
        const id = resolve(field);
        if (!slots.has(id)) slots.set(id,slots.size);
        return slots.get(id);
    }
    function inspectInput(raw) {
        if (raw == null) return;
        if (Array.isArray(raw)) {
            if(raw[0]===12) slot([raw[1],raw[2]]);
            else if(raw[0]===13 || String(raw[1]??'').length>4096) throw unavailable;
            return;
        }
        const b=blocks[raw];
        if(!b||!pureReporters.has(b.opcode)||seen.has(raw)||seen.size>=180) throw unavailable;
        seen.add(raw);
        if(b.fields?.VARIABLE) slot(b.fields.VARIABLE);
        for(const input of Object.values(b.inputs||{})) inspectInput(input[1]);
    }
    function inspectStack(id) {
        for(;id;id=blocks[id].next) {
            const b=blocks[id];
            if(!b||!statements.has(b.opcode)||seen.has(id)||seen.size>=180) throw unavailable;
            seen.add(id);
            if(b.fields?.VARIABLE) slot(b.fields.VARIABLE);
            for(const [name,input] of Object.entries(b.inputs||{})) {
                if(name.startsWith('SUBSTACK')) inspectStack(input[1]);
                else inspectInput(input[1]);
            }
        }
    }
    try { inspectStack(first); } catch(e) { if(e===unavailable)return null; throw e; }
    if(!slots.size || slots.size>40) return null;
    const cells=new Map([...slots].map(([name,i])=>[name,'cell['+i+']']));
    const expr=raw=>emitValue(raw,cells);
    const code=['"use strict";','const {num,nz,truth,cmp,mod,positiveIntegerMod,sin,cos,tan}=pr;'];
    let sequence=0;
    function emit(id) {
        for(;id;id=blocks[id].next) {
            const b=blocks[id], input=k=>b.inputs[k]?.[1];
            if(b.opcode==='data_setvariableto'||b.opcode==='data_changevariableby') {
                const cell='cell['+slot(b.fields.VARIABLE)+']', rhs=expr(input('VALUE'));
                code.push(cell+'='+(b.opcode==='data_setvariableto'?rhs:'num('+cell+')+num('+rhs+')')+';');
            } else if(b.opcode==='control_if'||b.opcode==='control_if_else') {
                code.push('if(truth('+expr(input('CONDITION'))+')){'); emit(input('SUBSTACK'));code.push('}');
                if(b.opcode==='control_if_else') {code.push('else{');emit(input('SUBSTACK2'));code.push('}');}
            } else if(b.opcode==='control_repeat') {
                const idx='i'+sequence++;
                code.push('for(let '+idx+'=Math.round(num('+expr(input('TIMES'))+'));'+idx+'>0;--'+idx+'){tick();');
                emit(input('SUBSTACK'));code.push('}');
            } else {
                const test='truth('+expr(input('CONDITION'))+')';
                code.push('while('+(b.opcode==='control_while'?test:'!'+test)+'){tick();');
                emit(input('SUBSTACK'));code.push('}');
            }
        }
    }
    code.push('for(let n=0;n<'+count+';n++){tick();');emit(first);code.push('}');
    const names=[...slots.keys()], inputs=new Map(), writes=new Map();
    let left=Math.min(300000,budget.left), allowance=left;
    function tick() { if(--left<0) throw unavailable; }
    const data=new Proxy(Object.create(null),{
        get(_,property) {
            tick();
            const name=names[Number(property)];
            if(writes.has(name)) return writes.get(name);
            if(!seeds.has(name)) throw unavailable;
            const value=seeds.get(name);
            inputs.set(name,value);
            return value;
        },
        set(_,property,value) {
            tick();
            if(typeof value==='string'&&value.length>4096)throw unavailable;
            writes.set(names[Number(property)],value);
            return true;
        }
    });
    try {
        new Function('cell','pr','tick',code.join('\n'))(data,pr,tick);
    } catch(e) { if(e===unavailable) return null; throw e; }
    finally { budget.left-=allowance-Math.max(0,left); }
    return writes.size ? {inputs,writes} : null;
}

function scalarSource(value) {
    if (typeof value !== 'number' || Number.isFinite(value) && !Object.is(value,-0)) return JSON.stringify(value);
    if (Object.is(value,-0)) return '-0';
    return String(value);
}

module.exports = {planRecurrence, constantLoop, scalarSource};
