'use strict';
const path=require('node:path');
const fs=require('node:fs');
const zlib=require('node:zlib');
const assert=require('node:assert/strict');
const {readProject}=require('./glaucus.cjs');

function referenceChecks(project, Cast, Operators, Data) {
    const ops=new Operators({}), data=new Data({});
    const primitives={...ops.getPrimitives(), ...data.getPrimitives()};
    const models=project.targets.map(t=>{
        const collection=table=>new Map(Object.entries(table).map(([id,[name,initial]])=>[id,{name,value:Array.isArray(initial)?initial.slice():initial}]));
        const procs=new Map(), listeners=new Map();
        for(const b of Object.values(t.blocks)) {
            if(b.opcode==='procedures_definition') {
                const m=t.blocks[b.inputs.custom_block[1]].mutation;
                procs.set(m.proccode,{next:b.next,names:JSON.parse(m.argumentnames),ids:JSON.parse(m.argumentids),defaults:JSON.parse(m.argumentdefaults)});
            } else if (b.opcode==='event_whenbroadcastreceived') {
                const name=b.fields.BROADCAST_OPTION[0];
                if(!listeners.has(name)) listeners.set(name,[]);
                listeners.get(name).push(b.next);
            }
        }
        return {t,vars:collection(t.variables),lists:collection(t.lists),procs,listeners};
    });
    const stage=models.find(m=>m.t.isStage), completed=new Map();
    // Each timed work loop gets one complete chunk. This clock is used only to check answers.
    let time=0;
    const done=Symbol('collected all deterministic outputs');
    function exec(m,first,frame) {
        const lookup=(kind,id)=>m[kind].get(id)??stage[kind].get(id);
        const util={target:{lookupOrCreateVariable:id=>lookup('vars',id),lookupOrCreateList:id=>lookup('lists',id)},thread:{updateMonitor:false}};
        function item(x) {
            if(x==null)return '';
            if(Array.isArray(x)) {
                if(x[0]===12)return lookup('vars',x[2]).value;
                if(x[0]===13)return data.getListContents({LIST:{id:x[2],name:x[1]}},util);
                return x[1]; // number shadows hold text; Scratch primitives perform their own casts.
            }
            const b=m.t.blocks[x];
            if(b.opcode.startsWith('argument_reporter_'))return frame[b.fields.VALUE[0]]??0;
            if(b.opcode==='sensing_dayssince2000')return (time+=60)/86400000;
            return primitives[b.opcode](argsFor(b),util);
        }
        function argsFor(b) {
            const v={};
            for(const [key,input] of Object.entries(b.inputs)) if(!key.startsWith('SUBSTACK')) v[key]=item(input[1]);
            for(const [key,field] of Object.entries(b.fields)) v[key]=key==='LIST'||key==='VARIABLE'?{name:field[0],id:field[1]}:field[0];
            return v;
        }
        for(let id=first;id;id=m.t.blocks[id].next) {
            const b=m.t.blocks[id],raw=k=>b.inputs?.[k]?.[1], inp=k=>item(raw(k)),body=raw('SUBSTACK');
            switch(b.opcode) {
            case 'control_repeat':{
                const n=Math.round(Cast.toNumber(inp('TIMES')));for(let i=0;i<n;i++)exec(m,body,frame);break;
            }
            case 'control_if':case 'control_if_else':exec(m,Cast.toBoolean(inp('CONDITION'))?body:raw('SUBSTACK2'),frame);break;
            case 'control_while':while(Cast.toBoolean(inp('CONDITION')))exec(m,body,frame);break;
            case 'control_repeat_until':while(!Cast.toBoolean(inp('CONDITION')))exec(m,body,frame);break;
            case 'control_for_each':{
                const cell=lookup('vars',b.fields.VARIABLE[1]);
                for(let i=0;i<Number(inp('VALUE'));) {cell.value=++i;exec(m,body,frame);}break;
            }
            case 'procedures_call':{
                const def=m.procs.get(b.mutation.proccode);
                if(def) {
                    const locals=Object.fromEntries(def.ids.map((k,i)=>[def.names[i],raw(k)==null?def.defaults[i]:inp(k)]));
                    exec(m,def.next,locals);
                }
                break;
            }
            case 'event_broadcastandwait':{
                const name=String(inp('BROADCAST_INPUT'));
                for(const target of models) for(const script of target.listeners.get(name)??[]) exec(target,script,{});
                break;
            }
            default:{
                const args=argsFor(b);primitives[b.opcode](args,util);
                if(b.opcode==='data_addtolist'&&args.LIST.name==='output'){
                    const pieces=String(args.ITEM).split(' | ');
                    if(pieces.length===6 && pieces[0]!=='id')completed.set(pieces[0],pieces[5]);
                    if(completed.size===39)throw done;
                }
            }
            }
        }
    }
    const flag=Object.values(stage.t.blocks).find(b=>b.opcode==='event_whenflagclicked');
    try{exec(stage,flag.next,{})}catch(e){if(e!==done)throw e}
    return Object.fromEntries(completed);
}

const checkout=process.argv[2];
if (!checkout) throw Error('Usage: node verify-reference.cjs /path/to/scratch-vm');
const root=path.resolve(checkout);
const Cast=require(path.join(root,'src/util/cast.js'));
const Operators=require(path.join(root,'src/blocks/scratch3_operators.js'));
const Data=require(path.join(root,'src/blocks/scratch3_data.js'));
const project=readProject(path.join(__dirname,'performance.sb3'),fs,zlib);
const found=referenceChecks(project,Cast,Operators,Data);
const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'reference-checksums.json'),'utf8'));
assert.deepEqual(found,expected);
console.log(Object.keys(found).length+' deterministic reference checksums matched.');
