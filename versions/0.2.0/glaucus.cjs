#!/usr/bin/env node

'use strict';

const {planRecurrence,constantLoop,scalarSource} = require('./loop-plans.cjs');

// Glaucus VM 0.2.0. Build and execute headless Scratch 3 block graphs.

function primitives() {
    const day = 86400000;
    const epoch = Date.UTC(2000, 0, 1);
    const days = () => (Date.now() - epoch) / day;
    const nz = x => x===x ? x : 0;
    const num = x => nz(typeof x==='number' ? x : Number(x));
    const truth = x => typeof x === 'string'
        ? x !== '' && x !== '0' && x.toLowerCase() !== 'false' : Boolean(x);
    function cmp(a, b) {
        if (a === b) return 0;
        if (typeof a === 'number' && typeof b === 'number' && a===a && b===b) return a < b ? -1 : 1;
        let x = Number(a), y = Number(b);
        if (x === 0 && typeof a === 'string' && !a.trim()) x = NaN;
        if (y === 0 && typeof b === 'string' && !b.trim()) y = NaN;
        if (Number.isNaN(x) || Number.isNaN(y)) {
            x = String(a).toLowerCase();
            y = String(b).toLowerCase();
        }
        return x < y ? -1 : x > y ? 1 : 0;
    }
    const mod = (a, b) => { const r = a % b; return r / b < 0 ? r + b : r; };
    // An exact integer argument is a reusable key. Keep the storage bounded for animations.
    function roundTrig(value) {
        if (value===0) return 0;
        const scaled=Math.abs(value)*1e10;
        const rounded=Math.round(scaled);
        if (!Number.isFinite(scaled) || scaled-Math.floor(scaled)===0.5) return Number(value.toFixed(10));
        return (value<0 ? -rounded : rounded)/1e10;
    }
    function trigCache(fn) {
        const values=new Float64Array(16384);
        const ready=new Uint8Array(values.length);
        return x=>{
            if(!Number.isInteger(x)||x < -8192||x >= 8192) return roundTrig(fn(Math.PI*x/180));
            const i=x+8192;
            if(!ready[i]) {values[i]=roundTrig(fn(Math.PI*x/180));ready[i]=1;}
            return values[i];
        };
    }
    const sin=trigCache(Math.sin), cos=trigCache(Math.cos);
    function tan(x) {
        const r=x%360;
        if(r===90||r===-270) return Infinity;
        if(r===-90||r===270) return -Infinity;
        return Number(Math.tan(Math.PI*r/180).toFixed(10));
    }
    function index(x, size) {
        if (x === 'last') return size - 1;
        if (x === 'any' || x === 'random') return Math.floor(Math.random() * size);
        return Math.floor(num(x)) - 1;
    }
    function get(a, x) { return a[index(x, a.length)] ?? ''; }
    function set(a, x, v) {
        const i = index(x, a.length);
        if (i >= 0 && i < a.length) a[i] = v;
    }
    function setNumberIndex(a,x,v) {
        const i=Math.floor(x)-1;
        if(i>=0 && i<a.length) a[i]=v;
    }
    function insert(a, x, v) {
        const i = index(x, a.length + 1);
        if (i >= 0 && i < 200000 && i <= a.length) {a.splice(i, 0, v); if(a.length>200000) a.pop();}
    }
    function del(a, x) {
        if (x === 'all') { a.length = 0; return; }
        const i = index(x, a.length);
        if (i >= 0 && i < a.length) a.splice(i, 1);
    }
    const indices = new WeakMap();
    const clearIndex = list => indices.delete(list);
    function numericKey(v) {
        return typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
    }
    function find(list, key) {
        if (list.length < 32) {
            for (let i=0; i<list.length; i++) if (!cmp(list[i],key)) return i+1;
            return 0;
        }
        let info=indices.get(list);
        if(!info) {
            info={numbers:new Map(),text:new Map()};
            for(let i=0;i<list.length;i++) {
                const v=list[i], num=numericKey(v), text=String(v).toLowerCase();
                if(!Number.isNaN(num)&&!info.numbers.has(num)) info.numbers.set(num,i+1);
                if(!info.text.has(text)) info.text.set(text,i+1);
            }
            indices.set(list,info);
        }
        const num=numericKey(key), byNumber=Number.isNaN(num)?0:(info.numbers.get(num)??0);
        const byText=info.text.get(String(key).toLowerCase())??0;
        if(byText && !cmp(list[byText-1],key)) return byNumber ? Math.min(byText,byNumber) : byText;
        return byNumber;
    }
    function listText(a) {return a.join(a.every(x => typeof x === 'string' && x.length === 1) ? '' : ' ');}
    function random(a, b) {
        const x = num(a), y = num(b);
        const lo = Math.min(x, y), hi = Math.max(x, y);
        if(lo===hi) return lo;
        const integer = v => typeof v === 'string' ? !v.includes('.') : typeof v === 'boolean' || Number.isNaN(v) || v===parseInt(v,10);
        return integer(a) && integer(b) ? lo + Math.floor(Math.random() * (hi - lo + 1)) : lo + Math.random() * (hi - lo);
    }
    return {days, num, nz, setNumberIndex, truth, cmp, mod, sin, cos, tan, clearIndex, index, get, set, insert, del, find, listText, random};
}

