import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {BENCHMARKS,CATEGORY_IDS} from './official/benchmarks.ts';
import {scoreRuntime,SCORE_VERSION} from './official/scoring.ts';

const root=fileURLToPath(new URL('.',import.meta.url));
const bytes=path=>readFileSync(join(root,path)), read=path=>JSON.parse(bytes(path));
const hash=path=>createHash('sha256').update(bytes(path)).digest('hex');
const report=read('results/head-to-head.json'),pub=read('results/official-latest.json');
const expected=read('reference-checksums.json');
const median=xs=>{const a=xs.slice().sort((p,q)=>p-q);return (a[(a.length-1)>>1]+a[a.length>>1])/2;};
// Independently derived from the two v0.3.0 release reports after relabeling the runtime.
// These checks cover every archived run, including the original measured source hashes.
assert.equal(hash('results/head-to-head.json'),'b47c5322d13a19faa03bed52044edd2972e3d40f441857fac117505ac0d4cc7e');
assert.equal(hash('results/input-version.json'),'bab42174d3b3cf42838b12867e42d5c104bd42ee0db335f1ae420fca7b4327c8');
assert.equal(hash('results/official-latest.json'),'8ae6f5f69024b7157a7d6f38fa0ca826d15ff4c3bc5227cd1b3e333a2712d27b');
assert.equal(pub.runtimes.length,19);
assert.equal(pub.timestamp,'2026-12-08T00:00:00.000Z');
assert.equal(report.complete,true);
assert.equal(report.setup.fps,30);
assert.equal(report.setup.score_version,SCORE_VERSION);
assert.equal(report.setup.xyo_mode,'hotspot');
assert.equal(report.setup.project_sha256,hash('performance.sb3'));
assert.equal(report.setup.scoring_sha256,hash('official/scoring.ts'));
assert.equal(report.setup.categories_sha256,hash('official/benchmarks.ts'));
assert.equal(report.setup.runtime_sha256,report.setup.runtime_sources['glaucus.cjs']);
// Verify the original sources for the archived run, including its versioned loop planner.
for(const file of ['loop-plans.cjs','marker-loops.cjs','fixed-point.cjs','native-warp.c']){
    const measured=file==='loop-plans.cjs'?'versions/0.3.0/'+file:file;
    assert.equal(hash(measured),report.setup.runtime_sources[file],file);
}
const labels=['glaucus','xyo'],n=report.setup.repetitions;
assert.equal(n,3);
assert.deepEqual(report.order.map(o=>o.label),Array.from({length:n},(_,i)=>i%2?labels.slice().reverse():labels).flat());
assert.equal(BENCHMARKS.length,47);
assert.equal(Object.keys(expected).length,39);
const rates={};
for(const l of labels){
    const attempts=report.runs[l];assert.equal(attempts.length,n);
    for(const run of attempts) {
        if(l==='glaucus')assert.ok(run.build.native && run.build.native_sites>0 && run.build.compile_ms>0);
        assert.equal(Object.keys(run.samples).length,BENCHMARKS.length);
        for(const b of BENCHMARKS){
            const s=run.samples[b.id];
            assert.ok(s && s.total_ms>0 && s.ops_per_ms>0 && s.best_ops_per_ms>0 && Number.isSafeInteger(s.ops)&&s.ops>0,b.id);
            // The Scratch project prints time and rates to three decimals.
            assert.ok(s.ops_per_ms+0.00051>=s.ops/(s.total_ms+0.00051) &&
                s.ops_per_ms-0.00051<=s.ops/(s.total_ms-0.00051),b.id+' rate');
            if(Object.hasOwn(expected,b.id)) assert.equal(s.checksum,expected[b.id],b.id);
            else assert.ok(Number.isSafeInteger(+s.checksum)&&+s.checksum>0,b.id);
        }
    }
    rates[l]=Object.fromEntries(BENCHMARKS.map(b=>[b.id,median(attempts.map(a=>a.samples[b.id].ops_per_ms))]));
    assert.deepEqual(scoreRuntime(rates[l]),report.scores[l],l);
}
const previous=read('results/input-version.json');
assert.ok(previous.complete);
assert.equal(previous.setup.optimizer_sha256,hash('versions/0.2.0/loop-plans.cjs'));
for(const field of ['node','affinity','fps','project_sha256','cpu'])assert.equal(previous.setup[field],report.setup[field]);
const inputRates=Object.fromEntries(BENCHMARKS.map(b=>[b.id,median(previous.runs.glaucus.map(a=>a.samples[b.id].ops_per_ms))]));
assert.deepEqual(scoreRuntime(inputRates),previous.scores.glaucus);
const results=BENCHMARKS.map(b=>{
    const contestants=pub.runtimes.filter(r=>Number.isFinite(r.benchmarks?.[b.id]?.median)).sort((a,c)=>c.benchmarks[b.id].median-a.benchmarks[b.id].median);
    assert.ok(contestants.length,b.id);
    assert.equal(new Set(contestants.map(r=>r.suiteHash)).size,1);
    const leader=contestants[0], threshold=leader.benchmarks[b.id].median;
    return {id:b.id,category:b.category,unit:b.unit,Glaucus:rates.glaucus[b.id],input_020:inputRates[b.id],xyo:rates.xyo[b.id],ratio_xyo:rates.glaucus[b.id]/rates.xyo[b.id],
        published_leader:leader.name,published_version:leader.version,published:threshold,ratio_published:rates.glaucus[b.id]/threshold,
        ...Object.fromEntries(labels.flatMap(l=>report.runs[l].map((a,i)=>[l+'_run_'+(i+1),a.samples[b.id].ops_per_ms]))),
        published_observations:leader.benchmarks[b.id].n,published_date:leader.timestamp,checksum:expected[b.id]??''};
});
const publicScores=pub.runtimes.map(r=>({name:r.name,score:scoreRuntime(Object.fromEntries(
    Object.entries(r.benchmarks||{}).map(([id,stats])=>[id,stats.median])))}));
