"""Branch on uncertain facing predicates rather than insert arbitrary AT.

Collision/turn proxy: a reduced 2-frame XZ displacement with an abrupt
direction change from the last near-full-speed direction. Keep the prior
direction as an alternative over a short interval. Both trajectories are
hypotheses, not a proven rotation bound. All choices retain a and G.
"""
import json,pathlib,math,argparse
import numpy as np
from follow_projection import Following

def alternatives(pos):
    p=np.asarray(pos,dtype=float);v=p-np.vstack([p[:1],p[:1],p[:-2]])
    v[:,1]=0;speed=np.linalg.norm(v,axis=1)
    typical=float(np.median(speed[speed>1e-5])) if np.any(speed>1e-5) else 0.
    stable=None;held=None;until=-1;out={}
    for i,(x,d) in enumerate(zip(v,speed)):
        if d<=1e-5:continue
        h=x/d
        if stable is not None and .1*typical<d<.9*typical and float(np.dot(stable,h))<math.cos(math.radians(25)):
            if i>until:held=stable.copy();until=i+3
        if i<=until:out[i]=held.copy()
        if .96*typical<=d<=1.04*typical:stable=h.copy()
    return out

class FacingDAG(Following):
    def __init__(self,*args,**kw):
        super().__init__(*args,**kw)
        self.other={}
        for i,h in alternatives(self.geo.pos).items():
            p,cs=self.info[i]
            self.other[i]=(p,tuple((n,float(np.dot(self.geo.coords[n]-self.geo.pos[i],h)/max(1e-8,np.linalg.norm(self.geo.coords[n]-self.geo.pos[i]))),q,g) for n,_,q,g in cs))

    def spawn_tick(self,s,m,i):
        out=super().spawn_tick(s,m,i)
        if i not in self.other:return out
        old=self.info[i]
        try:
            self.info[i]=self.other[i]
            alt=super().spawn_tick(s,m,i)
        finally:self.info[i]=old
        both={}
        for ns,nm in out+alt:both[ns]=both.get(ns,0)|nm
        self.stats['facingAlternativeTicks']+=1
        if set(out)!=set(alt):self.stats['facingDifferentOutcome']+=1
        return list(both.items())

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('input');p.add_argument('output');p.add_argument('--lower',type=int,required=True);p.add_argument('--upper',type=int,required=True);a=p.parse_args();d=json.loads(pathlib.Path(a.input).read_text(encoding='utf-8'))
    runs=[FacingDAG(d,0x2f6f2,a.lower,a.upper,walk=True,turn=True,activation_delay_ticks=60).follow(ph,timing=True) for ph in (0,1)]
    pathlib.Path(a.output).write_text(json.dumps(dict(modelComplete=False,provenLower=0,runs=runs)),encoding='utf-8')