function makeScheduler(options) {
    let tasks = [], actors = [], clones = 0, stopped = false;
    let deadline = Infinity, ticks = 0, current = null, timer = options.now();
    const newActor = (type, slots, lists, clone) => ({type, slots, lists, clone, alive:true, active:new Map()});
    function install(type, slots, lists) { actors.push(newActor(type, slots, lists, false)); }
    function start(a, hat) {
        const old = a.active.get(hat);
        if (old) old.alive = false;
        const t = {a, hat, it:hat(a), alive:true};
        a.active.set(hat, t); tasks.push(t);
        return t;
    }
    function send(name) {
        const key = String(name).toLowerCase(), launched = [];
        for (const a of actors) if (a.alive) for (const hat of a.type.events.get(key) || []) launched.push(start(a, hat));
        return launched;
    }
    function clone(a, name) {
        if (clones >= 300) return;
        const src = name === '_myself_' ? a : actors.find(s => !s.clone && s.type.name === String(name));
        if (!src || !src.alive || src.type.stage) return;
        const c = newActor(src.type, src.slots.slice(), src.lists.map(l => l.slice()),true);
        actors.push(c); ++clones;
        for (const hat of c.type.cloned) start(c, hat);
    }
    function erase(a) {
        if (!a.clone || !a.alive) return;
        a.alive = false;
        for (const t of a.active.values()) t.alive = false;
        a.active.clear(); --clones;
    }
    function stopOthers(a) {
        for (const t of a.active.values()) if (t !== current) t.alive = false;
    }
    function poll(cost=1) {
        ticks+=cost;
        if(ticks<256) return false;
        ticks=0;
        return options.now()>=deadline;
    }
    async function run() {
        const frame = 1000 / options.fps;
        for (const a of actors) for (const h of a.type.flag) start(a, h);
        while (!stopped && tasks.length) {
            const begin = options.now(), budget = begin + frame * 0.75;
            do {
                for (let i = 0; i < tasks.length && !stopped; ++i) {
                    const t = tasks[i];
                    if (!t.alive) continue;
                    current = t;
                    deadline = options.now() + 500;
                    if (t.it.next().done) {
                        t.alive = false;
                        if (t.a.active.get(t.hat) === t) t.a.active.delete(t.hat);
                    }
                }
                tasks = tasks.filter(t => t.alive);
                if (actors.some(a => !a.alive)) actors = actors.filter(a => a.alive);
            } while (tasks.length && !stopped && options.now() < budget);
            if (tasks.length && !stopped) await options.sleep(Math.max(0, begin + frame - options.now()));
        }
    }
    function append(list, v) {
        if (list.length >= 200000) return;
        list.push(v);
        if (list === options.watch) options.print(String(v));
    }
    return {install, send, clone, erase, stopOthers, poll, run, append,
        expired:()=>options.now()>=deadline, stop:() => {stopped = true;}, isLive:() => current?.alive !== false,
        now:options.now, timer:() => (options.now()-timer)/1000, reset:() => {timer = options.now();}};
}

