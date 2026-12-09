'use strict';

const assert=require('node:assert/strict');
const {runProject}=require('./glaucus.cjs');

// Construct unrelated Scratch projects so output order is visible even when
// multiple hats match the same broadcast or the same wait predicate.
function fixture() {
    let serial=0;
    const targets=[];
    const n=x=>[1,[4,String(x)]], text=x=>[1,[10,x]], ref=id=>[2,id], v=name=>[3,[12,name,name]];
    function target(name,isStage,vars={}) {
        const blocks={};
        const variables=Object.fromEntries(Object.entries(vars).map(([name,val])=>[name,[name,val]]));
        targets.push({name,isStage,variables,lists:isStage?{out:['out',[]]}:{},blocks});
        function block(opcode,inputs={},fields={}) {
            const id='node'+(++serial);
            blocks[id]={opcode,fields,inputs,next:null};
            return id;
        }
        function chain(...ids) {
            for(let i=0;i+1<ids.length;i++) blocks[ids[i]].next=ids[i+1];
            return ids[0];
        }
        const receive=name=>block('event_whenbroadcastreceived',{},{BROADCAST_OPTION:[name,name]});
        const flag=()=>block('event_whenflagclicked');
        const send=(name,wait=false)=>block(wait?'event_broadcastandwait':'event_broadcast',{BROADCAST_INPUT:text(name)});
        const clone=name=>block('control_create_clone_of',{CLONE_OPTION:text(name)});
        const add=(name,x)=>block('data_changevariableby',{VALUE:x},{VARIABLE:[name,name]});
        const set=(name,x)=>block('data_setvariableto',{VALUE:x},{VARIABLE:[name,name]});
        const emit=x=>block('data_addtolist',{ITEM:x},{LIST:['out','out']});
        const equal=(x,y)=>ref(block('operator_equals',{OPERAND1:x,OPERAND2:y}));
        const wait=condition=>block('control_wait_until',{CONDITION:condition});
        const repeat=(count,...body)=>block('control_repeat',{TIMES:n(count),SUBSTACK:ref(chain(...body))});
        return {block,chain,receive,flag,send,clone,add,set,emit,equal,wait,repeat};
    }
    return {targets,target,n,text,ref,v};
}

