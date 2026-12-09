"""Generate fixed-work event streams and verify the final observed value independently."""
import json,sys,zipfile
from pathlib import Path
from copy import deepcopy
path=Path(__file__).resolve().parent
template=Path(sys.argv[1]) if len(sys.argv)>1 else path.parents[2]/'performance.sb3'
with zipfile.ZipFile(template) as z:
 base=json.loads(z.read('project.json')); assets={n:z.read(n) for n in z.namelist() if n!='project.json'}
class B:
 def __init__(self):self.blocks={}
 def block(self,op,inp=None,fields=None,**kw):
  b={'opcode':op,'next':None,'parent':None,'inputs':inp or {},'fields':fields or {},'shadow':False,'topLevel':False,**kw};k='b'+str(len(self.blocks));self.blocks[k]=b
  for l,x,*rest in b['inputs'].values():
   if isinstance(x,str):self.blocks[x]['parent']=k
  return k
 def chain(self,*seq):
  for a,b in zip(seq,seq[1:]):self.blocks[a]['next']=b;self.blocks[b]['parent']=a
  return seq[0]
 def var(self,n):return [3,[12,n,n],[4,'0']]
 def num(self,n):return [1,[4,str(n)]]
 def lit(self,n):return [1,[10,n]]
 def math(self,o,a,b):return [2,self.block('operator_'+o,{'NUM1':a,'NUM2':b})]
 def assign(self,n,x):return self.block('data_setvariableto',{'VALUE':x},{'VARIABLE':[n,n]})
 def add(self,n,x):return self.block('data_changevariableby',{'VALUE':x},{'VARIABLE':[n,n]})
 def emit(self,n):return self.block('data_addtolist',{'ITEM':self.var(n)},{'LIST':['output','output']})
 def repeat(self,n,*body):return self.block('control_repeat',{'TIMES':self.num(n),'SUBSTACK':[2,self.chain(*body)]})
 def send(self,which,wait=True):
  tag=which[1][0]
  if tag==10:
   name=which[1][1];which=[1,[11,name,'channel' if name.endswith('update') else 'extra']]
  elif tag==12:
   which=[3,which[1],[11,'Simulation: phase update','channel']]
  return self.block('event_broadcastandwait' if wait else 'event_broadcast',{'BROADCAST_INPUT':which})
 def hat(self,name):return self.block('event_whenbroadcastreceived',fields={'BROADCAST_OPTION':[name,'channel' if name.endswith('update') else 'extra']},topLevel=True,x=0,y=0)
def write(label,rounds,count,variant):
 p=deepcopy(base);target=p['targets'][0];p['targets']=[target];p['monitors']=[];b=B();target['variables']={n:[n,0] for n in ['stamp','value','route']};target['lists']={'output':['output',[]]};target['broadcasts']={'channel':'Simulation: phase update','extra':'Simulation: checkpoint'};target['blocks']=b.blocks
 pulse='Simulation: phase update'; check='Simulation: checkpoint';route=b.var('route') if variant=='dynamic' else b.lit(pulse); flags=b.block('event_whenflagclicked',topLevel=True,x=0,y=0)
 if variant=='burst':
  # Emit a burst before yielding. The receiver observes the final payload stamp once per burst.
  mut={'tagName':'mutation','children':[],'proccode':'produce','argumentids':'[]','warp':'true'}
  proto=b.block('procedures_prototype',mutation={**mut,'argumentnames':'[]','argumentdefaults':'[]'},shadow=True);define=b.block('procedures_definition',{'custom_block':[1,proto]},topLevel=True)
  burst=b.repeat(16,b.add('stamp',b.num(1)),b.send(b.lit(pulse),False));b.chain(define,burst)
  step=[b.block('procedures_call',mutation=mut),b.send(b.lit(check))]
 else:step=[b.add('stamp',b.num(1)),b.send(route),b.send(b.lit(check))]
 b.chain(flags,b.assign('route',b.lit(pulse)),b.repeat(rounds,*step),b.emit('stamp'),b.emit('value'))
 for i in range(count):
  # Each distinct script alters shared state; changing the dispatch order changes the checksum.
  rhs=b.math('mod',b.math('add',b.math('multiply',b.var('value'),b.num(31)),b.math('add',b.var('stamp'),b.num(i+1))),b.num(65521)); b.chain(b.hat(pulse),b.assign('value',rhs))
 b.chain(b.hat(check),b.add('value',b.num(7)));v=0
 for s in range(1,rounds+1):
  stamp=s*(16 if variant=='burst' else 1)
  for i in range(count):v=(v*31+stamp+i+1)%65521
  v+=7
 f=path/(label+'.sb3');
 with zipfile.ZipFile(f,'w',compression=zipfile.ZIP_DEFLATED) as z:
  z.writestr('project.json',json.dumps(p));
  for k,d in assets.items():z.writestr(k,d)
 return [str(stamp),str(v)]
cases={n:write(n,r,c,v) for n,r,c,v in [('single',450000,1,'fixed'),('dynamic',450000,1,'dynamic'),('multi',60000,24,'fixed'),('burst',40000,5,'burst')]};(path/'checks.json').write_text(json.dumps(cases,indent=2)+'\n');print(cases)
