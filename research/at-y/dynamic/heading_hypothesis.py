"""Alternative facing hypothesis during collision/deceleration.

POP uses actor.rotation.y, not displacement heading. Here a slowdown and
abrupt turn in observed XZ allows retaining the previous stable facing for
the slowed segment. This is a sensitivity hypothesis, not an exact pose
recognizer. Keep the nominal hypothesis as well; do not overwrite it.
"""
import json,pathlib,math,sys
import numpy as np
from follow_projection import Following

def held_headings(pos):
    p=np.asarray(pos,dtype=float);v=p-np.vstack([p[:1],p[:1],p[:-2]])
    v[:,1]=0;speed=np.linalg.norm(v,axis=1)
    typical=float(np.median(speed[speed>1e-5])) if np.any(speed>1e-5) else 0.
    previous=np.array([1.,0.,0.]);held=False;out=[]
    for x,d in zip(v,speed):
        if d>1e-5:
            h=x/d
            if not held and d<.90*typical and float(np.dot(previous,h))<math.cos(math.radians(25)):
                held=True
            if held and d>.98*typical and float(np.dot(previous,h))>math.cos(math.radians(25)):
                held=False
            if not held:previous=h
        out.append(previous.copy())
    return out

class HeadingFollowing(Following):
    def __init__(self,*args,**kw):
        super().__init__(*args,**kw)
        h=held_headings(self.geo.pos)
        for i,(p,cs) in enumerate(self.info):
            self.info[i]=(p,tuple((n,float(np.dot(self.geo.coords[n]-self.geo.pos[i],h[i])/max(1e-8,np.linalg.norm(self.geo.coords[n]-self.geo.pos[i]))),q,groups) for n,_,q,groups in cs))

if __name__=='__main__':
    d=json.loads(pathlib.Path('second-motion-input.json').read_text(encoding='utf-8'))
    runs=[HeadingFollowing(d,0x2f6f2,1800,4000,walk=True,turn=True,activation_delay_ticks=60).follow(p,timing=True) for p in (0,1)]
    pathlib.Path('project-heading.json').write_text(json.dumps(dict(modelComplete=False,provenLower=0,runs=runs)),encoding='utf-8')