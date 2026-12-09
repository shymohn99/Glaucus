import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpus, platform, arch } from 'node:os';
import { BENCHMARKS } from './official/benchmarks.ts';
import { scoreRuntime, SCORE_VERSION } from './official/scoring.ts';

const root=dirname(fileURLToPath(import.meta.url));
const suite=join(root,'performance.sb3');
const checks=JSON.parse(readFileSync(join(root,'reference-checksums.json'),'utf8'));
const args=process.argv.slice(2);
let runs=3, xyo, xyoMode='hotspot', history=false, out;
for(let i=0;i<args.length;i++) {
    if(args[i]==='--runs' && i+1<args.length) runs=Number(args[++i]);
    else if(args[i]==='--out' && i+1<args.length) out=resolve(args[++i]);
    else if(args[i]==='--xyo-mode' && i+1<args.length) xyoMode=args[++i];
    else if(args[i]==='--history') history=true;
    else if(args[i]==='--xyo' && i+1<args.length) xyo=resolve(args[++i]);
    else throw Error('Usage: node compare.mjs [--runs 3] [--out results.json] [--history] [--xyo /path/to/xyo] [--xyo-mode hotspot|default]');
}
if(!Number.isInteger(runs)||runs<1) throw Error('runs must be a positive integer');
if(!['hotspot','default'].includes(xyoMode)) throw Error('xyo-mode must be hotspot or default');
const xyoEnvironment=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('XYO_')));
if(xyoMode==='hotspot') xyoEnvironment.XYO_JIT_MODE='hotspot';
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const median=xs=>{
    const values=xs.slice().sort((a,b)=>a-b), i=Math.floor(values.length/2);
    return values.length%2?values[i]:(values[i-1]+values[i])/2;
};
const runtimes={glaucus:'glaucus.cjs',initial:'versions/initial.cjs',indexed:'versions/indexed.cjs'};
function measure(label){
    const isXyo=label==='xyo';
    const command=isXyo?xyo:process.execPath;
    const parameters=isXyo?['run',suite]:[join(root,runtimes[label]),suite,...(label==='glaucus'?['--diagnostics']:[])];
    const start=performance.now();
    const result=spawnSync(command,[...parameters,'--print-list','output','--fps','30'],{
        encoding:'utf8',timeout:600000,maxBuffer:8*1024*1024,
        cwd:isXyo?dirname(xyo):root,
        env:isXyo?xyoEnvironment:process.env
    });
    if(result.error||result.status!==0) throw Error(label+' failed: '+(result.error?.message||result.stderr||result.signal));
    const lines=result.stdout.trim().split(/\r?\n/);
    if(lines.at(-1)!=='DONE') throw Error(label+' did not finish');
    const samples={};
    for(const line of lines) {
        const p=line.split(' | ');
        if(p.length!==6||p[0]==='id') continue;
        const [id,ms,ops,rate,peak,checksum]=p;
        if(Object.hasOwn(samples,id)||![ms,ops,rate,peak].every(v=>Number.isFinite(+v)&&+v>0)) throw Error('Invalid result for '+id);
        if(Object.hasOwn(checks,id)&&checksum!==checks[id]) throw Error('Incorrect checksum for '+id+': '+checksum+', expected '+checks[id]);
        samples[id]={total_ms:+ms,ops:+ops,ops_per_ms:+rate,best_ops_per_ms:+peak,checksum};
    }
    if(Object.keys(samples).length!==BENCHMARKS.length||BENCHMARKS.some(b=>!Object.hasOwn(samples,b.id))) throw Error('Incomplete benchmark coverage');
    const info=label==='glaucus'?JSON.parse(result.stderr.match(/^Glaucus build (.+)$/m)?.[1]??'null'):null;
    if(label==='glaucus'&&!info)throw Error('Missing compiler diagnostics.');
    return {...(info?{build:info}:{}),seconds:(performance.now()-start)/1000,samples};
}
const labels=['glaucus',...(history?['initial','indexed']:[]),...(xyo?['xyo']:[])];
const affinity=platform()==='linux'?readFileSync('/proc/self/status','utf8').match(/^Cpus_allowed_list:\s*(.+)$/m)?.[1]:null;
const setup={
    score_kind:'Performance suite only, no real-project replays',score_version:SCORE_VERSION,
    platform:platform(),arch:arch(),cpu:cpus()[0]?.model,node:process.version,affinity:affinity??null,fps:30,
    project_sha256:hash(suite),runtime_sha256:hash(join(root,'glaucus.cjs')),
    runtime_sources:Object.fromEntries(['glaucus.cjs','loop-plans.cjs','marker-loops.cjs','fixed-point.cjs','native-plan.cjs','native-warp.c'].map(p=>[p,hash(join(root,p))])),
    scoring_sha256:hash(join(root,'official','scoring.ts')),categories_sha256:hash(join(root,'official','benchmarks.ts')),
    compiler:spawnSync('cc',['--version'],{encoding:'utf8'}).stdout?.split('\n')[0]??null,
    xyo_sha256:xyo?hash(xyo):null,xyo_mode:xyo?xyoMode:null,labels,repetitions:runs
};
let report={setup,runs:Object.fromEntries(labels.map(label=>[label,[]])),order:[],complete:false};
if(out && existsSync(out)) {
    report=JSON.parse(readFileSync(out,'utf8'));
    if(JSON.stringify(report.setup)!==JSON.stringify(setup)) throw Error('Existing results use a different build or measurement environment.');
}
function writeReport() {
    if(!out) return;
    const temporary=out+'.'+process.pid+'.tmp';
    writeFileSync(temporary,JSON.stringify(report,null,2)+'\n');
    renameSync(temporary,out);
}
for(let round=0;round<runs;round++){
    const order=labels.slice();
    if(round%2) order.reverse();
    for(const label of order) {
        if(report.runs[label].length>round) continue;
        if(report.runs[label].length!==round) throw Error('Invalid checkpoint for '+label);
        console.error(label+' '+(round+1)+'/'+runs);
        const result=measure(label);
        report.runs[label].push(result);
        report.order.push({label,round:round+1,finished_at:new Date().toISOString()});
        writeReport();
    }
}
report.scores={};
for(const [label,attempts] of Object.entries(report.runs)){
    const rates=Object.fromEntries(BENCHMARKS.map(b=>[b.id,median(attempts.map(r=>r.samples[b.id].ops_per_ms))]));
    report.scores[label]=scoreRuntime(rates,'default');
}
report.complete=true;
writeReport();
if(!out) console.log(JSON.stringify(report,null,2));
else console.error('Complete '+out);
