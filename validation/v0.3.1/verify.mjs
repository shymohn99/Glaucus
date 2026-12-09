import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { BENCHMARKS } from '../../official/benchmarks.ts';
import { scoreRuntime, SCORE_VERSION } from '../../official/scoring.ts';

const directory=fileURLToPath(new URL('.',import.meta.url));
const root=resolve(directory,'../..');
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const hash=path=>digest(readFileSync(path));
const median=values=>{
    const sorted=values.toSorted((a,b)=>a-b);
    return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
const source=hash(join(root,'glaucus.cjs'));
const report=read(join(directory,'scratchbench/runs.json'));
const expected=read(join(root,'reference-checksums.json'));

assert.equal(report.complete,true);
assert.equal(report.settings.score_version,SCORE_VERSION);
assert.equal(report.settings.sb3_sha256,hash(join(root,'performance.sb3')));
assert.equal(report.settings.score_sha256,hash(join(root,'official/scoring.ts')));
assert.equal(report.settings.registry_sha256,hash(join(root,'official/benchmarks.ts')));
for(const [file,sha] of Object.entries(report.settings.source_sha256.candidate)) {
    assert.equal(hash(join(root,file)),sha,file);
}
assert.equal(report.runs.length,8);
for(const run of report.runs) {
    assert.equal(Object.keys(run.samples).length,47);
    for(const [id,checksum] of Object.entries(expected)) assert.equal(run.samples[id].checksum,checksum);
    const rates=Object.fromEntries(BENCHMARKS.map(({id})=>[id,run.samples[id].rate]));
    assert.deepEqual(scoreRuntime(rates),run.score);
}
for(const label of ['base','candidate']) {
    const runs=report.runs.filter(run=>run.label===label);
    assert.equal(runs.length,4);
    const rates=Object.fromEntries(BENCHMARKS.map(({id})=>[id,median(runs.map(run=>run.samples[id].rate))]));
    assert.deepEqual(scoreRuntime(rates),report.summary.scores[label]);
    assert.equal(median(runs.map(run=>run.wall_seconds)),report.summary.wall_seconds[label]);
}

const fixed=read(join(directory,'fixed-work/trials.json'));
assert.equal(fixed.complete,true);
assert.equal(fixed.source_sha256.candidate,source);
assert.equal(fixed.runs.length,72);
for(const [name,description] of Object.entries(fixed.cases)) {
    const location=['inventory','events'].includes(name)?'fixed-work':'inputs';
    assert.equal(hash(join(directory,location,name+'.sb3')),description.sha256);
    const output=digest(description.expected.join('\n')+'\n');
    for(const label of ['base','candidate','xyo']) {
        const rows=fixed.runs.filter(row=>row.case===name && row.label===label);
        assert.equal(rows.length,6);
        for(const row of rows) {
            assert.equal(row.output_matches,true);
            assert.equal(row.output_sha256,output);
        }
        assert.equal(median(rows.map(row=>row.wall_ms)),fixed.summary[name].median_ms[label]);
    }
}

const compiler=read(join(directory,'compiler/results/three-engine-comparison.json'));
assert.equal(compiler.engine_sha256.glaucus,source);
for(const description of Object.values(compiler.cases)) {
    assert.equal(hash(join(directory,'compiler/inputs',description.file)),description.sha256);
    assert.equal(description.samples.length,6);
    for(const row of description.samples) assert.equal(row.all_outputs_match_reference,true);
    for(const label of ['glaucus','previous','xyo']) {
        assert.equal(median(description.samples.map(row=>row.wall_ms[label])),description.medians_ms[label]);
    }
}
for(const group of ['clones','scheduler']) {
    const cases=read(join(directory,group,'combined.json'));
    for(const description of Object.values(cases)) {
        assert.equal(description.raw.length,8);
        for(const label of ['baseline','candidate']) {
            assert.equal(median(description.raw.map(row=>row[label])),description[label]);
        }
    }
}
for(const mode of ['hotspot','default']) {
    const direct=read(join(directory,'xyo',mode+'.json'));
    assert.equal(direct.complete,true);
    assert.equal(direct.setup.runtime_sha256,source);
    assert.equal(direct.setup.xyo_mode,mode);
    for(const [label,runs] of Object.entries(direct.runs)) {
        assert.equal(runs.length,2);
        for(const run of runs) {
            assert.equal(Object.keys(run.samples).length,47);
            for(const [id,checksum] of Object.entries(expected)) assert.equal(run.samples[id].checksum,checksum);
        }
        const rates=Object.fromEntries(BENCHMARKS.map(({id})=>[id,median(runs.map(run=>run.samples[id].ops_per_ms))]));
        assert.deepEqual(scoreRuntime(rates),direct.scores[label]);
    }
}
const smoke=read(join(directory,'registry-smoke.json'));
assert.equal(smoke.registry.patch_sha256,hash(join(root,'registration.patch')));
assert.equal(smoke.parsed_benchmarks,47);
assert.equal(smoke.fixed_checksums_matched,39);
console.log('Verified v0.3.1 source hashes, paired ScratchBench scores and fixed-work measurements.');
