import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { BENCHMARKS } from '../../official/benchmarks.ts';
import { scoreRuntime } from '../../official/scoring.ts';

const directory=fileURLToPath(new URL('.',import.meta.url));
const root=resolve(directory,'../..');
const read=file=>JSON.parse(readFileSync(join(directory,file),'utf8'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fileHash=file=>hash(readFileSync(file));
const outputHash=lines=>hash(lines.join('\n')+'\n');
const median=values=>{
    const sorted=values.toSorted((a,b)=>a-b);
    return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
function verifySources(sources) {
    for(const [file,expected] of Object.entries(sources)) assert.equal(fileHash(join(root,file)),expected,file);
}

const official=read('scratchbench/runs.json');
assert.equal(official.complete,true);
assert.equal(official.runs.length,8);
verifySources(official.settings.source_sha256.candidate);
assert.equal(official.settings.sb3_sha256,fileHash(join(root,'performance.sb3')));
const reference=JSON.parse(readFileSync(join(root,'reference-checksums.json'),'utf8'));
for(const run of official.runs) {
    assert.equal(Object.keys(run.samples).length,47);
    for(const [id,expected] of Object.entries(reference)) assert.equal(run.samples[id].checksum,expected,id);
    assert.deepEqual(scoreRuntime(Object.fromEntries(BENCHMARKS.map(({id})=>[id,run.samples[id].rate]))),run.score);
}
for(const label of ['base','candidate']) {
    const runs=official.runs.filter(row=>row.label===label);
    assert.equal(runs.length,4);
    const medians=Object.fromEntries(BENCHMARKS.map(({id})=>[id,median(runs.map(row=>row.samples[id].rate))]));
    assert.deepEqual(scoreRuntime(medians),official.summary.scores[label]);
}

const procedures=read('procedures/results/paired.json');
verifySources(procedures.config.runtime_file_sha256.candidate);
assert.equal(procedures.source_hashes_unchanged,true);
for(const [name,application] of Object.entries(procedures.cases)) {
    assert.equal(fileHash(join(directory,'procedures/inputs',name+'.sb3')),application.sha256);
    for(const comparison of Object.values(application.comparisons)) {
        assert.equal(comparison.pairs.length,6);
        for(const pair of comparison.pairs) {
            assert.equal(pair.all_outputs_match_reference,true);
            for(const digest of Object.values(pair.output_sha256)) assert.equal(digest,outputHash(application.expected));
        }
        for(const [label,value] of Object.entries(comparison.median_ms)) {
            assert.equal(median(comparison.pairs.map(pair=>pair.wall_ms[label])),value);
        }
    }
}

const searches=read('data-search/final-comparison.json');
verifySources(searches.source_sha256.candidate);
assert.equal(searches.complete,true);
assert.equal(searches.runs.length,54);
for(const [name,application] of Object.entries(searches.cases)) {
    assert.equal(fileHash(join(directory,'data-search/final-inputs',name+'.sb3')),application.sha256);
    const rows=searches.runs.filter(run=>run.case===name);
    for(const row of rows) assert.deepEqual(row.output,application.expected);
    for(const label of ['base','candidate','xyo']) {
        const selected=rows.filter(run=>run.runtime===label);
        assert.equal(selected.length,6);
        assert.equal(median(selected.map(run=>run.elapsed_ms)),searches.summary[name].median_ms[label]);
    }
}

for(const [file,inputs] of [['results.json','inputs'],['direct-results.json','direct-inputs']]) {
    const report=read('scheduler/'+file);
    assert.equal(report.complete,true);
    verifySources(report.sources_sha256.candidate);
    for(const [name,application] of Object.entries(report.cases)) {
        assert.equal(fileHash(join(directory,'scheduler',inputs,name+'.sb3')),application.project_sha256);
        for(const row of report.runs.filter(run=>run.case===name)) {
            assert.equal(row.output_matches,true);
            assert.deepEqual(row.output,application.expected_output);
        }
        for(const [metric,medians] of Object.entries(report.summary[name].median_ms)) {
            for(const [label,value] of Object.entries(medians)) {
                const rows=report.runs.filter(run=>run.case===name && run.engine===label);
                assert.equal(rows.length,4);
                assert.equal(median(rows.map(row=>row[metric])),value);
            }
        }
    }
}

const particles=read('particles/particles-pairs.json');
assert.equal(particles.complete,true);
verifySources(particles.source_sha256.candidate);
assert.equal(particles.rounds.length,8);
assert.equal(fileHash(join(directory,'particles/particles.sb3')),particles.project.sha256);
for(const label of ['base','candidate']) {
    for(const round of particles.rounds) assert.equal(round.output_matches[label],true);
    assert.equal(median(particles.rounds.map(round=>round.wall_ms[label])),particles.median_ms[label]);
}
const particleReference=read('particles/reference-results.json');
verifySources(particleReference.runtime_file_sha256.candidate);
for(const [name,application] of Object.entries(particleReference.cases)) {
    assert.equal(fileHash(join(directory,'particles',name+'.sb3')),application.input_sha256);
}

const controls=read('regressions/trials.json');
assert.equal(controls.complete,true);
assert.equal(controls.source_sha256.candidate,fileHash(join(root,'glaucus.cjs')));
assert.equal(controls.runs.length,32);
for(const row of controls.runs) {
    assert.equal(row.output_matches,true);
    assert.equal(row.output_sha256,outputHash(controls.cases[row.case].expected));
}
for(const [name,summary] of Object.entries(controls.summary)) {
    for(const label of ['base','candidate']) {
        const rows=controls.runs.filter(row=>row.case===name && row.label===label);
        assert.equal(rows.length,4);
        assert.equal(median(rows.map(row=>row.wall_ms)),summary.median_ms[label]);
    }
}
console.log('Verified development source hashes, complete application outputs, pair medians and ScratchBench scores.');
