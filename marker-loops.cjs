'use strict';

// A monotonically fresh integer may serve as a visitation marker for a list.
// Within one loop body its magnitude must be unobservable: the only uses we
// allow are storing it and asking whether a list item contains the current
// marker. Under this restriction, a fresh marker gives an empty marked set on
// entry, independent of its numeric value. All indices and branch decisions
// are reproduced once the other writable scalars have reached a fixed point.
function markerPlan(first, plan, blocks, storage, condition) {
    if(!plan || !plan.lists.length || plan.appends.length) return null;
    const step=blocks[first];
    const raw=b=>b?.inputs?.VALUE?.[1];
    const arg=raw(step);
    if(step.opcode!=='data_changevariableby' || !Array.isArray(arg) || !(arg[0]>=4 && arg[0]<=8)) return null;
    const delta=Number(arg[1]), tag=storage(step.fields.VARIABLE);
    if(!Number.isSafeInteger(delta)||delta===0||!plan.writes.includes(tag)) return null;
    const marked=new Set(plan.lists);
    const isTag=x=>Array.isArray(x)?x[0]===12&&storage([x[1],x[2]])===tag:
        blocks[x]?.opcode==='data_variable'&&storage(blocks[x].fields.VARIABLE)===tag;
    function read(x) {
        if(x==null) return true;
        if(isTag(x)) return false;
        if(Array.isArray(x)) return x[0]!==13;
        const b=blocks[x];
        if(!b) return false;
        if(b.opcode==='operator_equals') {
            let a=b.inputs.OPERAND1?.[1],c=b.inputs.OPERAND2?.[1];
            if(isTag(a)) [a,c]=[c,a];
            const item=blocks[a];
            if(isTag(c)&&item?.opcode==='data_itemoflist'&&marked.has(storage(item.fields.LIST,true))) {
                return read(item.inputs.INDEX?.[1]);
            }
        }
        if(b.fields?.LIST&&b.opcode!=='data_lengthoflist') return false;
        return Object.values(b.inputs||{}).every(input=>read(input[1]));
    }
    function body(id) {
        for(;id;id=blocks[id].next) {
            const b=blocks[id];
            if(!b||b.opcode==='procedures_call'||b.fields?.VARIABLE&&storage(b.fields.VARIABLE)===tag) return false;
            if(b.fields?.LIST) {
                if(b.opcode!=='data_replaceitemoflist'||!isTag(b.inputs.ITEM?.[1])||!read(b.inputs.INDEX?.[1]))return false;
                continue;
            }
            for(const [key,input] of Object.entries(b.inputs||{})) {
                if(!(key.startsWith('SUBSTACK')?body(input[1]):read(input[1]))) return false;
            }
        }
        return true;
    }
    if(!body(step.next))return null;
    // Keep stores pending between iterations only when the loop test cannot
    // read a marked list. Flush before control returns to any other script.
    function observes(x) {
        if(x==null)return false;
        if(Array.isArray(x))return x[0]===13&&marked.has(storage([x[1],x[2]],true));
        const b=blocks[x];
        return !b || !!(b.fields?.LIST&&marked.has(storage(b.fields.LIST,true))) ||
            Object.values(b.inputs||{}).some(i=>observes(i[1]));
    }
    return {tag,delta,lists:plan.lists,writes:plan.writes.filter(s=>s!==tag),steps:plan.steps,
        deferStores:!observes(condition)};

}

function freshList(list, marker, ascending) {
    for(const x of list) {
        if(!Number.isSafeInteger(x)||(ascending?x>=marker:x<=marker))return false;
    }
    return true;
}
function markedItems(list, marker) {
    const result=[];
    for(let i=0;i<list.length;i++)if(list[i]===marker)result.push(i);
    return result;
}

function emitMarkerLoop(plan,predicate,first,env) {
    const {open,close,line,stack,once,mint}=env;
    const {tag,delta,lists,writes}=plan, name=mint(), cache=name+'Items',trials=name+'Trials';
    const put=name+'Store', pending=name+'Pending';
    line(`let ${cache}=null,${trials}=0,${pending}=false;`);
    open(`function ${put}()`);
    line(`if(!${pending})return;`);
    lists.forEach((l,i)=>{
        line(`pr.clearIndex(${l});`);
        line(`for(const pos of ${cache}[${i}]) ${l}[pos]=${tag};`);
    });
    line(`${pending}=false;`);close();
    open(`while(${predicate})`);
    line(`const nextMarker=num(${tag})+(${delta});`);
    open(`if(${cache}&&Number.isSafeInteger(nextMarker))`);
    line(`${tag}=nextMarker;`);
    line(`${pending}=true;`);
    if(!plan.deferStores)line(`${put}();`);
    for(const id of plan.steps)once(id);
    close();open('else');line(`${put}();`);
    line(`const probe=${trials}<3&&Number.isSafeInteger(${tag})&&Number.isSafeInteger(nextMarker)&&(${lists.map(l=>l+'.length').join('+')})<=262144&&${lists.map(l=>`pr.freshList(${l},nextMarker,${delta>0})`).join('&&')};`);
    line(`const snapshot=probe?[${writes.join(',')}]:null,epoch=rt.epoch(),randomReads=pr.randomListReads();`);
    stack(first);
    open('if(probe)');line(`++${trials};`);
    const tests=['rt.epoch()===epoch','pr.randomListReads()===randomReads',...writes.map((s,i)=>`Object.is(${s},snapshot[${i}])`)];
    open(`if(${tests.join('&&')})`);line(`${cache}=[${lists.map(l=>`pr.markedItems(${l},nextMarker)`).join(',')}];`);close();close();
    line(`else { ${cache}=null; ${trials}=3; }`);close();
    line(`if(rt.poll()){${put}();yield;${cache}=null;${trials}=0;}`);close();line(`${put}();`);
}
module.exports={markerPlan,freshList,markedItems,emitMarkerLoop};