function compileProject(project, settings={}) {
    const optimizeLoops=settings.optimizeLoops!==false;
    const foldBudget={left:optimizeLoops&&settings.foldConstants!==false?3000000:0};
    const compilePrimitives=primitives();
    function analyzeNumericSlots(project) {
        const known=new Set(), changed=[];
        function slotKey(t,i,ref) {
            const key=ref[1]??ref[0];
            return !t.isStage && Object.hasOwn(t.variables||{},key) ? i+'/'+key : 'g/'+key;
        }
        const binary=new Set(['operator_add','operator_subtract','operator_multiply','operator_divide','operator_mod','operator_round','operator_random','operator_mathop','operator_length','data_lengthoflist','data_itemnumoflist','sensing_timer','sensing_dayssince2000']);
        function writesNumber(t,ti,input) {
            if(Array.isArray(input)) {
                const [type,raw,ref]=input;
                if(type===12)return known.has(slotKey(t,ti,[raw,ref]));
                return type>=4 && type<=8 && (typeof raw==='number' || Number.isFinite(Number(raw)) && String(Number(raw))===raw);
            }
            const b=t.blocks?.[input];
            if(!b)return false;
            if(b.opcode==='data_variable')return known.has(slotKey(t,ti,b.fields.VARIABLE));
            return binary.has(b.opcode);
        }
        for(const [ti,t] of project.targets.entries()) {
            for(const [key,[name,initial]] of Object.entries(t.variables||{})) {
                if(typeof initial==='number') known.add(slotKey(t,ti,[name,key]));
            }
            for(const b of Object.values(t.blocks||{})) {
                if(b?.opcode==='data_setvariableto')changed.push([slotKey(t,ti,b.fields.VARIABLE),t,ti,b.inputs.VALUE?.[1]]);
            }
        }
        let removed;
        do {
            removed=false;
            for(const [key,target,index,rhs] of changed) {
                if(known.has(key) && !writesNumber(target,index,rhs)) {known.delete(key);removed=true;}
            }
        } while(removed);
        return {known,slotKey};
    }
    const {known,slotKey}=analyzeNumericSlots(project);
    const quote = JSON.stringify;
    const expr = (js, type = '?') => ({js, type});
    const numeric = x => x.type === 'n' ? x.js : x.type === 'numeric' ? `nz(${x.js})` : `num(${x.js})`;
    const string = x => x.type === 's' ? x.js : `String(${x.js})`;
    const bool = x => x.type === 'b' ? x.js : `truth(${x.js})`;
    const literal = v => expr(quote(v), typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 's');
    const stage = project.targets.find(t => t.isStage);
    if (!stage) throw Error('No Scratch stage');
    const slotMap = table => new Map(Object.entries(table || {}).map(([id, entry], i) => [id,{i,name:entry[0],initial:entry[1]}]));
    const globals = slotMap(stage.variables), sharedLists = slotMap(stage.lists);
    const lines = ['"use strict";','const {num,nz,setNumberIndex,truth,cmp,mod,sin,cos,tan,get,set,insert,del,find,listText,days,random}=pr;'];
    let indent = 0, sequence = 0;
    const line = s => lines.push('  '.repeat(indent) + s);
    const open = s => {line(s + ' {'); ++indent;};
    const close = () => {--indent;line('}');};
    for (const {i,initial} of globals.values()) line(`let v${i}=${quote(initial)};`);
    for (const {i,name,initial} of sharedLists.values()) {
        line(`const l${i}=${quote(initial)};`);
        line(`if(options.printList===${quote(name)}) options.watch=l${i};`);
    }
    for (const [ti,t] of project.targets.entries()) {
        const blocks = t.blocks || {};
        const localVars = t.isStage ? new Map() : slotMap(t.variables);
        const localLists = t.isStage ? new Map() : slotMap(t.lists);
        let promoted=null;
        function originalSlot(ref, lists=false) {
            const [name, raw] = ref, id = raw ?? name;
            const local = lists ? localLists : localVars, global = lists ? sharedLists : globals;
            let variable = local.get(id);
            if (variable) return lists ? `a.lists[${variable.i}]` : `a.slots[${variable.i}]`;
            variable = global.get(id);
            if (variable) return (lists ? 'l' : 'v') + variable.i;
            throw Error(`Unresolved ${lists?'list':'variable'} ${String(name)} in ${t.name}`);
        }
        function storage(ref, lists=false) {
            const home=originalSlot(ref,lists);
            return !lists && promoted ? (promoted.get(home)??home) : home;
        }
        const procedures = new Map(), hats = [];
        for (const [id,b] of Object.entries(blocks)) {
            if (b?.opcode === 'procedures_definition') {
                const m = blocks[b.inputs.custom_block[1]]?.mutation;
                if (!m) throw Error('Malformed procedure definition');
                const data = {sym:`p${ti}_${procedures.size}`, start:b.next, warp:m.warp===true||m.warp==='true',
                    names:JSON.parse(m.argumentnames||'[]'), ids:JSON.parse(m.argumentids||'[]'), defaults:JSON.parse(m.argumentdefaults||'[]')};
                procedures.set(m.proccode,data);
            } else if (['event_whenflagclicked','event_whenbroadcastreceived','control_start_as_clone'].includes(b?.opcode)) {
                hats.push({id,b,sym:`h${ti}_${hats.length}`});
            } else if (b?.topLevel && b.opcode?.startsWith('event_when')) {
                throw Error(`Unsupported event ${b.opcode}`);
            }
        }
        const searchedLists=new Set();
        // List identities are computed for the whole project below, including cross-sprite accesses.
        for (const target of project.targets) {
            for (const block of Object.values(target.blocks||{})) {
                if (block?.opcode==='data_itemnumoflist'||block?.opcode==='data_listcontainsitem') {
                    const field=block.fields.LIST;
                    searchedLists.add(field[1]??field[0]);
                }
            }
        }
        let args = [], warp = false;
        function variable(ref) {
            return expr(storage(ref),known.has(slotKey(t,ti,ref))?'numeric':'?');
        }
        function numericIndex(x) { return x.type==='n'||x.type==='numeric'; }
        function value(x) {
            if (x == null) return literal('');
            if (Array.isArray(x)) {
                const [kind,raw,id]=x;
                if (kind===12) return variable([raw,id]);
                if (kind===13) return expr(`listText(${storage([raw,id],true)})`,'s');
                if (kind>=4&&kind<=8) {
                    // Scratch preserves textual number shadows in string contexts, including leading zeroes.
                    if (typeof raw === 'number' || (Number.isFinite(Number(raw)) && String(Number(raw))===raw)) return literal(Number(raw));
                    return literal(String(raw ?? ''));
                }
                return literal(String(raw ?? ''));
            }
            const b=blocks[x];
            if (!b) throw Error(`Missing reporter ${String(x)}`);
            const inp = k => value(b.inputs?.[k]?.[1]);
            const n = k => numeric(inp(k)), s = k => string(inp(k));
            const list = () => storage(b.fields.LIST,true);
            switch(b.opcode) {
            case 'data_variable':return variable(b.fields.VARIABLE);
            case 'data_listcontents':return expr(`listText(${list()})`,'s');
            case 'data_lengthoflist':return expr(`${list()}.length`,'n');
            case 'data_itemoflist':{
                const index=inp('INDEX');
                return expr(numericIndex(index)?`(${list()}[Math.floor(${index.js})-1]??'')`:`get(${list()},${index.js})`);
            }
            case 'data_itemnumoflist':return expr(`find(${list()},${inp('ITEM').js})`,'n');
            case 'data_listcontainsitem':return expr(`(find(${list()},${inp('ITEM').js})>0)`,'b');
            case 'argument_reporter_string_number':case 'argument_reporter_boolean':{
                const index=args.indexOf(b.fields.VALUE[0]);return index<0?literal(0):expr('arg'+index);
            }
            case 'operator_add':case 'operator_subtract':case 'operator_multiply':case 'operator_divide':{
                const op={operator_add:'+',operator_subtract:'-',operator_multiply:'*',operator_divide:'/'}[b.opcode];
                return expr(`(${n('NUM1')}${op}${n('NUM2')})`,'numeric');
            }
            case 'operator_mod':return expr(`mod(${n('NUM1')},${n('NUM2')})`,'numeric');
            case 'operator_round':return expr(`Math.round(${n('NUM')})`,'n');
            case 'operator_random':return expr(`random(${inp('FROM').js},${inp('TO').js})`,'numeric');
            case 'operator_equals':case 'operator_lt':case 'operator_gt':{
                const sign={operator_equals:'===',operator_lt:'<',operator_gt:'>'}[b.opcode];
                return expr(`(cmp(${inp('OPERAND1').js},${inp('OPERAND2').js})${sign}0)`,'b');
            }
            case 'operator_not':return expr(`(!${bool(inp('OPERAND'))})`,'b');
            case 'operator_and':case 'operator_or':{
                // Scratch evaluates both reporter arguments, including random, before combining them.
                const op=b.opcode==='operator_and'?'&':'|';
                return expr(`!!(${bool(inp('OPERAND1'))}${op}${bool(inp('OPERAND2'))})`,'b');
            }
            case 'operator_join':return expr(`(${s('STRING1')}+${s('STRING2')})`,'s');
            case 'operator_length':return expr(`${s('STRING')}.length`,'n');
            case 'operator_letter_of':return expr(`${s('STRING')}.charAt(Math.trunc(${n('LETTER')})-1)`,'s');
            case 'operator_contains':return expr(`${s('STRING1')}.toLowerCase().includes(${s('STRING2')}.toLowerCase())`,'b');
            case 'operator_mathop':{
                const x=n('NUM'), op=b.fields.OPERATOR[0];
                const native={abs:'abs',floor:'floor',ceiling:'ceil',sqrt:'sqrt',ln:'log','e ^':'exp'};
                if (op==='log') return expr(`(Math.log(${x})/Math.LN10)`,'numeric');
                if (Object.hasOwn(native,op)) return expr(`Math.${native[op]}(${x})`,'numeric');
                if (op==='10 ^') return expr(`(10**(${x}))`,'numeric');
                if (op==='sin'||op==='cos') return expr(`${op}(${x})`,'numeric');
                if (op==='tan') return expr(`tan(${x})`,'numeric');
                if (['asin','acos','atan'].includes(op)) return expr(`(Math.${op}(${x})*180/Math.PI)`,'numeric');
                throw Error(`Unsupported math operator ${op}`);
            }
            case 'control_create_clone_of_menu':return literal(b.fields.CLONE_OPTION[0]);
            case 'event_broadcast_menu':return literal(b.fields.BROADCAST_OPTION[0]);
            case 'sensing_dayssince2000':return expr('days()','n');
            case 'sensing_timer':return expr('rt.timer()','n');
            case 'text':return literal(b.fields.TEXT[0]);
            case 'math_number':case 'math_positive_number':case 'math_whole_number':case 'math_integer':case 'math_angle':return literal(b.fields.NUM[0]);
            default:throw Error(`Unsupported reporter ${b.opcode} in ${t.name}`);
            }
        }
        function changes(body) {
            const result=[];
            for(let id=body;id;id=blocks[id].next) {
                const b=blocks[id], v=b?.inputs?.VALUE?.[1];
                if(b?.opcode!=='data_changevariableby'||!Array.isArray(v)||v[0]<4||v[0]>8) return null;
                const delta=Number(v[1]), dest=storage(b.fields.VARIABLE);
                if(!Number.isSafeInteger(delta)||Math.abs(delta)>65536||result.some(q=>q.dest===dest)) return null;
                result.push({dest,delta});
            }
            return result;
        }

        // Collapse bounded integer inductions only in warp mode, where the loop has no observable intermediate yield.
        function induction(block, body) {
            const updates=changes(body);
            if (!updates?.length) return null;
            let ref=block.inputs.CONDITION?.[1], positive=block.opcode==='control_while';
            while (blocks[ref]?.opcode==='operator_not') {
                positive=!positive;
                ref=blocks[ref].inputs.OPERAND?.[1];
            }
            const relation=blocks[ref];
            if (!positive || !['operator_lt','operator_gt'].includes(relation?.opcode)) return null;
            let left=relation.inputs.OPERAND1?.[1],right=relation.inputs.OPERAND2?.[1];
            let increasing=relation.opcode==='operator_lt';
            if (!Array.isArray(left) || left[0]!==12) { [left,right]=[right,left]; increasing=!increasing; }
            if (!Array.isArray(left)||left[0]!==12||!Array.isArray(right)) return null;
            const variable=storage([left[1],left[2]]), bound=value(right).js;
            if (!(right[0]>=4&&right[0]<=8||right[0]===12) || updates.some(u=>u.dest===bound)) return null;
            const induction=updates.find(u=>u.dest===variable);
            if(!induction || (increasing ? induction.delta<=0 : induction.delta>=0)) return null;
            return {variable,bound,step:induction.delta,updates};
        }
        function repeatedJoin(body) {
            const change=blocks[body];
            if(!change || change.next || change.opcode!=='data_setvariableto') return null;
            const join=blocks[change.inputs.VALUE?.[1]];
            if(join?.opcode!=='operator_join') return null;
            const left=join.inputs.STRING1?.[1],right=join.inputs.STRING2?.[1];
            const dest=storage(change.fields.VARIABLE);
            if(!Array.isArray(left)||left[0]!==12||storage([left[1],left[2]])!==dest||!Array.isArray(right)||right[0]!==10) return null;
            return {dest, suffix:String(right[1])};
        }

        // A straight-line loop has no thread-visible scalar changes between yields.
        // Spill and reload at chunk boundaries so concurrent scripts see exactly the last completed batch.
        function straightLoop(first) {
            const used=new Set(),written=new Set(),visited=new Set();
            const scanInput=x=>{
                if(Array.isArray(x)) {if(x[0]===12) used.add(originalSlot([x[1],x[2]])); return;}
                if(typeof x==='string' && blocks[x]) scanReporter(blocks[x]);
            };
            const scanReporter=b=>{
                if(b.opcode==='data_variable') used.add(originalSlot(b.fields.VARIABLE));
                for(const inp of Object.values(b.inputs||{})) scanInput(inp[1]);
            };
            function visit(id) {
                for(;id;id=blocks[id].next) {
                    if(visited.has(id)) return false;
                    visited.add(id);
                    const b=blocks[id];
                    if(!b) return false;
                    if(b.opcode==='control_if'||b.opcode==='control_if_else') {
                        scanInput(b.inputs.CONDITION?.[1]);
                        if(!visit(b.inputs.SUBSTACK?.[1])||!visit(b.inputs.SUBSTACK2?.[1])) return false;
                    } else if(['data_setvariableto','data_changevariableby','data_addtolist','data_replaceitemoflist','data_deleteoflist','data_deletealloflist','data_insertatlist'].includes(b.opcode)) {
                        if(b.fields.VARIABLE) {
                            const key=originalSlot(b.fields.VARIABLE);
                            used.add(key);written.add(key);
                        }
                        for(const inp of Object.values(b.inputs||{})) scanInput(inp[1]);
                    } else return false;
                }
                return true;
            }
            if(!visit(first)||!visited.size||used.size>48) return null;
            return {used:[...used],written:[...written]};
        }
        function batchedLoop(count,body,region) {
            const batch='batch'+sequence++, names=new Map(region.used.map((key,i)=>[key,batch+'v'+i]));
            open(`while(${count}>0)`);
            line(`const ${batch}=Math.min(256,${count});`);
            for(const [slot,name] of names) line(`let ${name}=${slot};`);
            open(`for(let k=0;k<${batch};++k)`);
            promoted=names;stack(body);promoted=null;
            close();
            for(const slot of region.written) line(`${slot}=${names.get(slot)};`);
            line(`${count}-=${batch};`);
            line(`if(rt.poll(${batch})) yield;`);close();
        }
        const suspend = () => line(warp ? 'if(rt.poll()) yield;' : 'yield;');
        function stack(first) {
            const seen=new Set();
            const seeds=new Map();
            for(let id=first;id;id=blocks[id].next) {
                if(seen.has(id)) throw Error('Cyclic next link');
                seen.add(id);
                const b=blocks[id];
                if(!b) throw Error(`Missing statement ${id}`);
                const raw=k=>b.inputs?.[k]?.[1], input=k=>value(raw(k)), js=k=>input(k).js;
                const body=raw('SUBSTACK'), condition=()=>bool(input('CONDITION'));
                const list=()=>storage(b.fields.LIST,true);
                const slot=()=>storage(b.fields.VARIABLE);
                if (['data_addtolist','data_deletealloflist','data_deleteoflist','data_replaceitemoflist','data_insertatlist'].includes(b.opcode)) {
                    const f=b.fields.LIST;
                    if(searchedLists.has(f[1]??f[0])) line(`pr.clearIndex(${list()});`);
                }
                switch(b.opcode) {
                case 'data_setvariableto':{
                    const rhs=raw('VALUE');
                    line(`${slot()}=${js('VALUE')};`);
                    if(Array.isArray(rhs)&&rhs[0]>=4&&rhs[0]<=10) {
                        const v=value(rhs); seeds.set(slot(),JSON.parse(v.js));
                    } else seeds.delete(slot());
                    break;
                }
                case 'data_changevariableby':line(`${slot()}=${numeric(variable(b.fields.VARIABLE))}+${numeric(input('VALUE'))};`);break;
                case 'data_addtolist':line(`rt.append(${list()},${js('ITEM')});`);break;
                case 'data_deletealloflist':line(`${list()}.length=0;`);break;
                case 'data_deleteoflist':line(`del(${list()},${js('INDEX')});`);break;
                case 'data_replaceitemoflist':{
                    const index=input('INDEX');
                    line(`${numericIndex(index)?'setNumberIndex':'set'}(${list()},${index.js},${js('ITEM')});`);break;
                }
                case 'data_insertatlist':line(`insert(${list()},${js('INDEX')},${js('ITEM')});`);break;
                case 'control_if':case 'control_if_else':
                    open(`if(${condition()})`);stack(body);close();
                    if(b.opcode==='control_if_else'){open('else');stack(raw('SUBSTACK2'));close();}break;
                case 'control_repeat':{
                    const count=`count${sequence++}`, ops=warp?changes(body):null;
                    line(`let ${count}=Math.round(${numeric(input('TIMES'))});`);
                    const join=warp&&!ops?repeatedJoin(body):null;
                    const recurrence=warp&&optimizeLoops&&!ops&&!join?planRecurrence(blocks,body,raw('TIMES'),storage):null;
                    const folded=warp&&!ops&&!join&&!recurrence?constantLoop(blocks,body,raw('TIMES'),seeds,originalSlot,(raw,cells)=>{
                        const previous=promoted;
                        promoted=cells;
                        try {return value(raw).js;} finally {promoted=previous;}
                    },compilePrimitives,foldBudget):null;
                    if(folded) {
                        const guards=[...folded.inputs].map(([slot,initial])=>`Object.is(${slot},${scalarSource(initial)})`);
                        open(`if(${guards.join('&&')||'true'})`);
                        for(const [slot,final] of folded.writes) line(`${slot}=${scalarSource(final)};`);
                        close();line('else');
                    }
                    if(recurrence) {
                        const guard=recurrence.slots.map(s=>`(Number.isSafeInteger(${s})&&${s}>=0&&${s}<=${recurrence.ceiling}&&!Object.is(${s},-0))`);
                        open(`if(${guard.join('&&')})`);
                        const results=recurrence.updates.map(({rhs})=>{
                            const temp='linear'+sequence++;
                            line(`const ${temp}=${rhs};`);
                            return temp;
                        });
                        recurrence.updates.forEach(({dest},i)=>line(`${dest}=${results[i]};`));
                        close();line('else');
                    }
                    if(join) {
                        open(`if(${count}>0 && ${count}<=65536 && ${join.suffix.length}*${count}<=16777216)`);
                        line(`${join.dest}=String(${join.dest})+${quote(join.suffix)}.repeat(${count});`);
                        close();line('else');
                    }
                    if(ops) {
                        const guards=[`${count}>0`,`${count}<=65536`];
                        for(const {dest,delta} of ops) guards.push(`Number.isSafeInteger(${dest})`,`Number.isSafeInteger(${dest}+${delta}*${count})`);
                        open(`if(${guards.join('&&')})`);
                        for(const {dest,delta} of ops) line(`${dest}+=${delta}*${count};`);
                        close();line('else');
                    }
                    const region=warp&&!ops&&!join?straightLoop(body):null;
                    if(region) batchedLoop(count,body,region);
                    else {open(`for(;${count}>0;--${count})`);stack(body);suspend();close();}
                    break;
                }
                case 'control_repeat_until':case 'control_while':case 'control_forever':{
                    const pred=b.opcode==='control_forever'?'true':b.opcode==='control_while'?condition():`!(${condition()})`;
                    const plan=warp&&b.opcode!=='control_forever'?induction(b,body):null;
                    if(plan) {
                        const n='steps'+sequence++;
                        line(`const ${n}=Math.ceil((${plan.bound}-${plan.variable})/${plan.step});`);
                        const guards=[`Number.isSafeInteger(${plan.bound})`,`${n}>0`,`${n}<=65536`];
                        for(const u of plan.updates) guards.push(`Number.isSafeInteger(${u.dest})`,`Number.isSafeInteger(${u.dest}+${u.delta}*${n})`);
                        open(`if(${guards.join('&&')})`);
                        for(const u of plan.updates) line(`${u.dest}+=${u.delta}*${n};`);
                        close();line('else');
                    }
                    open(`while(${pred})`);stack(body);suspend();close();break;
                }
                case 'control_for_each':{
                    const i=`i${sequence++}`, step=blocks[body], upper=raw('VALUE');
                    const add=step?.inputs?.VALUE?.[1];
                    if(warp && step?.opcode==='data_changevariableby' && !step.next && Array.isArray(add) && add[0]===12 &&
                        storage([add[1],add[2]])===slot() && storage(step.fields.VARIABLE)!==slot() &&
                        Array.isArray(upper) && upper[0]>=4 && upper[0]<=8) {
                        const limit=Math.ceil(Number(upper[1])),dest=storage(step.fields.VARIABLE);
                        if(Number.isSafeInteger(limit)&&limit>0&&limit<=65536) {
                            const sum=limit*(limit+1)/2;
                            open(`if(Number.isSafeInteger(${dest})&&Number.isSafeInteger(${dest}+${sum}))`);
                            line(`${slot()}=${limit}; ${dest}+=${sum};`);close();line('else');
                        }
                    }
                    open(`for(let ${i}=0;${i}<${numeric(input('VALUE'))};)`);line(`${slot()}=++${i};`);stack(body);suspend();close();break;
                }
                case 'control_wait_until':open(`while(!(${condition()}))`);line('yield;');close();break;
                case 'control_wait':{
                    const to=`until${sequence++}`;line(`const ${to}=rt.now()+Math.max(0,${numeric(input('DURATION'))})*1000;`);
                    line(`do { yield; } while(rt.now()<${to});`);break;
                }
                case 'control_create_clone_of':line(`rt.clone(a,${js('CLONE_OPTION')});`);break;
                case 'control_delete_this_clone':line('if(a.clone){rt.erase(a);throw stoppedThread;}');break;
                case 'control_stop':{
                    const scope=b.fields.STOP_OPTION[0];
                    if(scope==='all') line('rt.stop();throw stoppedThread;');
                    else if(scope==='this script') line('throw stoppedThread;');
                    else line('rt.stopOthers(a);');break;
                }
                case 'event_broadcast':line(`rt.send(${js('BROADCAST_INPUT')});if(!rt.isLive())throw stoppedThread;`);break;
                case 'event_broadcastandwait':{
                    const group=`receivers${sequence++}`;line(`const ${group}=rt.send(${js('BROADCAST_INPUT')});`);
                    line(`while(${group}.some(t=>t.alive)) yield;`);break;
                }
                case 'procedures_call':{
                    const called=procedures.get(b.mutation?.proccode);
                    if(!called) break; // Scratch skips calls with no matching definition.
                    const params=called.ids.map((key,i)=>raw(key)==null?quote(called.defaults[i]??''):js(key));
                    const suffix=warp||called.warp?'W':'N';
                    line(`yield* ${called.sym}${suffix}(${['a',...params].join(',')});`);break;
                }
                case 'sensing_resettimer':line('rt.reset();');break;
                case 'looks_say':case 'looks_think':line(`options.say(${js('MESSAGE')});`);break;
                default:throw Error(`Unsupported statement ${b.opcode} in ${t.name}`);
                }
                if(b.opcode!=='data_setvariableto') seeds.clear();
            }
        }
        for(const data of procedures.values()) {
            args=data.names;
            for(const mode of data.warp?[true]:[false,true]) {
                warp=mode;
                const params=['a',...args.map((_,i)=>'arg'+i)].join(',');
                open(`function* ${data.sym}${mode?'W':'N'}(${params})`);stack(data.start);close();
            }
        }
        args=[];warp=false;
        for(const {b,sym} of hats) {
            open(`function* ${sym}(a)`);open('try');stack(b.next);close();
            line('catch(e){if(e!==stoppedThread) throw e;}');close();
        }
        const eventMap=new Map();
        for(const {b,sym} of hats.filter(h=>h.b.opcode==='event_whenbroadcastreceived')) {
            const k=String(b.fields.BROADCAST_OPTION[0]).toLowerCase();
            if(!eventMap.has(k))eventMap.set(k,[]);
            eventMap.get(k).push(sym);
        }
        const listHats=op=>hats.filter(h=>h.b.opcode===op).map(h=>h.sym).join(',');
        const events=[...eventMap].map(([k,arr])=>`[${quote(k)},[${arr.join(',')}]]`);
        const type=`{name:${quote(t.name)},stage:${!!t.isStage},flag:[${listHats('event_whenflagclicked')}],cloned:[${listHats('control_start_as_clone')}],events:new Map([${events.join(',')}])}`;
        const initials=map=>[...map.values()].map(v=>v.initial);
        line(`rt.install(${type},${quote(initials(localVars))},${quote(initials(localLists))});`);
    }
    lines.push('const stoppedThread=Symbol();','return rt.run();');
    return lines.join('\n');
}

