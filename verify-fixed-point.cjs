'use strict';

const assert = require('node:assert/strict');
const {compileProject,runProject} = require('./glaucus.cjs');

function builder() {
    const blocks={}, variables={}, lists={output:['output',[]], data:['data',[12,99]]};
    let next=0;
    function block(opcode,inputs={},fields={},extras={}) {
        const id='block'+next++;
        blocks[id]={opcode,inputs,fields,next:null,...extras};
        return id;
    }
    function chain(...ids) {
        for(let i=1;i<ids.length;i++) blocks[ids[i-1]].next=ids[i];
        return ids[0];
    }
    function variable(name) {
        variables[name]??=[name,0];
        return [3,[12,name,name],[4,'0']];
    }
    const ref=id=>[2,id], number=v=>[1,[4,String(v)]], text=v=>[1,[10,v]];
    function write(op,name,input) {
        variable(name);
        return block(op,{VALUE:input},{VARIABLE:[name,name]});
    }
    const set=(name,input)=>write('data_setvariableto',name,input);
    const add=(name,input)=>write('data_changevariableby',name,input);
    const report=(input,name='output')=>block('data_addtolist',{ITEM:input},{LIST:[name,name]});
    const clear=name=>block('data_deletealloflist',{},{LIST:[name,name]});
    const read=(ind,name='data')=>ref(block('data_itemoflist',{INDEX:ind},{LIST:[name,name]}));
    const less=(x,y)=>ref(block('operator_lt',{OPERAND1:x,OPERAND2:y}));
    const repeat=(n,...body)=>block('control_repeat',{TIMES:number(n),SUBSTACK:ref(chain(...body))});
    const loop=(condition,...body)=>block('control_while',{CONDITION:condition,SUBSTACK:ref(chain(...body))});
    const choose=(condition,...yes)=>block('control_if',{CONDITION:condition,SUBSTACK:ref(chain(...yes))});
    function procedure(name,...body) {
        const mutation={proccode:name,argumentids:'[]',argumentnames:'[]',argumentdefaults:'[]',warp:'true'};
        const proto=block('procedures_prototype',{},{},{mutation});
        chain(block('procedures_definition',{custom_block:[1,proto]}),...body);
        return ()=>block('procedures_call',{},{},{mutation});
    }
    function hat(...body) { chain(block('event_whenflagclicked',{},{},{topLevel:true}),...body); }
    return {block,ref,number,text,variable,set,add,report,clear,read,less,repeat,loop,choose,procedure,hat,
        project:{targets:[{isStage:true,name:'Stage',variables,lists,blocks}]}};
}

async function check(b,expected,{timeslice=false,random,probe=true}={}) {
    const project=b.project;
    assert.equal(compileProject(project).includes('const snapshot=probe?'),probe);
    for(const optimizeLoops of [false,true]) {
        const lines=[];
        let time=0,calls=0;
        const saved=Math.random;
        if(random) Math.random=()=>random(calls++);
        try {
            await runProject(project,{fps:30,optimizeLoops,printList:'output',
                now:()=>timeslice?(time+=1000):0,sleep:async()=>{},say:()=>{},print:x=>lines.push(x)});
        } finally { Math.random=saved; }
        assert.deepEqual(lines,expected);
        if(random) assert.equal(calls,10,'all random-index samples consumed');
    }
}
async function main() {
    for(let n=7;n<27;++n) {
        const b=builder();
        const op=b.procedure('calculate',b.clear('data'),b.repeat(3,b.report(b.variable('input'),'data')),b.set('x',b.read(b.number(1))));
        b.hat(b.procedure('driver',b.set('input',b.number(n)),b.loop(b.less(b.variable('i'),b.number(n)),op(),b.add('i',b.number(1))),
            b.report(b.variable('i')),b.report(b.variable('x')))());
        await check(b,[String(n),String(n)]);
    }
    {
        const b=builder();
        const actual=b.procedure('emit',b.clear('output'),b.report(b.text('again')));
        b.hat(b.procedure('driver',b.repeat(9,actual()))());
        await check(b,Array(9).fill('again'));
    }
    {
        const b=builder();
        b.hat(b.procedure('driver',b.repeat(10,b.repeat(1,b.set('x',b.read(b.text('random'))))),
            b.report(b.variable('x')))());
        await check(b,['99'],{random:n=>n<4?0:0.99});
    }
    {
        const b=builder();
        b.hat(b.procedure('driver',b.loop(b.less(b.variable('i'),b.number(12)),
            b.repeat(1,b.choose(b.less(b.number(8),b.variable('i')),b.set('x',b.variable('i')))),b.add('i',b.number(1))),
            b.report(b.variable('x')),b.report(b.variable('i')))());
        await check(b,['11','12']);
    }
    {
        const b=builder();
        b.hat(b.procedure('driver',b.repeat(2000,b.repeat(1,b.set('x',b.variable('external')))),
            b.report(b.variable('x')))());
        b.hat(b.set('external',b.number(42)));
        await check(b,['42'],{timeslice:true});
    }
    {
        const b=builder();
        b.hat(b.procedure('driver',b.loop(b.less(b.variable('i'),b.number(8)),
            b.repeat(1,b.set('x',b.ref(b.block('sensing_timer')))),b.add('i',b.number(1))),
            b.report(b.variable('i')))());
        await check(b,['8'],{probe:false});
    }
    console.log('25 independent fixed-point projects passed in both optimization modes.');
}
module.exports={builder};
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
