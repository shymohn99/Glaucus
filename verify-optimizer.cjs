'use strict';
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
const {runProject, compileProject} = require('./glaucus.cjs');

function builder() {
    const blocks = {}, variables = {}, names = new Set();
    let next = 0;
    function block(opcode, inputs={}, fields={}, extras={}) {
        const id='q'+(++next);
        blocks[id]={opcode,inputs,fields,next:null,...extras};return id;
    }
    function chain(...ids) {
        for(let i=0;i+1<ids.length;i++) blocks[ids[i]].next=ids[i+1];
        return ids[0];
    }
    const field=name=>({VARIABLE:[name,name]});
    const ref=id=>[2,id], number=x=>[1,[4,String(x)]], string=x=>[1,[10,x]];
    function variable(name) {names.add(name);return [3,[12,name,name],[10,'']];}
    function set(name,input) {names.add(name);return block('data_setvariableto',{VALUE:input},field(name));}
    function add(name,input) {names.add(name);return block('data_changevariableby',{VALUE:input},field(name));}
    function math(kind,a,b) {return ref(block('operator_'+kind,{NUM1:a,NUM2:b}));}
    function choose(a,b,yes,no) {
        const condition=block('operator_gt',{OPERAND1:a,OPERAND2:b});
        return block('control_if_else',{CONDITION:ref(condition),SUBSTACK:ref(yes),SUBSTACK2:ref(no)});
    }
    function report(input) {return block('data_addtolist',{ITEM:input},{LIST:['output','o']});}
    function repeat(count,...body) { return block('control_repeat',{TIMES:number(count),SUBSTACK:ref(chain(...body))}); }
    function project(...script) {
        const mutation={proccode:'holdout %n',argumentids:'["arg"]',argumentnames:'["n"]',argumentdefaults:'[0]',warp:'true'};
        const proto=block('procedures_prototype',{},{},{mutation});
        const def=block('procedures_definition',{custom_block:[1,proto]});
        const flag=block('event_whenflagclicked',{},{},{topLevel:true});
        chain(flag,block('procedures_call',{arg:number(1)},{},{mutation}));
        chain(def,...script);
        for(const name of names) variables[name]=[name,0];
        return {targets:[{isStage:true,name:'Stage',variables,lists:{o:['output',[]]},blocks}]};
    }
    return {block,chain,ref,number,string,variable,set,add,math,choose,report,repeat,project};
}
async function outputs(project,optimizeLoops) {
    const lines=[];
    await runProject(project,{optimizeLoops,fps:30,printList:'output',print:v=>lines.push(v),say:()=>{},
        now:()=>performance.now(),sleep:ms=>new Promise(r=>setTimeout(r,ms))});
    return lines;
}
let seed=72211;
function random(n) {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}