function readProject(file, fs, zlib) {
    const bytes = fs.readFileSync(file);
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    let end = bytes.length - 22;
    const floor = Math.max(0, bytes.length - 65557);
    for (; end >= floor; end--) {
        if (bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
    }
    if (end < floor) throw Error('Invalid ZIP directory');
    const count = bytes.readUInt16LE(end + 10);
    let pos = bytes.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
        if (pos+46>bytes.length || bytes.readUInt32LE(pos)!==0x02014b50) throw Error('Invalid central directory entry');
        const flags=bytes.readUInt16LE(pos+8), method=bytes.readUInt16LE(pos+10);
        const size=bytes.readUInt32LE(pos+20), uncompressed=bytes.readUInt32LE(pos+24);
        const nameSize=bytes.readUInt16LE(pos+28), extra=bytes.readUInt16LE(pos+30), comment=bytes.readUInt16LE(pos+32);
        const local=bytes.readUInt32LE(pos+42), name=bytes.toString('utf8',pos+46,pos+46+nameSize);
        pos+=46+nameSize+extra+comment;
        if(name!=='project.json') continue;
        if(flags&1 || local+30>bytes.length || bytes.readUInt32LE(local)!==0x04034b50 || uncompressed>128*1024*1024)
            throw Error('Unsupported or invalid project entry');
        const start=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28);
        if(start+size>bytes.length) throw Error('Truncated project entry');
        const packed=bytes.subarray(start,start+size);
        let json;
        if(method===0) json=packed;
        else if(method===8) json=zlib.inflateRawSync(packed,{maxOutputLength:128*1024*1024});
        else throw Error('Unsupported ZIP compression '+method);
        if(json.length!==uncompressed) throw Error('Invalid project size');
        return JSON.parse(json.toString('utf8'));
    }
    throw Error('project.json is absent from the archive');
}

