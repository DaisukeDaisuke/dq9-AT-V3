"""Source-only JPN field spawn geometry; no target RNG/actor internals.

Source c60dbc1, func_020733d8, func_020339c8, func_02028460.
Floating point approximation to fx12, heading inferred from displacement.
"""
import json, math, pathlib, numpy as np

def read(path):
    with open(path,encoding='utf-8') as f:
        return [json.loads(l) for l in f]

def signed(x): return (x if x<2**31 else x-2**32)/4096

def prepare(run, data, zone, out):
    # Extraction boundary: only player position and Lua-visible observations.
    h={x['actors']['frame']:list(map(signed,x['actors']['playerRaw'])) for x in read(run/'frames.jsonl')}
    observations=[]
    for r in read(run/'lua/enc_jp-visible.jsonl'):
        f=r['frame']; p=h[f]; ms=[]
        for m in r['visible']:
            ms.append({'track':m['track'],'species':m['species'],'xz':[p[0]+m['relativeXYZ'][0],p[2]+m['relativeXYZ'][2]]})
        observations.append({'frame':f,'hero':p,'visible':ms})
    mapdata=data['maps'][str(zone)]
    d=dict(zone=zone,nodes=data['graphs'][mapdata['graph']]['nodes'],groups=next(s['groups'] for s in data['sections'] if s['zone_id']==zone),frames=observations)
    pathlib.Path(out).write_text(json.dumps(d),encoding='utf-8')

class Geometry:
    def __init__(self, data, anchor_mode='adjacent'):
        self.nodes={n['id']:n for n in data['nodes']}
        self.coords={n:np.array(d['xyz'],dtype=float) for n,d in self.nodes.items()}
        self.groups=data['groups']
        self.frames=data['frames']
        self.pos=np.array([r['hero'] for r in self.frames]);self.start=self.frames[0]['frame']
        self.heading=[]
        h=np.array([1.,0.,0.])
        for i,p in enumerate(self.pos):
            v=p-self.pos[max(0,i-2)];v[1]=0
            if np.linalg.norm(v)>1e-5:h=v/np.linalg.norm(v)
            self.heading.append(h.copy())
        self.anchor=[];self.anchor_mode=anchor_mode
        n=min(self.nodes,key=lambda n:np.linalg.norm(self.pos[0]-self.coords[n]))
        for p in self.pos:
            n=self.advance_anchor(n,p)
            self.anchor.append(n)

    def advance_anchor(self,n,p):
        if self.anchor_mode=='manhattan':
            # 020339c8, flags 0x1200 -> 02028524, integer coordinates.
            return min(self.nodes,key=lambda k:sum(abs(np.floor(p)-self.coords[k])))
        # 020339c8 uses LAST closer adjacent node, not nearest globally.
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

    def choices(self,i,occupied=(),anchor=None,heading=None):
        p=self.pos[i];a=self.anchor[i] if anchor is None else anchor
        h=self.heading[i] if heading is None else heading
        allowed=[n for n in self.nodes[a]['neighbors'] if n not in occupied]
        if a not in occupied and a not in allowed and np.linalg.norm(self.coords[a]-p)>5:allowed.append(a)
        scores=[]
        for n in allowed:
            v=self.coords[n]-p;length=np.linalg.norm(v)
            scores.append(np.dot(v,h)/length if length else 0)
        if not allowed:return []
        best=max(scores)
        if best>0:return [(allowed[scores.index(best)],0)]
        return [(n,1) for n in allowed]

    def tracks(self):
        seen=set();events=[]
        for i,row in enumerate(self.frames):
            for m in row['visible']:
                if m['track'] not in seen:
                    seen.add(m['track']);events.append(dict(m,i=i,frame=row['frame']))
        return events

    def reverse(self, tol=.15, wait=240, all_adjacent=False):
        results=[]
        for e in self.tracks():
            matches=[]
            for i in range(max(0,e['i']-wait),e['i']+1):
                p=self.pos[i];a=self.anchor[i]
                cs=self.choices(i)
                if all_adjacent:cs=[(n,None) for n in [a,*self.nodes[a]['neighbors']]]
                for n,rand in cs:
                    q=self.spawn_position(p,a,n)
                    if q is None or np.linalg.norm(q-p)<3.5:continue
                    err=math.dist(q[[0,2]],e['xz'])
                    if err>tol:continue
                    groups=[g['id'] for g in self.eligible_groups(n) if any(m['id']==e['species'] and m['weight']>0 for m in g['monsters'])]
                    if not groups:continue
                    matches.append(dict(frame=self.frames[i]['frame'],node=n,anchor=a,nodeDraw=rand,tables=groups,error=err))
            results.append(dict(track=e['track'],species=e['species'],first=e['frame'],candidates=matches))
        return results

if __name__=='__main__':
    here=pathlib.Path(__file__).parent
    data=here/'observed-input.json'
    if not data.exists():prepare(here.parent/'firstfield_eval/runs/target',json.load(open(here.parent/'firstfield_eval/game-data.json',encoding='utf-8')),20001,data)
    g=Geometry(json.load(open(data,encoding='utf-8')))
    for label,all_adj,mode in [('heading',False,'adjacent'),('all-adjacent',True,'adjacent'),('manhattan',False,'manhattan'),('manhattan-all',True,'manhattan')]:
        r=Geometry(json.load(open(data,encoding='utf-8')),mode).reverse(all_adjacent=all_adj)
        (here/f'{label}-geometry.json').write_text(json.dumps(r,indent=2),encoding='utf-8')
        print(label)
        for e in r:
            c=e['candidates'];print(e['track'],e['first'],len(c),[(x['frame'],x['node'],round(x['error'],3)) for x in sorted(c,key=lambda x:x['error'])[:5]])