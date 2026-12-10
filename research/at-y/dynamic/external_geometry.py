"""Source-model JPN field geometry. Floating point approximation, no target state."""
import math
import numpy as np

class Geometry:
    def __init__(self,data,anchor_mode='manhattan'):
        self.nodes={n['id']:n for n in data['nodes']}
        self.coords={n:np.array(d['xyz'],dtype=float) for n,d in self.nodes.items()}
        self.groups=data['groups'];self.frames=data['frames']
        self.pos=np.array([r['hero'] for r in self.frames])
        self.heading=[];h=np.array([1.,0.,0.])
        for i,p in enumerate(self.pos):
            v=p-self.pos[max(0,i-2)];v[1]=0
            if np.linalg.norm(v)>1e-5:h=v/np.linalg.norm(v)
            self.heading.append(h.copy())
        self.anchor=[];self.anchor_mode=anchor_mode
        n=min(self.nodes,key=lambda n:np.linalg.norm(self.pos[0]-self.coords[n]))
        for p in self.pos:
            n=self.advance_anchor(n,p);self.anchor.append(n)

    def advance_anchor(self,n,p):
        if self.anchor_mode=='manhattan':
            return min(self.nodes,key=lambda k:sum(abs(np.floor(p)-self.coords[k])))
        d=np.linalg.norm(p-self.coords[n]);out=n
        for v in self.nodes[n]['neighbors']:
            if np.linalg.norm(p-self.coords[v])<d:out=v
        return out

    def eligible_groups(self,n,day=True):
        groups=[g for g in self.groups if (g['settings']&7 not in (0,1)) or (g['settings']&7==0)==day]
        exact=[g for g in groups if not ((g['settings']>>13)&255) or (((g['settings']>>13)&255)&self.nodes[n]['mask'])]
        return exact or groups

    def spawn_position(self,p,anchor,node):
        a,b=self.coords[anchor],self.coords[node]
        if anchor==node or np.linalg.norm(b-p)<=10:return b.copy()
        edge=a-b;length=np.linalg.norm(edge)
        if not length:return b.copy()
        q=b+edge*np.clip(np.dot(p-b,edge)/(length*length),0,1)
        d=np.linalg.norm(p-q)
        if d>=10:return None
        r=math.sqrt(max(0,100-d*d));v=b-q;length=np.linalg.norm(v)
        if d>0 and r>5 and length>0:return q+v*min(1,r/length)
        return b.copy()

    def tracks(self):
        seen=set();events=[]
        for i,row in enumerate(self.frames):
            for m in row['visible']:
                if m['track'] not in seen:
                    seen.add(m['track']);events.append(dict(m,i=i,frame=row['frame']))
        return events

    def reverse(self,tol=.15,wait=240):
        results=[]
        for e in self.tracks():
            matches=[]
            for i in range(max(0,e['i']-wait),e['i']+1):
                p=self.pos[i];a=self.anchor[i]
                for n in [a,*self.nodes[a]['neighbors']]:
                    q=self.spawn_position(p,a,n)
                    if q is None or np.linalg.norm(q-p)<3.5:continue
                    err=math.dist(q[[0,2]],e['xz'])
                    if err>tol:continue
                    groups=[g['id'] for g in self.eligible_groups(n) if any(m['id']==e['species'] and m['weight']>0 for m in g['monsters'])]
                    if groups:matches.append(dict(frame=self.frames[i]['frame'],node=n,anchor=a,tables=groups,error=err))
            results.append(dict(track=e['track'],species=e['species'],first=e['frame'],candidates=matches))
        return results
