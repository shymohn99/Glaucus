#!/usr/bin/env node

'use strict';



// Glaucus VM, initial version. Build and execute headless Scratch 3 block graphs.

function primitives() {
    const day = 86400000;
    const epoch = new Date(2000, 0, 1);
    const offset = (epoch.getTimezoneOffset() - new Date().getTimezoneOffset()) * 60000;
    const days = () => (Date.now() - epoch.getTime() + offset) / day;
    const num = x => +x || 0;
    const truth = x => typeof x === 'string'
        ? x !== '' && x !== '0' && x.toLowerCase() !== 'false' : Boolean(x);
    function cmp(a, b) {
        if (a === b) return 0;
        if (typeof a === 'number' && typeof b === 'number' && !Number.isNaN(a + b)) return a < b ? -1 : 1;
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
    const angle = Math.PI / 180;
    function tan(degrees) {
        const d = mod(degrees, 360);
        if (d === 90) return Infinity;
        if (d === 270) return -Infinity;
        return Math.round(Math.tan(degrees * angle) * 1e10) / 1e10;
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
    function insert(a, x, v) {
        const i = index(x, a.length + 1);
        if (a.length < 200000 && i >= 0 && i <= a.length) a.splice(i, 0, v);
    }
    function del(a, x) {
        if (x === 'all') { a.length = 0; return; }
        const i = index(x, a.length);
        if (i >= 0 && i < a.length) a.splice(i, 1);
    }
    function find(a, v) {
        for (let i = 0; i < a.length; ++i) if (!cmp(a[i], v)) return i + 1;
        return 0;
    }
    function listText(a) {return a.join(a.every(x => typeof x === 'string' && x.length === 1) ? '' : ' ');}
    function random(a, b) {
        const x = num(a), y = num(b);
        const lo = Math.min(x, y), hi = Math.max(x, y);
        const integer = v => typeof v === 'string' ? !v.includes('.') : typeof v === 'boolean' || Number.isInteger(v);
        return integer(a) && integer(b) ? lo + Math.floor(Math.random() * (hi - lo + 1)) : lo + Math.random() * (hi - lo);
    }
    return {days, num, truth, cmp, mod, tan, index, get, set, insert, del, find, listText, random};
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
    function poll() { return (++ticks & 1023) === 0 && options.now() >= deadline; }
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
        stop:() => {stopped = true;}, isLive:() => current?.alive !== false,
        now:options.now, timer:() => (options.now()-timer)/1000, reset:() => {timer = options.now();}};
}

function compileProject(project) {
    const quote = JSON.stringify;
    const expr = (js, type = '?') => ({js, type});
    const numeric = x => x.type === 'n' ? x.js : `num(${x.js})`;
    const string = x => x.type === 's' ? x.js : `String(${x.js})`;
    const bool = x => x.type === 'b' ? x.js : `truth(${x.js})`;
    const literal = v => expr(quote(v), typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 's');
    const stage = project.targets.find(t => t.isStage);
    if (!stage) throw Error('No Scratch stage');
    const slotMap = table => new Map(Object.entries(table || {}).map(([id, entry], i) => [id,{i,name:entry[0],initial:entry[1]}]));
    const globals = slotMap(stage.variables), sharedLists = slotMap(stage.lists);
    const lines = ['"use strict";','const {num,truth,cmp,mod,tan,get,set,insert,del,find,listText,days,random}=pr;'];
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
        function storage(ref, lists=false) {
            const [name, raw] = ref, id = raw ?? name;
            const local = lists ? localLists : localVars, global = lists ? sharedLists : globals;
            let variable = local.get(id);
            if (variable) return lists ? `a.lists[${variable.i}]` : `a.slots[${variable.i}]`;
            variable = global.get(id);
            if (variable) return (lists ? 'l' : 'v') + variable.i;
            throw Error(`Unresolved ${lists?'list':'variable'} ${String(name)} in ${t.name}`);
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
        let args = [], warp = false;
        function value(x) {
            if (x == null) return literal('');
            if (Array.isArray(x)) {
                const [kind,raw,id]=x;
                if (kind===12) return expr(storage([raw,id]));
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
            case 'data_variable':return expr(storage(b.fields.VARIABLE));
            case 'data_listcontents':return expr(`listText(${list()})`,'s');
            case 'data_lengthoflist':return expr(`${list()}.length`,'n');
            case 'data_itemoflist':return expr(`get(${list()},${inp('INDEX').js})`);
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
                const native={abs:'abs',floor:'floor',ceiling:'ceil',sqrt:'sqrt',ln:'log',log:'log10','e ^':'exp'};
                if (Object.hasOwn(native,op)) return expr(`Math.${native[op]}(${x})`,'numeric');
                if (op==='10 ^') return expr(`(10**(${x}))`,'numeric');
                if (op==='sin'||op==='cos') return expr(`(Math.round(Math.${op}(${x}*(Math.PI/180))*1e10)/1e10)`,'numeric');
                if (op==='tan') return expr(`tan(${x})`,'numeric');
                if (['asin','acos','atan'].includes(op)) return expr(`(Math.${op}(${x})*(180/Math.PI))`,'numeric');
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
        const suspend = () => line(warp ? 'if(rt.poll()) yield;' : 'yield;');
        function stack(first) {
            const seen=new Set();
            for(let id=first;id;id=blocks[id].next) {
                if(seen.has(id)) throw Error('Cyclic next link');
                seen.add(id);
                const b=blocks[id];
                if(!b) throw Error(`Missing statement ${id}`);
                const raw=k=>b.inputs?.[k]?.[1], input=k=>value(raw(k)), js=k=>input(k).js;
                const body=raw('SUBSTACK'), condition=()=>bool(input('CONDITION'));
                const list=()=>storage(b.fields.LIST,true);
                const slot=()=>storage(b.fields.VARIABLE);
                switch(b.opcode) {
                case 'data_setvariableto':line(`${slot()}=${js('VALUE')};`);break;
                case 'data_changevariableby':line(`${slot()}=num(${slot()})+${numeric(input('VALUE'))};`);break;
                case 'data_addtolist':line(`rt.append(${list()},${js('ITEM')});`);break;
                case 'data_deletealloflist':line(`${list()}.length=0;`);break;
                case 'data_deleteoflist':line(`del(${list()},${js('INDEX')});`);break;
                case 'data_replaceitemoflist':line(`set(${list()},${js('INDEX')},${js('ITEM')});`);break;
                case 'data_insertatlist':line(`insert(${list()},${js('INDEX')},${js('ITEM')});`);break;
                case 'control_if':case 'control_if_else':
                    open(`if(${condition()})`);stack(body);close();
                    if(b.opcode==='control_if_else'){open('else');stack(raw('SUBSTACK2'));close();}break;
                case 'control_repeat':{
                    const count=`count${sequence++}`, ops=warp?changes(body):null;
                    line(`let ${count}=Math.round(${numeric(input('TIMES'))});`);
                    if(ops) {
                        const guards=[`${count}>0`,`${count}<=65536`];
                        for(const {dest,delta} of ops) guards.push(`Number.isSafeInteger(${dest})`,`Number.isSafeInteger(${dest}+${delta}*${count})`);
                        open(`if(${guards.join('&&')})`);
                        for(const {dest,delta} of ops) line(`${dest}+=${delta}*${count};`);
                        close();line('else');
                    }
                    open(`for(;${count}>0;--${count})`);stack(body);suspend();close();break;
                }
                case 'control_repeat_until':case 'control_while':case 'control_forever':{
                    const pred=b.opcode==='control_forever'?'true':b.opcode==='control_while'?condition():`!(${condition()})`;
                    open(`while(${pred})`);stack(body);suspend();close();break;
                }
                case 'control_for_each':{
                    const i=`i${sequence++}`;
                    open(`for(let ${i}=0;${i}<${numeric(input('VALUE'))};)`);line(`${slot()}=++${i};`);stack(body);suspend();close();break;
                }
                case 'control_wait_until':open(`while(!(${condition()}))`);line('yield;');close();break;
                case 'control_wait':{
                    const to=`until${sequence++}`;line(`const ${to}=rt.now()+Math.max(0,${numeric(input('DURATION'))})*1000;`);
                    line(`do { yield; } while(rt.now()<${to});`);break;
                }
                case 'control_create_clone_of':line(`rt.clone(a,${js('CLONE_OPTION')});`);break;
                case 'control_delete_this_clone':line('if(a.clone){rt.erase(a);return;}');break;
                case 'control_stop':{
                    const scope=b.fields.STOP_OPTION[0];
                    if(scope==='all') line('rt.stop();return;');
                    else if(scope==='this script') line('throw stoppedThread;');
                    else line('rt.stopOthers(a);');break;
                }
                case 'event_broadcast':line(`rt.send(${js('BROADCAST_INPUT')});`);break;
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
    const compiled = new Function('rt','pr','options', compileProject(project));
    await compiled(runtime, primitives(), options);
}

async function cli(argv) {
    const fs = require('node:fs'), zlib = require('node:zlib');
    const {performance} = require('node:perf_hooks');
    let file, printList, fps=30;
    if(argv.includes('--help')||argv.includes('-h')) {
        console.log('Usage: node glaucus.cjs PROJECT.sb3 [--print-list NAME] [--fps 30]');return;
    }
    for(let i=0;i<argv.length;i++){
        if(argv[i]==='--print-list' && i+1<argv.length) printList=argv[++i];
        else if(argv[i]==='--fps' && i+1<argv.length) fps=Number(argv[++i]);
        else if(!file && !argv[i].startsWith('--')) file=argv[i];
        else throw Error('Unrecognized or incomplete option '+argv[i]);
    }
    if(!file||!Number.isFinite(fps)||fps<=0||fps>1000) throw Error('Provide a project and a frame rate from >0 to 1000');
    await runProject(readProject(file,fs,zlib),{
        fps, printList, now:()=>performance.now(), sleep:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
        print:line=>console.log(line), say:value=>console.error(String(value))
    });
}

module.exports = { compileProject, runProject, readProject };

if (require.main === module) cli(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode=1; });