async function runProject(project, options) {
    const runtime = makeScheduler(options);
    const compiled = new Function('rt','pr','options', compileProject(project,options));
    await compiled(runtime, primitives(), options);
}

async function cli(argv) {
    const fs = require('node:fs'), zlib = require('node:zlib');
    const {performance} = require('node:perf_hooks');
    let file, printList, fps=30, optimizeLoops=true;
    if(argv.includes('--version')) {console.log('Glaucus VM 0.2.0');return;}
    if(argv.includes('--help')||argv.includes('-h')) {
        console.log('Usage: node glaucus.cjs PROJECT.sb3 [--print-list NAME] [--fps 30] [--no-loop-optimization]');return;
    }
    for(let i=0;i<argv.length;i++){
        if(argv[i]==='--no-loop-optimization') optimizeLoops=false;
        else if(argv[i]==='--print-list' && i+1<argv.length) printList=argv[++i];
        else if(argv[i]==='--fps' && i+1<argv.length) fps=Number(argv[++i]);
        else if(!file && !argv[i].startsWith('--')) file=argv[i];
        else throw Error('Unrecognized or incomplete option '+argv[i]);
    }
    if(!file||!Number.isFinite(fps)||fps<=0||fps>1000) throw Error('Provide a project and a frame rate from >0 to 1000');
    await runProject(readProject(file,fs,zlib),{
        fps, printList, optimizeLoops, now:()=>performance.now(), sleep:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
        print:line=>console.log(line), say:value=>console.error(String(value))
    });
}

module.exports = { compileProject, runProject, readProject };

if (require.main === module) cli(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode=1; });
