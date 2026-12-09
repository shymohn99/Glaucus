'use strict';

const assert=require('node:assert/strict');
const {buildNativePlan,createNativeRunner}=require('./native-plan.cjs');

// Compare the backend directly against independently evaluated numeric Scratch
// graphs. The optional C compiler needs to be present for this backend test.
const binary={add:'NUM',subtract:'NUM',multiply:'NUM',divide:'NUM',mod:'NUM',
    equals:'OPERAND',lt:'OPERAND',gt:'OPERAND',and:'OPERAND',or:'OPERAND'};
const variable=i=>[12,'slot'+i,'slot'+i];
const literal=x=>[4,x];
function plan(expr,updates,until=false) {
    const blocks={}; let next=0;
    function graph(e) {
        if (!Array.isArray(e) || typeof e[0]!=='string') return e;
        const [op,left,right]=e, id='n'+next++;
        const inputs={};
        if (op==='days') {blocks[id]={opcode:'sensing_dayssince2000'};return id;}
        if (binary[op]) { const prefix=binary[op]; inputs[prefix+'1']=[1,graph(left)]; inputs[prefix+'2']=[1,graph(right)]; }
        else inputs[op==='not'?'OPERAND':'NUM']=[1,graph(left)];
        blocks[id]={opcode:'operator_'+op,inputs};return id;
    }
    const cond=graph(expr);
    const ids=updates.map(([slot,delta],i)=>{
        const id='u'+i;
        blocks[id]={opcode:'data_changevariableby',fields:{VARIABLE:['slot'+slot]},inputs:{VALUE:[1,literal(delta)]}};
        return id;
    });
    return buildNativePlan(blocks,{opcode:until?'control_repeat_until':'control_while',inputs:{CONDITION:[1,cond]}},ids,ref=>ref[0]);
}
const nz=x=>Number(x)|| (Object.is(x,-0)?-0:0);
function calc(e,s) {
    if (typeof e[0]==='number') return e[0]===12 ? s[Number(e[1].slice(4))] : e[1];
    const [op,left,right]=e;
    const a=calc(left,s), b=right&&calc(right,s);
    if (op==='not') return !a;
    if (op==='round') return Math.round(nz(a));
    if (op==='and') return Boolean(a)&&Boolean(b);
    if (op==='or') return Boolean(a)||Boolean(b);
    if (['gt','lt','equals'].includes(op)) {
        let x=Number(a),y=Number(b);
        if (Number.isNaN(x)||Number.isNaN(y)) {x=String(a).toLowerCase();y=String(b).toLowerCase();}
        return op==='gt'?x>y:op==='lt'?x<y:x===y;
    }
    const x=nz(a),y=nz(b);
    if (op==='add') return x+y;
    if (op==='subtract') return x-y;
    if (op==='multiply') return x*y;
    if (op==='divide') return x/y;
    if (op==='mod') {const r=x%y;return r/y<0?r+y:r;}
    throw Error(op);
}
const x=variable(0), y=variable(1), z=variable(2), zero=literal(0);
const nan=['divide',zero,zero], isPositive=['gt',x,zero];
const cases=[
    ['lt',x,y],['gt',x,y],['equals',x,y],['and',['not',x],['lt',y,z]],['or',isPositive,['equals',y,z]],
    ['gt',['round',x],y],['gt',['add',x,y],z],['lt',['subtract',x,y],z],['equals',['multiply',x,y],z],
    ['gt',['divide',x,y],z],['lt',['mod',x,y],z],['lt',nan,isPositive],['lt',isPositive,nan],
    ['gt',['add',nan,x],y],['equals',['round',['mod',x,y]],z],['lt',x,['subtract',y,['divide',z,x]]]
];
const edge=[NaN,Infinity,-Infinity,Number.MAX_VALUE,-0,-2.5,-1,-.5,-.49,0,.49,.5,1,Math.PI,2**53];
const updates=[[0,.5],[2,-1]];
const plans=cases.map((e,i)=>plan(e,updates,Boolean(i%2)));
const clock=plan(['lt',['days'],variable(0)],[[1,1]]);
const run=createNativeRunner([...plans,clock].map(p=>p.kernel));
assert.equal(typeof run,'function','native backend requires Linux and a working C compiler');
let checked=0;
for (const [ci,expr] of cases.entries()) {
    const p=plans[ci], indices=p.slots.map(s=>Number(s.slice(4)));
    for (const [i,v] of edge.entries()) for (const [j,w] of edge.entries()) {
        const state=[v,w,edge[(3*i+2*j)%edge.length]], limit=1+((i*19+j*7)%256);
        const bank=new Float64Array(indices.map(k=>state[k]));
        let n=0;
        while (n<limit && Boolean(calc(expr,state))!==Boolean(ci%2)) {
            for (const [s,d] of updates) state[s]=nz(state[s])+d;
            n++;
        }
        assert.equal(run(ci,bank,limit),n);
        for (const k of p.written) assert.ok(Object.is(bank[k],state[indices[k]]));
        ++checked;
    }
}
const days=()=>(Date.now()-946684800000)/86400000;
const bank=new Float64Array(2);
bank[0]=days()-1;assert.equal(run(plans.length,bank,256),0);
bank[0]=days()+1;assert.equal(run(plans.length,bank,256),256);assert.equal(bank[1],256);
// Make the moving input cross a real deadline between calls. The logical
// counter must advance exactly once for every successful predicate sample.
const deadline=Date.now()+15;
bank[0]=(deadline-946684800000)/86400000;bank[1]=0;
let total=0,last;
do {last=run(plans.length,bank,73);total+=last;} while(last===73);
assert.ok(Date.now()>=deadline);
assert.equal(bank[1],total);
assert.throws(()=>run(plans.length,new Uint32Array(2),8));
assert.throws(()=>run(plans.length,new Float64Array(1),8));
assert.throws(()=>run(plans.length,bank,257));
const unsafe={unknown:{opcode:'sensing_timer'},cyclic:{opcode:'operator_not',inputs:{OPERAND:[1,'cyclic']}}};
for(const item of ['unknown','cyclic',[10,'text']]) assert.equal(buildNativePlan(unsafe,
    {opcode:'control_while',inputs:{CONDITION:[1,item]}},[],r=>r[0]),null);
// Node execution remains available when the C toolchain is absent.
const priorPath=process.env.PATH;
try {process.env.PATH='';assert.equal(createNativeRunner([clock.kernel]),null);}
finally { if (priorPath===undefined) delete process.env.PATH; else process.env.PATH=priorPath; }
console.log(`${checked} native numeric cases, wall clock, bounds and fallback checks passed.`);
