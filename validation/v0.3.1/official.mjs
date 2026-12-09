/** Run with taskset -c CPU node official.mjs BASE CANDIDATE OUTPUT.
 * Both checkouts provide the same performance project. All measurements use
 * the base project, reference checksums, workload registry and v3 scoring code.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync, existsSync, renameSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cpus, release} from 'node:os';
const [baseArg,candidateArg,outArg]=process.argv.slice(2);
if(!outArg) throw Error('Usage: taskset -c CPU node official.mjs BASE CANDIDATE NEW_OUTPUT_DIR');
const base=resolve(baseArg), candidate=resolve(candidateArg), out=resolve(outArg);
if(existsSync(out)) throw Error('Output directory already exists. Choose a new one.');
mkdirSync(out,{recursive:true});
const checkouts={base,candidate};
const sourceFiles=['glaucus.cjs','fixed-point.cjs','loop-plans.cjs','marker-loops.cjs','native-plan.cjs','native-warp.c'];
const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
const {BENCHMARKS}=await import(pathToFileURL(join(base,'official/benchmarks.ts')));
const {scoreRuntime,SCORE_VERSION}=await import(pathToFileURL(join(base,'official/scoring.ts')));
const project=join(base,'performance.sb3'), reference=JSON.parse(readFileSync(join(base,'reference-checksums.json')));
assert.equal(sha(project),'ddcfe6206eeee6bc94149ef37c7f1fe7573964e41ce086c55004328748f8de32');
assert.equal(Object.keys(reference).length,39);
assert.equal(BENCHMARKS.length,47);
assert.equal(SCORE_VERSION,3);
const snapshot=path=>Object.fromEntries(sourceFiles.map(name=>[name,sha(join(path,name))]));
const median=values=>{const a=values.toSorted((l,r)=>l-r);return (a[(a.length-1)>>1]+a[a.length>>1])/2;};
const rateMap=r=>Object.fromEntries(Object.entries(r.samples).map(([k,row])=>[k,row.rate]));
const commands={};
for(const [label,path] of Object.entries(checkouts))commands[label]=[join(path,'glaucus.cjs'),project,'--fps','30','--print-list','output','--diagnostics'];
const orders=[['base','candidate'],['candidate','base'],['candidate','base'],['base','candidate']];
const report={started:new Date().toISOString(),complete:false,settings:{orders,source_sha256:Object.fromEntries(Object.entries(checkouts).map(([label,p])=>[label,snapshot(p)])),sb3_sha256:sha(project),score_sha256:sha(join(base,'official/scoring.ts')),registry_sha256:sha(join(base,'official/benchmarks.ts')),score_version:SCORE_VERSION,cpu:cpus()[0].model,node:process.version,os:release(),cc:spawnSync('cc',['--version'],{encoding:'utf8'}).stdout.split('\n')[0],affinity:readFileSync('/proc/self/status','utf8').match(/^Cpus_allowed_list:\s*(.*)$/m)?.[1],fps:30},runs:[]};
function persist(){const tmp=join(out,'runs.tmp');writeFileSync(tmp,JSON.stringify(report,null,2)+'\n');renameSync(tmp,join(out,'runs.json'));}
persist();
for(const [i,order] of orders.entries())for(const label of order){
  const started=new Date().toISOString(),time=performance.now();
  console.log(started,'begin',i+1,label);
  assert.deepEqual(snapshot(checkouts[label]),report.settings.source_sha256[label], 'Runtime changed during the trial');
  const run=spawnSync(process.execPath,commands[label],{cwd:checkouts[label],encoding:'utf8',timeout:240000,maxBuffer:8*1024*1024});
  const wall=(performance.now()-time)/1000;
  if(run.error)throw run.error;
  const prefix=join(out,`round-${i+1}-${label}`);
  writeFileSync(prefix+'.stdout',run.stdout);writeFileSync(prefix+'.stderr',run.stderr);assert.equal(run.status,0,run.stderr);
  const lines=run.stdout.trimEnd().split(/\r?\n/);assert.equal(lines.at(-1),'DONE');
  const samples={};
  for(const line of lines){const fields=line.split(' | ');if(fields.length!==6||fields[0]==='id')continue;
    const [id,ms,ops,rate,peak,checksum]=fields;assert.ok(!Object.hasOwn(samples,id));const row={ms:+ms,ops:+ops,rate:+rate,peak:+peak,checksum};
    assert.ok([row.ms,row.ops,row.rate,row.peak].every(x=>Number.isFinite(x)&&x>0),line);
    assert.ok(row.ops/(row.ms+.00051)-.00051<=row.rate&&row.rate<=row.ops/(row.ms-.00051)+.00051,line);
    if(Object.hasOwn(reference,id))assert.equal(checksum,reference[id],id);else assert.ok(Number.isSafeInteger(+checksum)&&+checksum>0,id);
    samples[id]=row;
  }
  assert.deepEqual(Object.keys(samples).sort(),BENCHMARKS.map(x=>x.id).sort());
  const diagnostics=JSON.parse(run.stderr.match(/^Glaucus build (.+)$/m)[1]);
  const result={round:i+1,label,started,finished:new Date().toISOString(),wall_seconds:wall,diagnostics,fixed_checks:39,samples};
  result.score=scoreRuntime(rateMap(result),'default');report.runs.push(result);persist();console.log('finished',i+1,label,result.score.total,wall);
}
const rates={},scores={},wall={},rows=[];
for(const label of Object.keys(checkouts)){
  const rr=report.runs.filter(r=>r.label===label);rates[label]=Object.fromEntries(BENCHMARKS.map(b=>[b.id,median(rr.map(r=>r.samples[b.id].rate))]));scores[label]=scoreRuntime(rates[label],'default');wall[label]=median(rr.map(r=>r.wall_seconds));
}
for(const b of BENCHMARKS){const vals=Object.fromEntries(Object.keys(checkouts).map(l=>[l,report.runs.filter(r=>r.label===l).map(r=>r.samples[b.id].rate)]));rows.push({id:b.id,category:b.category,unit:b.unit,base:rates.base[b.id],candidate:rates.candidate[b.id],ratio:rates.candidate[b.id]/rates.base[b.id],faster_pairs:vals.base.filter((z,i)=>vals.candidate[i]>z).length,base_range:[Math.min(...vals.base),Math.max(...vals.base)],candidate_range:[Math.min(...vals.candidate),Math.max(...vals.candidate)]});}
report.summary={scores,score_ratio:scores.candidate.total/scores.base.total,wall_seconds:wall,higher:rows.filter(r=>r.ratio>1).length,pair_score_ratios:orders.map((_,i)=>{const r=report.runs.filter(x=>x.round===i+1);return r.find(x=>x.label==='candidate').score.total/r.find(x=>x.label==='base').score.total;}),rows};
report.finished=new Date().toISOString();report.complete=true;persist();
const hdr=['id','category','unit','base','candidate','ratio','faster_pairs','base_min','base_max','candidate_min','candidate_max'];
writeFileSync(join(out,'benchmarks.csv'),[hdr,...rows.map(r=>[r.id,r.category,r.unit,r.base,r.candidate,r.ratio,r.faster_pairs,...r.base_range,...r.candidate_range])].map(r=>r.join(',')).join('\n')+'\n');
console.log('summary',report.summary.score_ratio,report.summary.higher+'/47');