const categories=CATEGORY_IDS.map(id=>{
    const leader=publicScores.filter(r=>r.score.categories[id].score!==null).sort((a,b)=>b.score.categories[id].score-a.score.categories[id].score)[0];
    const glaucus=report.scores.glaucus.categories[id].score;
    return {category:id,items:BENCHMARKS.filter(b=>b.category===id).length,glaucus,xyo:report.scores.xyo.categories[id].score,
        published_leader:leader.name,published:leader.score.categories[id].score,ratio_published:glaucus/leader.score.categories[id].score};
});
if(process.argv.includes('--write-csv'))writeFileSync(join(root,'results/categories.json'),JSON.stringify(categories,null,2)+'\n');
else assert.deepEqual(read('results/categories.json'),categories);
console.log('categories above the public leaders',categories.filter(c=>c.ratio_published>1).length+'/'+categories.length);
const cols=Object.keys(results[0]), cell=v=>'"'+String(v).replaceAll('"','""')+'"';
const csv=[cols.map(cell).join(','),...results.map(row=>cols.map(k=>cell(row[k])).join(','))].join('\r\n')+'\r\n';
if(process.argv.includes('--write-csv'))writeFileSync(join(root,'results/benchmarks.csv'),csv);
else assert.equal(bytes('results/benchmarks.csv').toString(),csv,'CSV differs from raw measurements');
for(const l of labels)console.log(l,report.scores[l].total.toFixed(3));
for(const [label,col] of [['xyo','ratio_xyo'],['published (cross-machine)','ratio_published']]){
    const ordered=results.slice().sort((a,b)=>a[col]-b[col]);
    console.log(label,ordered.filter(r=>r[col]>1).length+'/47','smallest',ordered[0].id,ordered[0][col].toFixed(4));
    for(const r of ordered.filter(x=>x[col]<=1))console.log('  ',r.id,r[col].toFixed(4));
}