async function compare(project, expected, kind) {
    const code=compileProject(project);
    if(kind==='matrix') assert.ok(code.includes('const linear'),'a matrix path was generated');
    if(kind==='constant') assert.ok(code.includes('if(Object.is('),'a constant path was generated');
    if(kind==='volatile') assert.ok(!code.includes('if(Object.is('),'a volatile loop must execute normally');
    const ordinary=await outputs(project,false);
    const tuned=await outputs(project,true);
    assert.deepEqual(ordinary,expected);
    assert.deepEqual(tuned,expected);
}
async function main() {
    let cases=0;
    for(let test=0;test<70;test++) {
        const b=builder(),width=2+random(4),p=[31,97,257,499][random(4)],count=32+random(130);
        const names=Array.from({length:width},(_,i)=>'位置'+i+'_'+test);
        const values=names.map(()=>random(p));
        if(test%7===0) values[0]=-3;
        if(test%11===0) values[1]=0.5;
        const initial=names.map((name,i)=>b.set(name,b.number(values[i])));
        const delta=1+random(11);
        const operations=names.map((name,i)=>b.add(name,i===width-1?b.number(delta):b.variable(names[i+1])));
        operations.push(...names.map(name=>b.set(name,b.math('mod',b.variable(name),b.number(p)))));
        for(let n=0;n<count;n++){
            for(let i=0;i<width;i++) values[i]+=i+1===width?delta:values[i+1];
            for(let i=0;i<width;i++) {const remainder=values[i]%p;values[i]=remainder<0?remainder+p:remainder;}
        }
        const project=b.project(...initial,b.repeat(count,...operations),...names.map(name=>b.report(b.variable(name))));
        await compare(project,values.map(String),'matrix');cases++;
    }
    for(let test=0;test<60;test++) {
        const b=builder(),p=53+random(47),delta=1+random(9),count=34+random(97),limit=random(p);
        let x=random(p),y=random(10)-4;
        const xx=()=>b.variable('position'+test),yy=()=>b.variable('energy'+test);
        const initialize=[b.set('position'+test,b.number(x)),b.set('energy'+test,b.number(y))];
        const square=b.math('multiply',xx(),xx()),next=b.math('mod',b.math('add',square,b.number(delta)),b.number(p));
        const effect=b.choose(xx(),b.number(limit),b.add('energy'+test,b.math('divide',xx(),b.number(4))),b.add('energy'+test,b.math('mod',xx(),b.number(3))));
        const project=b.project(...initialize,b.repeat(count,b.set('position'+test,next),effect),b.report(xx()),b.report(yy()));
        for(let i=0;i<count;i++) {x=(x*x+delta)%p;y+=x>limit?x/4:x%3;}
        await compare(project,[String(x),String(y)],'constant');cases++;
    }
    {
        const b=builder(),rnd=b.ref(b.block('operator_random',{FROM:b.number(3),TO:b.number(3)}));
        const project=b.project(b.set('w',b.number(0)),b.repeat(40,b.add('w',rnd)),b.report(b.variable('w')));
        await compare(project,['120'],'volatile');cases++;
    }
    {
        const b=builder();
        const project=b.project(b.set('n',b.number(1)),b.repeat(67,b.set('n',[1,[4,'002']])),b.report(b.variable('n')));
        await compare(project,['002']);cases++;
    }
    {
        const b=builder(),huge=2**53;
        const project=b.project(b.set('a',b.number(huge)),b.set('b',b.number(0)),
            b.repeat(53,b.set('b',b.variable('a')),b.add('a',b.number(1))),b.report(b.variable('a')),b.report(b.variable('b')));
        await compare(project,[String(huge),String(huge)],'matrix');cases++;
    }
    {
        const b=builder(), field={LIST:['records','records']};
        const search=item=>b.ref(b.block('data_itemnumoflist',{ITEM:item},field));
        const find=text=>search(b.string(text));
        const append=item=>b.block('data_addtolist',{ITEM:item},field);
        const replace=(index,item)=>b.block('data_replaceitemoflist',{INDEX:index,ITEM:item},field);
        const remove=index=>b.block('data_deleteoflist',{INDEX:index},field);
        const insert=(index,item)=>b.block('data_insertatlist',{INDEX:index,ITEM:item},field);
        const truth=b.ref(b.block('operator_equals',{OPERAND1:b.number(4),OPERAND2:b.number(4)}));
        const project=b.project(append(b.string('001')),b.report(find('1')),
            append(b.string('')),append(b.number(0)),append(truth),append(b.string('MiXeD')),
            b.report(find('')),b.report(find('0')),b.report(find('TRUE')),b.report(find('mixed')),
            append(b.math('divide',b.number(0),b.number(0))),b.report(find('NaN')),
            replace(find('001'),find('mixed')),b.report(find('001')),b.report(find('35')),
            remove(find('mixed')),b.report(find('mixed')),b.report(find('NaN')),
            insert(find('NaN'),b.string('inserted')),b.report(find('inserted')),b.report(find('NaN')),
            b.block('data_deletealloflist',{},field),b.repeat(35,append(b.string('new'))),
            b.report(find('mixed')),b.report(find('NEW')));
        project.targets[0].lists.records=['records',Array.from({length:30},(_,i)=>'initial'+i)];
        await compare(project,['31','32','33','34','35','36','34','31','0','35','35','36','0','1']);cases++;
    }
    {
        const b=builder(), field={LIST:['records','records']};
        const search=key=>b.report(b.ref(b.block('data_itemnumoflist',{ITEM:b.string(key)},field)));
        const append=key=>b.block('data_addtolist',{ITEM:b.string(key)},field);
        const remove=b.block('data_deleteoflist',{INDEX:b.string('last')},field);
        const project=b.project(search('tail'),append('beyond limit'),search('beyond limit'),
            remove,append('new tail'),search('tail'),search('NEW TAIL'));
        project.targets[0].lists.records=['records',Array(199999).fill('prefix').concat('tail')];
        await compare(project,['200000','0','0','200000']);cases++;
    }
    {
        const b=builder(), script=[], expected=[];
        for (const [left,right,result] of [
            [1,1,0],[4294967295,65521,224],[4294967296,97,35],[4294967295,4294967295,0],
            [4294967294,4294967295,4294967294],[-10,3,2],[10,-3,-2],[-10,-3,-1],
            [8.5,2,0.5],[-3.5,2,0.5],[5,2.5,0],[5,0,NaN],[Infinity,7,NaN],['bad',5,0]
        ]) {
            script.push(b.set('left',b.number(left)),b.report(b.math('mod',b.variable('left'),b.number(right))));
            expected.push(String(result));
        }
        script.push(b.report(b.math('divide',b.number(1),b.math('mod',b.number('-0'),b.number(7)))));
        expected.push('-Infinity');
        await compare(b.project(...script),expected);cases++;
    }
    console.log(cases+' held-out projects matched the independent results with both compiler settings.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
