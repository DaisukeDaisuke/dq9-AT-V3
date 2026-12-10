"""Sensitivity test: party proximity based only on the hero's past path.

Trail distance is a hypothesis, not a certified bound. No native actor state
or truth AT in the search. A common trajectory hypothesis is held per run.
"""
import sys, pathlib, json, math, bisect, os
import numpy as np
BASE=pathlib.Path(os.environ.get('DQ9_DAG_EVAL',str(pathlib.Path(__file__).resolve().parent)))
from dynamic_y import Solver

def trail(positions, distance):
    ar=np.asarray(positions,dtype=float)
    lengths=np.r_[0,np.cumsum(np.linalg.norm(np.diff(ar[:,[0,2]],axis=0),axis=1))]
    result=[]
    for i,d in enumerate(lengths):
        if d<distance:
            # No observed trail prior to the window. This is a hypothesis.
            result.append(None);continue
        x=d-distance;j=bisect.bisect_right(lengths,x,0,i+1)-1
        if j==i or lengths[j+1]==lengths[j]:q=ar[j]
        else:q=ar[j]+(ar[j+1]-ar[j])*((x-lengths[j])/(lengths[j+1]-lengths[j]))
        result.append(tuple(q))
    return result

class PartyTrailSolver(Solver):
    def __init__(self,*args,trail_distance,**kwargs):
        super().__init__(*args,**kwargs)
        self.party=trail(self.geo.pos,trail_distance)
        self.info=[(p,tuple((n,score,None if q is not None and c is not None and math.dist(q,c)<3.5 else q,groups) for n,score,q,groups in cs)) for (p,cs),c in zip(self.info,self.party)]

def main():
    side=sys.argv[1];d=float(sys.argv[2]);out=sys.argv[3]
    data=json.loads((BASE/f'{side}-motion-input.json').read_text(encoding='utf-8'))
    lo,hi=(0,2000) if side=='first' else (1800,4000)
    runs=[]
    for phase in (0,1):
        s=PartyTrailSolver(data,0x2f6f2,lo,hi,trail_distance=d,interpolate='linear' if side=='first' else False,walk=True,turn=True,activation_delay_ticks=60 if side=='second' else 0)
        runs.append(s.run(phase))
    pathlib.Path(out).write_text(json.dumps(dict(trailDistance=d,modelComplete=False,provenLower=0,runs=runs)),encoding='utf-8')

if __name__=='__main__':main()
