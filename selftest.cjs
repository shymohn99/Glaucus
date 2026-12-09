'use strict';
const assert=require('node:assert/strict');
const {runProject}=require('./glaucus.cjs');
const {performance}=require('node:perf_hooks');

async function main(){
  const blocks={}, variable=(name)=>[3,[12,name,name],[10,'']];
  const num=n=>[1,[4,String(n)]], string=s=>[1,[10,s]], ref=id=>[2,id];
  const variableField=name=>({VARIABLE:[name,name]}), listField=name=>({LIST:[name,name]});
  let id=0;
  function block(opcode,inputs={},fields={},more={}){
    const key='b'+(++id);
    blocks[key]={opcode,inputs,fields,next:null,...more};
    return key;
  }
  function chain(...ids){for(let i=0;i+1<ids.length;i++)blocks[ids[i]].next=ids[i+1];return ids[0];}
  const report=x=>block('data_addtolist',{ITEM:x},listField('output'));
  const variableSet=(slot,val)=>block('data_setvariableto',{VALUE:val},variableField(slot));
  const inc=slot=>block('data_changevariableby',{VALUE:num(1)},variableField(slot));
  const proc={proccode:'run',argumentids:'[]',argumentnames:'[]',argumentdefaults:'[]',warp:'true'};
  const prototype=block('procedures_prototype',{}, {},{mutation:proc});
  const def=block('procedures_definition',{custom_block:[1,prototype]});
  const flag=block('event_whenflagclicked',{}, {},{topLevel:true});
  chain(flag,block('procedures_call',{}, {},{mutation:proc}));
  const repeat=block('control_repeat',{TIMES:num(5.5),SUBSTACK:ref(inc('x'))});
  const test=block('operator_lt',{OPERAND1:variable('x'),OPERAND2:num(11)});
  const until=block('control_while',{CONDITION:ref(test),SUBSTACK:ref(inc('x'))});
  const find=x=>ref(block('data_itemnumoflist',{ITEM:x},listField('a')));
  const foreach=block('control_for_each',{VALUE:num(3.2),SUBSTACK:ref(block('data_changevariableby',{VALUE:variable('i')},variableField('x')))},variableField('i'));
  const appendText=block('operator_join',{STRING1:variable('s'),STRING2:string('あ')});
  const letters=block('control_repeat',{TIMES:num(3),SUBSTACK:ref(variableSet('s',ref(appendText)))});
  const hide=block('operator_equals',{OPERAND1:string(' '),OPERAND2:num(0)});
  const huge=block('control_repeat',{TIMES:num(2),SUBSTACK:ref(inc('x'))});
  chain(def,variableSet('x',string('01')),repeat,report(variable('x')),until,report(variable('x')),
    foreach,report(variable('x')),report(variable('i')),letters,report(variable('s')),report(ref(hide)),
    report(find(string('042'))),block('data_replaceitemoflist',{INDEX:num(43),ITEM:string('Case')},listField('a')),
    report(find(string('42'))),report(find(string('case'))),variableSet('x',num(9007199254740992)),huge,report(variable('x')));
  const makeReporter=(op,a,b)=>ref(block(op,{NUM1:a,NUM2:b}));
  const element=(a)=>ref(block('data_itemoflist',{INDEX:a},listField('a')));
  const more=chain(variableSet('x',makeReporter('operator_divide',num(0),num(0))),
    report(element(variable('x'))),report(makeReporter('operator_add',variable('x'),num(1))),
    variableSet('x',string('last')),report(element(variable('x'))),
    variableSet('i',num(2.9)),report(element(variable('i'))));
  blocks[blocks[huge].next].next=more;
  const project={targets:[{name:'Stage',isStage:true,variables:{x:['x',0],i:['i',0],s:['s','']},lists:{a:['a',Array.from({length:60},(_,i)=>i)],output:['output',[]]},blocks}]};
  const out=[];
  await runProject(project,{fps:30,printList:'output',print:s=>out.push(s),say:()=>{},now:()=>performance.now(),sleep:ms=>new Promise(r=>setTimeout(r,ms))});
  assert.deepEqual(out,['7','11','21','4','あああ','false','43','0','43','9007199254740992','','1','59','1']);
  console.log('Fourteen project outputs matched.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
