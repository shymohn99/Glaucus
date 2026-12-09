"""Minimal Scratch 3 block graph builder for independent scheduler fixtures."""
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
