'use strict';

const assert=require('node:assert/strict');
const {builder}=require('./verify-fixed-point.cjs');
const {runProject,compileProject}=require('./glaucus.cjs');

// Exercise changing visitation tags on a different graph, with positive and
// negative strides, stale values, and observers of a lazily updated list.
async function check({delta,seed=0,observe=false,concurrent=false,leak=false,alias=false}) {
    const b=builder(), v=b.variable,n=b.number,ref=b.ref;
    const list=b.project.targets[0].lists.data[1]=[seed,seed,seed,seed,seed];
    const cell=i=>b.read(n(i));
    const equal=(a,c)=>ref(b.block('operator_equals',{OPERAND1:a,OPERAND2:c}));
    const put=(i,input)=>b.block('data_replaceitemoflist',{INDEX:n(i),ITEM:input},{LIST:['data','data']});
    const tag=()=>v('pass'), ordinal=()=>v('ordinal');
    const tests=b.repeat(2,b.choose(equal(cell(3),tag()),b.set('matched',n(16))),
        put(3,tag()),put(5,tag()),...(leak?[b.set('leaked',tag())]:[]),
        ...(alias?[b.set('copied',ref(b.block('data_listcontents',{},{LIST:['data','data']})))]:[]));
    const limit=observe?8:concurrent?770:11;
    const cond=observe?ref(b.block('operator_not',{OPERAND:equal(cell(5),n(delta*limit))})):b.less(ordinal(),n(limit));
    b.hat(b.procedure('driver',b.loop(cond,b.add('pass',n(delta)),tests,b.add('ordinal',n(1))),
        b.report(ordinal()),b.report(cell(1)),b.report(cell(3)),b.report(cell(5)),b.report(v('matched')),
        ...(leak?[b.report(v('leaked'))]:[]),...(alias?[b.report(v('copied'))]:[]))());
    if(concurrent)b.hat(b.add('pass',n(delta*13)),put(1,n(111)));
    const project=b.project, code=compileProject(project);
    assert.equal(code.includes('const nextMarker='),!(leak||alias));
    const results=[];
    for(const optimizeLoops of [false,true]) {
        let time=0;const output=[];
        await runProject(project,{fps:30,printList:'output',print:s=>output.push(s),say:()=>{},
            optimizeLoops,nativeLoops:false,now:()=>concurrent?(time+=1000):0,sleep:async()=>{}});
        results.push(output);
    }
    assert.deepEqual(results[0],results[1]);
    const end=delta*(limit+(concurrent?13:0));
    const expected=[limit,concurrent?111:list[0],end,end,16];
    if(leak)expected.push(end);
    if(alias)expected.push([seed,seed,end,seed,end].join(' '));
    assert.deepEqual(results[1],expected.map(String));
}
async function main() {
    for(const delta of [1,3,-1,-7]) {
        await check({delta});
        await check({delta,seed:'0003'}); // Numeric coercion or existing future stamps must use fallback.
        await check({delta,seed:delta*3});
        await check({delta,observe:true});
        await check({delta,concurrent:true});
        await check({delta,leak:true});
        await check({delta,alias:true});
    }
    console.log('28 independent marker-loop cases matched both modes and expected values.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
