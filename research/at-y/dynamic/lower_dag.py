"""A lower-bound relaxation of Y, not an exact Y reconstruction.

Natural distinct births after an epoch boundary each require group + species
draws. Allow all unobserved draws, all plausible tables, and all birth orders.
No target AT, native timer, hidden actor or reference offset is an input.
"""
import collections, functools, json, math, pathlib, argparse


def masks(groups):
    out = collections.defaultdict(set)
    for g in groups:
        rows = [m['id'] for m in g['monsters'] for _ in range(m['weight'])]
        n = len(rows)
        for r in range(32768):
            k = int(n * ((r-1)/32767.0))
            # Include either side of an exact interior rounding boundary.
            ks = {k, max(0,(r-1)*n//32767)}
            if r>1 and (r-1)*n%32767 == 0:
                ks.add((r-1)*n//32767-1)
            for q in ks:
                if 0 <= q < n: out[rows[q]].add(r)
    return out


class Draws:
    def __init__(self, seed):
        self.s=seed; self.values=[(seed>>16)&32767]
    def at(self,i):
        while len(self.values)<=i:
            self.s=(self.s*0x41c64e6d+0x3039)&0xffffffff
            self.values.append((self.s>>16)&32767)
        return self.values[i]


class Epoch:
    def __init__(self, origin_floor, groups, draws, budget=100000):
        self.base=origin_floor; self.floor=origin_floor
        self.masks=masks(groups);self.draws=draws;self.budget=budget
        self.tracks={};self.counts=collections.Counter();self.degraded=False

    @functools.lru_cache(maxsize=None)
    def next_draw(self,i,sp):
        if not self.masks.get(sp):return None
        for p in range(i,i+self.budget):
            if self.draws.at(p) in self.masks[sp]:return p
        self.degraded=True
        return None

    def observe(self, track, sp):
        if track in self.tracks:
            if self.tracks[track]!=sp:raise ValueError('identity conflict')
            return None
        self.tracks[track]=sp;self.counts[sp]+=1
        # Each accepted distinct natural birth needs two draws. This bound
        # remains available even if species DP cannot be completed.
        count_floor=self.base+2*len(self.tracks)
        species=tuple(sorted(self.counts)); goal=tuple(self.counts[x] for x in species)
        size=math.prod(x+1 for x in goal)
        if size>self.budget or any(not self.masks.get(sp) for sp in species):
            self.degraded=True; value=None
        else:
            @functools.lru_cache(None)
            def solve(counts):
                if not any(counts):return self.base
                values=[]
                for j,n in enumerate(counts):
                    if not n:continue
                    prev=counts[:j]+(n-1,)+counts[j+1:]
                    p=solve(prev)
                    if p is None:continue
                    v=self.next_draw(p+2,species[j])
                    if v is not None:values.append(v)
                return min(values,default=None)
            value=solve(goal)
            # Budget exhaustion must not silently drop a potentially earlier
            # path. This size is small in the test; mark any exhausted search.
            if value is None:self.degraded=True
        self.floor=max(self.floor,count_floor,value if value is not None and not self.degraded else count_floor)
        return dict(floor=self.floor,countFloor=count_floor,states=size,degraded=self.degraded)


def run(observations, sections, seed, initial_floor=0, priority_at=None):
    """Restart only on explicitly certified unload; no reset at battle or day flag.

    priority_at is a separate, conditional prior at a *later* epoch boundary.
    Never apply it retroactively to births earlier in the same epoch.
    """
    draw=Draws(seed);floor=initial_floor;epoch=None;out=[];seen=set();cur=None
    for row in observations:
        key=row['epoch']
        if cur!=key:
            if priority_at and key==priority_at[0]:floor=max(floor,priority_at[1])
            groups=[g for s in sections if s['zone_id'] in row['zoneCandidates'] for g in s['groups']]
            epoch=Epoch(floor,groups,draw);cur=key
        if row['track'] in seen:continue
        seen.add(row['track']);result=epoch.observe(row['track'],row['species']);floor=result['floor']
        out.append(dict(row,**result))
    return out


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('observations');p.add_argument('groups');p.add_argument('output')
    p.add_argument('--seed',type=lambda x:int(x,0),required=True);a=p.parse_args()
    o=json.loads(pathlib.Path(a.observations).read_text(encoding='utf-8'))
    g=json.loads(pathlib.Path(a.groups).read_text(encoding='utf-8'))
    result={str(n):run(o,g,a.seed,n) for n in [0,1800]}
    result['priority']=run(o,g,a.seed,1800,(2,2390))
    pathlib.Path(a.output).write_text(json.dumps(result,indent=2),encoding='utf-8')