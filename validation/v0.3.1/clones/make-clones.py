"""Generate stateful particle populations with two lifetime patterns."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import zipfile

class Blocks:
    def __init__(self):
        self.blocks = {}

    def block(self, opcode, inputs=None, fields=None, **props):
        key = 'b' + str(len(self.blocks))
        block = dict(opcode=opcode, inputs=inputs or {}, fields=fields or {}, next=None,
                     parent=None, shadow=False, topLevel=False)
        self.blocks[key] = block
        block.update(props)
        for wrapper in block['inputs'].values():
            child = wrapper[1]
            if isinstance(child, str):
                self.blocks[child]['parent'] = key
        return key

    def stack(self, *keys):
        for parent,child in zip(keys,keys[1:]):
            self.blocks[parent]['next'] = child
            self.blocks[child]['parent'] = parent
        return keys[0]

    def op(self, code, x, y, prefix='NUM'):
        return [2,self.block('operator_'+code,{prefix+'1':x,prefix+'2':y})]

    def put(self,name,value):
        return self.block('data_setvariableto',{'VALUE':value},{'VARIABLE':[name,name]})

    def add(self,name,value):
        return self.block('data_changevariableby',{'VALUE':value},{'VARIABLE':[name,name]})

    def repeat(self,n,*steps):
        return self.block('control_repeat',{'TIMES':lit(n),'SUBSTACK':[2,self.stack(*steps)]})

    def top(self,op,fields=None):
        return self.block(op,fields=fields,topLevel=True,x=80,y=60)

    def emit(self,name):
        return self.block('data_addtolist',{'ITEM':var(name)},{'LIST':['output','output']})

def lit(n): return [1,[4,str(n)]]
def var(k): return [3,[12,k,k],[4,'0']]

def write(base,assets,folder,mode,epochs):
    stage,actor=deepcopy(base['targets'][:2]);stage['blocks']={};actor['name']='Particle'
    for k,t in enumerate((stage,actor)):
        t['variables']={};t['lists']={};t['broadcasts']={};t['comments']={};t['layerOrder']=k
    globals=['issued','births','retired','sum','energy']
    local=['active','id','position','velocity']
    stage['variables']={k:[k,0]for k in globals};stage['lists']={'output':['output',[]]}
    actor['variables']={k:[k,0]for k in local}
    phases=('advance','collect')
    if mode=='phases':stage['broadcasts']={k:k for k in phases}
    sg,sp=Blocks(),Blocks();stage['blocks']=sg.blocks;actor['blocks']=sp.blocks
    # Spawn a bounded group. The Scratch scheduler runs clone initialization after this warp returns.
    m=dict(tagName='mutation',children=[],proccode='seed cloud',argumentids='[]',warp='true')
    proto=sg.block('procedures_prototype',mutation={**m,'argumentnames':'[]','argumentdefaults':'[]'},shadow=True)
    definition=sg.block('procedures_definition',{'custom_block':[1,proto]},topLevel=True,x=170,y=20)
    menu=sg.block('control_create_clone_of_menu',fields={'CLONE_OPTION':['Particle',None]},shadow=True)
    birth=sg.block('control_create_clone_of',{'CLONE_OPTION':[1,menu]})
    sg.stack(definition,sg.repeat(32,birth),sg.add('issued',lit(32)))
    def wait(varname):
        ready=sg.op('equals',var(varname),var('issued'),'OPERAND')
        return sg.block('control_wait_until',{'CONDITION':ready})
    def broadcast(name):
        return sg.block('event_broadcastandwait',{'BROADCAST_INPUT':[1,[11,name,name]]})
    batch=[sg.block('procedures_call',mutation=m)]
    if mode=='phases':batch+=[wait('births'),broadcast('advance'),broadcast('advance'),broadcast('advance'),broadcast('collect')]
    batch.append(wait('retired'))
    sg.stack(sg.top('event_whenflagclicked'),sg.repeat(epochs,*batch),*(sg.emit(k)for k in ('births','retired','sum','energy')))
    def mod(value,n):return sp.op('mod',value,lit(n))
    start=sp.top('control_start_as_clone')
    initialize=[sp.add('births',lit(1)),sp.put('active',lit(1)),sp.put('id',var('births')),
                sp.put('position',mod(sp.op('multiply',var('id'),lit(3)),4093)),
                sp.put('velocity',sp.op('add',mod(var('id'),23),lit(1)))]
    def advance():
        return [sp.put('velocity',mod(sp.op('add',sp.op('multiply',var('velocity'),lit(5)),var('position')),257)),
                sp.put('position',mod(sp.op('add',var('position'),var('velocity')),4093))]
    def retire():
        return [sp.add('sum',var('position')),sp.add('energy',sp.op('multiply',var('velocity'),var('velocity'))),
                sp.add('retired',lit(1)),sp.block('control_delete_this_clone')]
    if mode=='phases':
        sp.stack(start,*initialize)
        for name,body in [('advance',advance()),('collect',retire())]:
            hat=sp.top('event_whenbroadcastreceived',{'BROADCAST_OPTION':[name,name]})
            guard=sp.op('equals',var('active'),lit(1),'OPERAND')
            sp.stack(hat,sp.block('control_if',{'CONDITION':guard,'SUBSTACK':[2,sp.stack(*body)]}))
    else:
        sp.stack(start,*initialize,sp.repeat(3,*advance()),*retire())
    program={**base,'targets':[stage,actor],'monitors':[]}
    out=folder/(mode+'.sb3')
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('project.json',json.dumps(program,separators=(',',':')))
        for name,asset in assets.items():z.writestr(name,asset)
    count=epochs*32;ps=vs=0
    for id_ in range(1,count+1):
        x=id_*3%4093;v=id_%23+1
        for _ in range(3):v=(v*5+x)%257;x=(x+v)%4093
        ps+=x;vs+=v*v
    return list(map(str,(count,count,ps,vs)))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('template',type=Path);p.add_argument('out',type=Path);p.add_argument('--epochs',type=int,default=12000);a=p.parse_args()
    with zipfile.ZipFile(a.template) as z:
        base=json.loads(z.read('project.json'));assets={n:z.read(n)for n in z.namelist()if n!='project.json'}
    a.out.mkdir(exist_ok=True,parents=True)
    checks={name:write(base,assets,a.out,name,a.epochs)for name in ('independent','phases')}
    (a.out/'checks.json').write_text(json.dumps(checks,indent=2)+'\n');print(checks)
