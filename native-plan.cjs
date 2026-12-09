'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

// Lower only numeric, side-effect-free reporters, plus actual wall-clock reads.
// A plan contains numeric instruction operands, never Scratch names or C text.
const binaries = {
    operator_add: ['add','NUM1','NUM2'], operator_subtract: ['sub','NUM1','NUM2'],
    operator_multiply: ['mul','NUM1','NUM2'], operator_divide: ['div','NUM1','NUM2'],
    operator_mod: ['mod','NUM1','NUM2'], operator_equals: ['eq','OPERAND1','OPERAND2'],
    operator_lt: ['lt','OPERAND1','OPERAND2'], operator_gt: ['gt','OPERAND1','OPERAND2'],
    operator_and: ['and','OPERAND1','OPERAND2'], operator_or: ['or','OPERAND1','OPERAND2']
};
function numberLiteral(raw) {
    if (!Array.isArray(raw) || raw[0] < 4 || raw[0] > 8) return null;
    const x=Number(raw[1]);
    return Number.isFinite(x) && (typeof raw[1]==='number' || String(x)===raw[1]) ? x : null;
}
function buildNativePlan(blocks, control, steps, storage) {
    const slots=[], written=[], instructions=[], updates=[];
    const refuse=Symbol();
    function slot(ref) {
        const name=storage(ref);
        let i=slots.indexOf(name);
        if (i<0) { i=slots.length; slots.push(name); }
        if (i>=48) throw refuse;
        return i;
    }
    function emit(op, ...args) {
        if (instructions.length>=96) throw refuse;
        instructions.push([op,...args]);
        return instructions.length-1;
    }
    function reporter(raw,depth=0) {
        if (depth>=24) throw refuse;
        if (Array.isArray(raw)) {
            if (raw[0]===12) return emit('load',slot([raw[1],raw[2]]));
            const literal=numberLiteral(raw);
            if (literal!==null) return emit('literal',literal);
            throw refuse;
        }
        const b=blocks[raw];
        if (!b) throw refuse;
        const input=key=>reporter(b.inputs?.[key]?.[1],depth+1);
        if (b.opcode==='data_variable') return emit('load',slot(b.fields.VARIABLE));
        if (b.opcode==='sensing_dayssince2000') return emit('days');
        if (b.opcode==='operator_not') return emit('not',input('OPERAND'));
        if (b.opcode==='operator_round') return emit('round',input('NUM'));
        if (Object.hasOwn(binaries,b.opcode)) {
            const [op,a,c]=binaries[b.opcode];
            return emit(op,input(a),input(c));
        }
        throw refuse;
    }
    try {
        let condition;
        if (control.opcode==='control_forever') condition=emit('literal',1);
        else if (control.opcode==='control_while' || control.opcode==='control_repeat_until') {
            condition=reporter(control.inputs?.CONDITION?.[1]);
            if (control.opcode==='control_repeat_until') condition=emit('not',condition);
        } else return null;
        for (const id of steps) {
            const b=blocks[id], delta=numberLiteral(b.inputs?.VALUE?.[1]);
            if (b.opcode!=='data_changevariableby' || delta===null) return null;
            const i=slot(b.fields.VARIABLE);
            if (!written.includes(i)) written.push(i);
            updates.push([i,delta]);
        }
        return {slots,written,kernel:{instructions,condition,updates,count:slots.length}};
    } catch (err) { if (err===refuse) return null; throw err; }
}

