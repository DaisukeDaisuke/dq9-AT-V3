"""Incremental known-origin Y^G research, visible track/species/node input.

G is a cumulative relative AT draw offset, not a sighting number.
No target RAM or emulator interface.
"""
import numpy as np

A=0x41c64e6d
C=0x3039
MASK=0xffffffff

def draws(seed,n):
    a=np.empty(n+1,np.uint16)
    s=seed
    for i in range(n+1):
        a[i]=(s>>16)&32767
        s=(A*s+C)&MASK
    return a

def species_mask(groups,species):
    r=np.arange(32768,dtype=np.int64)
    out=np.zeros(32768,bool)
    for g in groups:
        ids=np.repeat([m['id'] for m in g['monsters']],[m['weight'] for m in g['monsters']])
        n=len(ids)
        if not n:continue
        for k in [np.trunc(n*((r-1)/32767.)).astype(int),np.maximum(0,(r-1)*n//32767)]:
            valid=(k>=0)&(k<n)
            out[valid]|=ids[k[valid]]==species
    return out

class LiveY:
    """Whole reference branch, or reference-transition Y extension.

    Both keep the same global start a. Transition mode extends G by an
    independently measured N and merges only equal (a,G) states. It
    conditionally assumes birth order follows adjacent sighting order.
    frame_window=None removes timestamp alignment, not all lag uncertainty.
    """
    def __init__(self,seed,lower,upper,references,groups,mode='whole',unknown_table=True,frame_window=None):
        if not 0<=seed<=MASK or not 0<=lower<=upper:raise ValueError('invalid origin domain')
        if mode not in ('whole','transition') or not references or not groups:raise ValueError('invalid model')
        if frame_window is not None and (frame_window<0 or mode!='whole'):raise ValueError('invalid time restriction')
        self.seed=seed
        self.ids=np.arange(lower,upper+1)
        self.refs=references
        self.groups=groups
        self.mode=mode
        self.unknown_table=unknown_table
        self.window=frame_window
        self.maxoff=max(e['offset'] for r in references for e in r['events'])
        self.raw=draws(seed,upper+self.maxoff)
        self.cache={}
        self.seen=set()
        self.previous=None
        self.count=0
        self.history=[]
        full=np.ones(len(self.ids),bool)
        self.paths=[(r,(),full) for r in references] if mode=='whole' else None
        self.states={0:full} if mode=='transition' else None

    def mask(self,table,species):
        key=(None if self.unknown_table else table,species)
        if key not in self.cache:
            g=[x for x in self.groups if key[0] is None or x['id']==key[0]]
            self.cache[key]=species_mask(g or self.groups,species)
        return self.cache[key]

    def lookup(self,off,table,species):
        if self.ids[-1]+off>=len(self.raw):
            self.raw=draws(self.seed,int(self.ids[-1])+off+self.maxoff)
        return self.mask(table,species)[self.raw[self.ids+off]]

    def observe(self,event):
        if event['track'] in self.seen:return self.history[-1]
        self.seen.add(event['track'])
        self.count+=1
        if self.mode=='whole':
            new=[]
            for ref,path,mask in self.paths:
                for j,e in enumerate(ref['events']):
                    if j in path or e['node']!=event['node']:continue
                    if self.window is not None and abs(e['frame']-event['frame'])>self.window:continue
                    m=mask&self.lookup(e['offset'],e['table'],event['species'])
                    if m.any():new.append((ref,path+(j,),m))
            self.paths=new
            possible={}
            for ref,path,m in new:
                G=max(ref['events'][j]['offset'] for j in path)
                if G not in possible:possible[G]=m.copy()
                else:possible[G]|=m
        else:
            edges=set()
            for ref in self.refs:
                es=ref['events']
                for j,e in enumerate(es):
                    if e['node']!=event['node']:continue
                    if self.previous is None:edges.add((e['offset'],e['table']))
                    elif j and es[j-1]['node']==self.previous['node'] and e['offset']>es[j-1]['offset']:
                        edges.add((e['offset']-es[j-1]['offset'],e['table']))
            possible={}
            for G,m in self.states.items():
                for N,table in edges:
                    offset=G+N
                    surviving=m&self.lookup(offset,table,event['species'])
                    if surviving.any():
                        if offset not in possible:possible[offset]=surviving.copy()
                        else:possible[offset]|=surviving
            self.states=possible
        self.previous=event
        union=np.zeros(len(self.ids),bool)
        for m in possible.values():union|=m
        lower=min((int(self.ids[m][0])+G for G,m in possible.items()),default=None)
        result=dict(observationIndex=self.count,frame=event.get('frame'),starts=self.ids[union].tolist(),
                    conditionalLower=lower,possibleOffsets=sorted(possible),modelComplete=False,
                    unresolvedBranches=True,provenLower=0,upperAtCapture=None)
        self.history.append(result)
        return result

class CutoffLedger:
    """Prioritize a hypothesis lower bound without destroying earlier states."""
    def __init__(self,proven_lower=0):
        if type(proven_lower) is not int or proven_lower<0:raise ValueError('invalid proven lower')
        self.proven=proven_lower
        self.windows={}
    def update(self,window,lower):
        if lower is None:
            self.invalidate(window)
            return
        if type(lower) is not int or lower<0:raise ValueError('invalid model lower')
        self.windows[window]=max(self.windows.get(window,0),lower)
    def invalidate(self,window):
        if window not in self.windows:return
        for key in list(self.windows)[list(self.windows).index(window):]:del self.windows[key]
    def bounds(self):
        priority=max([self.proven,*self.windows.values()])
        return dict(provenLower=self.proven,priorityLower=priority,
                    unresolvedEarlierRange=[self.proven,priority-1] if priority>self.proven else None,upper=None)
