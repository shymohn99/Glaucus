"""Paired end-to-end timings on one allowed CPU, comparing both versions against the same oracle."""
import argparse,json,os,random,statistics,subprocess,time
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('baseline',type=Path);p.add_argument('candidate',type=Path);p.add_argument('output',type=Path);p.add_argument('--cpu',type=int,default=5);p.add_argument('--rounds',type=int,default=8);a=p.parse_args();base=Path(__file__).resolve().parent; refs=json.loads((base/'checks.json').read_text());os.sched_setaffinity(0,{a.cpu});data={n:[] for n in refs};rng=random.Random(8841);cases=list(refs)
for i in range(a.rounds):
 rng.shuffle(cases)
 for j,n in enumerate(cases):
  order=['baseline','candidate'] if (i+list(refs).index(n))%2==0 else ['candidate','baseline'];trial={'order':order}
  for l in order:
   start=time.perf_counter();r=subprocess.run(['node',str(getattr(a,l).resolve()),str(base/(n+'.sb3')),'--fps','30','--print-list','output'],capture_output=True,text=True,timeout=30,check=True);trial[l]=(time.perf_counter()-start)*1000;assert r.stdout.splitlines()==refs[n],(n,r.stdout,refs[n]);
  data[n].append(trial)
 result={n:{'raw':rs,'baseline':statistics.median(x['baseline'] for x in rs),'candidate':statistics.median(x['candidate'] for x in rs)} for n,rs in data.items()};a.output.write_text(json.dumps(result,indent=2)+'\n');print(i+1,[(n,round(v['baseline']/v['candidate'],3)) for n,v in result.items()],flush=True)