let nativeLoops=true;
async function collect(f,timeStep=0.001,onSleep=()=>{}) {
    const lines=[];
    let ms=0,reads=0;
    await runProject({targets:f.targets},{nativeLoops,fps:30,printList:'out',print:s=>lines.push(s),say:()=>{},
        now:()=>{if(++reads>500000) throw Error('Project stalled');return ms+=timeStep;},
        sleep:async delay=>{onSleep(delay);ms+=delay;}});
    return lines;
}
async function waitingActors() {
    const f=fixture(),{n,v}=f;
    const stage=f.target('stage',true,{gate:0,serial:0,done:0,round:0});
    const sprite=f.target('receiver',false,{myId:0});
    sprite.chain(sprite.block('control_start_as_clone'),sprite.add('serial',n(1)),sprite.set('myId',v('serial')));
    sprite.chain(sprite.receive('line'),sprite.wait(sprite.equal(v('gate'),n(1))),
        sprite.set('gate',n(0)),sprite.emit(v('myId')),sprite.add('done',n(1)));
    stage.chain(stage.flag(),stage.repeat(3,stage.clone('receiver')),stage.send('LINE'),
        stage.repeat(4,stage.add('round',n(1)),stage.set('gate',n(1)),stage.wait(stage.equal(v('done'),v('round')))),
        stage.emit(v('done')));
    assert.deepEqual(await collect(f),['0','1','2','3','4']);
}
async function repeatedHats() {
    const f=fixture(),{n,v}=f;
    const stage=f.target('stage',true,{calls:0}), sprite=f.target('sprite',false);
    stage.chain(stage.flag(),stage.send('double'),stage.send('double'),stage.send('double',true),stage.emit(v('calls')));
    sprite.chain(sprite.receive('double'),sprite.repeat(2,sprite.add('calls',n(1))));
    assert.deepEqual(await collect(f),['2']);
}
async function cloneReuse() {
    const f=fixture(),{n,v}=f;
    const stage=f.target('stage',true,{total:0}), sprite=f.target('ball',false,{local:14});
    sprite.chain(sprite.block('control_start_as_clone'),sprite.add('local',n(1)),sprite.add('total',v('local')));
    sprite.chain(sprite.receive('retire'),sprite.block('control_delete_this_clone'));
    // One cap test runs with 300 live clones. Then the original and seven new
    // clones broadcast again; each new clone must inherit the original's local.
    stage.chain(stage.flag(),stage.repeat(305,stage.clone('ball')),stage.emit(v('total')),stage.send('retire',true),
        stage.repeat(7,stage.clone('ball')),stage.send('retire',true),stage.emit(v('total')));
    assert.deepEqual(await collect(f),['4500','4605']);
}
async function otherScripts() {
    const f=fixture(),{n,v,ref}=f;
    const stage=f.target('stage',true,{counter:0});
    const condition=stage.equal(v('counter'),n(5));
    stage.chain(stage.flag(),stage.set('counter',n(0)),stage.block('control_repeat_until',{CONDITION:condition,SUBSTACK:ref(stage.add('counter',n(1)))}));
    const peer=f.target('peer',false);
    peer.chain(peer.flag(),peer.repeat(5,peer.emit(v('counter'))));
    assert.deepEqual(await collect(f),['1','2','3','4','5']);
}
async function tailBroadcast() {
    const f=fixture(),{text}=f;
    const stage=f.target('stage',true), peer=f.target('peer',false);
    stage.chain(stage.flag(),stage.repeat(2,stage.send('call',true)),stage.emit(text('end')));
    peer.chain(peer.receive('call'),peer.emit(text('call')),peer.send('nested'));
    peer.chain(peer.receive('nested'),peer.emit(text('nested')));
    assert.deepEqual(await collect(f),['call','nested','call','nested','end']);
}
async function liveBroadcastChannels() {
    const f=fixture(),{n,v,text,ref}=f;
    const stage=f.target('stage',true,{route:'pUlSe',hits:0}), mirror=f.target('mirror',false);
    mirror.chain(mirror.receive('Pulse'),mirror.add('hits',n(1)));
    mirror.chain(mirror.receive('retire'),mirror.block('control_delete_this_clone'));
    const menu=stage.block('event_broadcast_menu',{},{BROADCAST_OPTION:['PuLsE','pulse']});
    const sendInput=input=>stage.block('event_broadcastandwait',{BROADCAST_INPUT:input});
    stage.chain(stage.flag(),stage.send('unused',true),stage.clone('mirror'),
        sendInput(v('route')),stage.emit(v('hits')),stage.set('route',text('retire')),
        sendInput(v('route')),sendInput(ref(menu)),stage.emit(v('hits')),stage.clone('mirror'),
        sendInput([1,[11,'PULSE','pulse']]),stage.emit(v('hits')));
    assert.deepEqual(await collect(f),['2','3','5']);
}
async function listenerRetirementOrder() {
    const f=fixture(),{n,v,text,ref}=f;
    const stage=f.target('stage',true,{serial:0,retire:-1});
    for(const name of ['A','B']) {
        const actor=f.target(name,false,{id:0});
        actor.chain(actor.block('control_start_as_clone'),actor.add('serial',n(1)),actor.set('id',v('serial')));
        for(const suffix of ['a','b']) {
            const label=ref(actor.block('operator_join',{STRING1:text(name+suffix),STRING2:v('id')}));
            const conditional=actor.block('control_if',{
                CONDITION:actor.equal(v('id'),v('retire')),
                SUBSTACK:ref(actor.block('control_delete_this_clone'))
            });
            actor.chain(actor.receive('record'),conditional,actor.emit(label));
        }
    }
    stage.chain(stage.flag(),stage.repeat(2,stage.clone('A'),stage.clone('B')),stage.send('record',true),
        stage.set('retire',n(2)),stage.send('record',true),stage.set('retire',n(4)),stage.send('record',true),
        stage.clone('B'),stage.set('retire',n(1)),stage.send('record',true));
    const rows=actors=>actors.flatMap(([name,id])=>[name+'a'+id,name+'b'+id]);
    // A deleted clone's second hat is already queued. It must be cancelled, and
    // pooled replacements join after surviving actors from both sprite types.
    assert.deepEqual(await collect(f),[
        ...rows([['A',0],['B',0],['A',1],['B',2],['A',3],['B',4]]),
        ...rows([['A',0],['B',0],['A',1],['A',3],['B',4]]),
        ...rows([['A',0],['B',0],['A',1],['A',3]]),
        ...rows([['A',0],['B',0],['A',3],['B',5]])
    ]);
}
async function framePacing() {
    const f=fixture(),{n,v,ref}=f;
    const stage=f.target('stage',true,{x:0});
    stage.chain(stage.flag(),stage.set('x',n(0)),
        stage.block('control_repeat_until',{CONDITION:stage.equal(v('x'),n(20000)),SUBSTACK:ref(stage.add('x',n(1)))}),
        stage.emit(v('x')));
    let frames=0;
    assert.deepEqual(await collect(f,0.15,delay=>{++frames;assert.ok(delay>=0 && delay<=1000/30);}),['20000']);
    assert.ok(frames>0,'the solo path yielded at its frame deadline');
}
(async()=>{
    for(nativeLoops of [false,true]) {
        await waitingActors();
        await repeatedHats();
        await cloneReuse();
        await otherScripts();
        await tailBroadcast();
        await framePacing();
        await liveBroadcastChannels();
        await listenerRetirementOrder();
    }
    console.log('Eight scheduler projects matched all 60 expected outputs in each of two configurations.');
})().catch(e=>{console.error(e);process.exitCode=1;});