// Only build C expressions from the closed instruction set and finite numbers.
// Emitting one local per reporter preserves the evaluation order of clock reads.
function emitKernel(kernel,index) {
    const {instructions,condition,updates,count}=kernel;
    const number=x=>{
        if (!Number.isFinite(x)) throw Error('Invalid numeric constant');
        return Object.is(x,-0)?'(-0.0)':`((double)(${x.toExponential(17)}))`;
    };
    const slot=i=>{
        if (!Number.isInteger(i)||i<0||i>=count) throw Error('Invalid slot');
        return `s${i}`;
    };
    const lines=[`static int kernel${index}(double *values, int limit) {`];
    for (let i=0;i<count;i++) lines.push(`    double s${i}=values[${i}];`);
    // If precisely one external input can change, an equal sample implies the
    // previous successful predicate is still true. Sample the real clock every
    // time, including at chunk boundaries; recompute on any change in either
    // direction. Counters and other scalar updates always execute.
    const written=new Set(updates.map(([i])=>i));
    const cacheSample=instructions.filter(([op])=>op==='days').length===1 &&
        !instructions.some(([op,i])=>op==='load' && written.has(i));
    if (cacheSample) lines.push('    int64_t previous=0;');
    lines.push('    int done=0;','    for (;done<limit;done++) {');
    if (cacheSample) lines.push('        const int64_t sample=wall_ms();',
        '        if (done==0 || sample!=previous) {','            previous=sample;');
    const bools=new Set();
    for (const [i,ins] of instructions.entries()) {
        const [op,left,right]=ins;
        const ref=n=>{
            if (!Number.isInteger(n) || n<0 || n>=i) throw Error('Invalid reporter reference');
            return `r${n}`;
        };
        const arg=n=>`nz(${ref(n)})`;
        let expr;
        if (op==='literal') expr=number(left);
        else if (op==='load') expr=slot(left);
        else if (op==='days') expr=cacheSample?'scratch_days(sample)':'scratch_days(wall_ms())';
        else if (op==='round') expr=`js_round(${arg(left)})`;
        else if (op==='not') {expr=`!truth(${ref(left)})`;bools.add(i);}
        else if (op==='and'||op==='or') {
            expr=`truth(${ref(left)}) ${op==='and'?'&':'|'} truth(${ref(right)})`;
            bools.add(i);
        } else if (op==='lt'||op==='gt'||op==='eq') {
            // Scratch treats booleans as numbers for comparison with numerics.
            // NaN falls back to text; compared with boolean, the text is "true" or "false".
            const cmp=bools.has(left)||bools.has(right)?
                `compare_with_boolean(${ref(left)},${ref(right)},${+bools.has(left)},${+bools.has(right)})`:
                `numeric_compare(${ref(left)},${ref(right)})`;
            expr=`(${cmp}${{lt:'<',gt:'>',eq:'=='}[op]}0)`;
            bools.add(i);
        } else if (op==='mod') expr=`scratch_mod(${arg(left)},${arg(right)})`;
        else {
            const operator={add:'+',sub:'-',mul:'*',div:'/'}[op];
            if (!operator) throw Error('Invalid native arithmetic');
            expr=`${arg(left)} ${operator} ${arg(right)}`;
        }
        lines.push(`        const double r${i}=${expr};`);
    }
    lines.push(`        if (!truth(r${condition})) break;`);
    if (cacheSample) lines.push('        }');
    for (const [i,delta] of updates) lines.push(`        ${slot(i)}=nz(${slot(i)})+${number(delta)};`);
    lines.push('    }');
    for (const i of new Set(updates.map(([i])=>i))) lines.push(`    values[${i}]=${slot(i)};`);
    lines.push('    return done;','}');
    return lines.join('\n');
}

function createNativeRunner(specs) {
    if (!specs.length || specs.length>256 || process.platform!=='linux') return null;
    let temporary;
    try {
        // Private, disposable directory. A compiler is optional and nothing is fetched.
        try { temporary=fs.mkdtempSync(path.join(os.tmpdir(),'glaucus-warp-')); }
        catch { temporary=fs.mkdtempSync(path.join(process.cwd(),'.glaucus-warp-')); }
        const source=path.join(temporary,'warp.c'), binary=path.join(temporary,'warp.node');
        const template=fs.readFileSync(path.join(__dirname,'native-warp.c'),'utf8');
        const unique=[], ids=new Map();
        const entries=specs.map(kernel=>{
            const key=JSON.stringify(kernel);
            if (!ids.has(key)) { ids.set(key,unique.length); unique.push(kernel); }
            return `{kernel${ids.get(key)},${kernel.count}}`;
        });
        fs.writeFileSync(source,template.replace('/* GENERATED KERNELS */',()=>unique.map(emitKernel).join('\n'))
            .replace('/* GENERATED TABLE */',()=>entries.join(',\n')));
        const build=spawnSync('cc',['-std=c11','-O3','-ffp-contract=off','-fno-fast-math',
            '-fPIC','-shared',source,'-o',binary,'-lm'],{timeout:10000,stdio:'ignore',env:{...process.env,TMPDIR:temporary}});
        if (build.status!==0) return null;
        const run=require(binary);
        delete require.cache[binary];
        return run;
    } catch { return null; }
    finally { if (temporary) fs.rmSync(temporary,{recursive:true,force:true}); }
}
module.exports={buildNativePlan,createNativeRunner};
