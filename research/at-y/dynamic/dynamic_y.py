"""Dynamic source-derived Y tree (no target AT or reference replay input).

Every edge is a source-model transition. A node owns a bitset of starts a,
one cumulative draw offset G, and a modeled actor registry. Only branching
outcomes split the mask; unconditional draws simply increment G. Equal
modeled states merge by OR. This is a deliberately restricted field model:
33ms cadence, daytime, single party member, approximate ground geometry,
optional first-walk/turn and offline interpolation approximations. No certified cutoff.
"""
from dataclasses import dataclass, replace
from collections import defaultdict, Counter
from functools import lru_cache
import argparse, json, math, pathlib, time
import numpy as np
from external_geometry import Geometry


@dataclass(frozen=True, slots=True)
class Actor:
    node: int
    xyz: tuple
    born: int
    table: int
    draw: int
    track: str = ''
    walk_speed: int = -1
    heading: float = 0.
    walk_started: int = -1


@dataclass(frozen=True, slots=True)
class State:
    timer: int
    G: int
    actors: tuple = ()
    # Full event history is retained for retrospective association / audit.
    binds: tuple = ()


def bitset(a):
    return int.from_bytes(np.packbits(a, bitorder='little').tobytes(), 'little')


def xyzdist(a,b):
    return math.sqrt(sum((x-y)**2 for x,y in zip(a,b)))

def advance_dag(states, transition, stats):
    """Evaluate identical future states once, preserve each history's mask."""
    groups=defaultdict(list)
    for s,m in states.items():groups[replace(s,binds=())].append((s.binds,m))
    stats['futureEvaluationsSaved']+=len(states)-len(groups)
    stats['futureEvaluations']+=len(groups)
    out={}
    for key,histories in groups.items():
        union=0
        for _,m in histories:union|=m
        for ns,nm in transition(key,union):
            for hist,m in histories:
                common=m&nm
                if not common:continue
                dest=replace(ns,binds=hist+ns.binds)
                if dest in out:stats['exactMerges']+=1
                out[dest]=out.get(dest,0)|common
    return out


class Solver:
    def __init__(self, data, seed, lo, hi, *, anchor='manhattan', occupancy='birth', tol=.15, maxframe=None, timer_max=4000, initial_draws=0, activation_delay_ticks=0, interpolate=False, walk=False, turn=False):
        if not 0<=seed<=0xffffffff or not 0<=lo<=hi or min(timer_max,initial_draws,activation_delay_ticks,tol)<0:raise ValueError('invalid domain')
        frames=data['frames']
        if not frames or any(b['frame']!=a['frame']+1 for a,b in zip(frames,frames[1:])):raise ValueError('consecutive native-frame hypothesis required; do not treat capture timestamps as native ticks')
        if maxframe is not None and maxframe<frames[0]['frame']:raise ValueError('empty frame range')
        self.data=data; self.geo=Geometry(data, anchor); self.lo=lo; self.hi=hi
        self.seed=seed; self.occ=occupancy; self.tol=tol
        self.timer_max=timer_max
        self.initial_draws=initial_draws
        self.activation_delay_ticks=activation_delay_ticks
        self.N=hi-lo+1; self.full=(1<<self.N)-1
        self.raw=[];self.rng=seed;self.ensure(hi+4096)
        self.raw=np.array(self.raw, np.int64)
        self.frames=data['frames']
        if maxframe is not None:self.frames=[r for r in self.frames if r['frame']<=maxframe]
        self.coords={n:tuple(map(float,v)) for n,v in self.geo.coords.items()}
        self.groups={g['id']:g for g in data['groups']}
        self.tables={k:np.repeat([m['id'] for m in g['monsters']],[m['weight'] for m in g['monsters']]) for k,g in self.groups.items()}
        self.walk=walk
        self.turn=turn
        self.params={int(k):v for k,v in data.get('fieldParams',{}).items()}
        if walk and any(int(sp) not in self.params for rows in self.tables.values() for sp in rows):raise ValueError('ROM movement parameters required')
        self.info=[];self.stats=Counter();self.first={e['track']:e for e in self.geo.tracks()}
        self.interpolated={}
        if interpolate:
            samples=defaultdict(list)
            for i,r in enumerate(self.frames):
                for m in r['visible']:samples[m['track']].append((i,m['xz']))
            for k,rr in samples.items():
                for (i0,p0),(i1,p1) in zip(rr,rr[1:]):
                    for i in range(i0+1,i1):
                        f=(i-i0)/(i1-i0)
                        if interpolate=='late':
                            # Source maximum 0x1c2 per tick, two ticks per
                            # nominal 33ms update. Linear direct path is only
                            # a witness, not a guaranteed trajectory.
                            duration=math.dist(p0,p1)/(0x1c2/4096)
                            if duration>0:f=max(0,1-(i1-i)/duration)
                        elif interpolate=='early':
                            duration=math.dist(p0,p1)/(0x1c2/4096)
                            if duration>0:f=min(1,(i-i0)/duration)
                        self.interpolated.setdefault(i,{})[k]=tuple(a+f*(b-a) for a,b in zip(p0,p1))
        for i,r in enumerate(self.frames):
            a=self.geo.anchor[i]; p=tuple(self.geo.pos[i]); h=self.geo.heading[i]
            allowed=list(self.geo.nodes[a]['neighbors'])
            if a not in allowed and xyzdist(self.coords[a],p)>5:allowed.append(a)
            cs=[]
            for n in allowed:
                v=self.geo.coords[n]-self.geo.pos[i];d=np.linalg.norm(v)
                score=float(np.dot(v,h)/max(1e-8,d))
                q=self.geo.spawn_position(self.geo.pos[i],a,n)
                q=None if q is None or xyzdist(q,p)<3.5 else tuple(q)
                groups=tuple(g['id'] for g in self.geo.eligible_groups(n))
                cs.append((n,score,q,groups))
            self.info.append((p,tuple(cs)))

    def ensure(self,n):
        # Declared model's nominal tick bound is far below this buffer.
        while len(self.raw)<=n:
            self.raw.append((self.rng>>16)&32767)
            self.rng=(self.rng*0x41c64e6d+0x3039)&0xffffffff

    @lru_cache(maxsize=None)
    def partition(self,G,n,kind):
        if n==1:return (self.full,)
        r=self.raw[self.lo+G:self.hi+G+1]
        if len(r)!=self.N:raise ValueError('draw buffer exceeded')
        k=r%n if kind=='mod' else np.trunc(n*((r-1)/32767.)).astype(int)
        return tuple(bitset(k==j) for j in range(n))

    @lru_cache(maxsize=None)
    def species(self,G,table,sp):
        rows=self.tables[table];n=len(rows)
        if not n:return 0
        p=self.partition(G,n,'weighted');m=0
        for j,x in enumerate(rows):
            if x==sp:m|=p[j]
        return m

    def split(self,G,options,m,kind):
        # A singleton still consumes one draw; it never splits the mask.
        out=[(o,m&b) for o,b in zip(options,self.partition(G,len(options),kind)) if m&b]
        self.stats['drawTransitions']+=1
        if len(out)>1:self.stats['actualSplits']+=1
        if len(options)==1:self.stats['singleOutcomeDraws']+=1
        return out

    def pos_update(self,s,i):
        p,cs=self.info[i];visible={**self.interpolated.get(i,{}),**{m['track']:m['xz'] for m in self.frames[i]['visible']}};out=[]
        for a in s.actors:
            q=a.xyz;angle=a.heading
            if a.track in visible:
                x,z=visible[a.track];q=(x,q[1],z)
            elif self.walk and not a.track and a.walk_speed>0 and (not self.turn or i>a.walk_started):
                # First ordinary walk toward own cached node (no draw).
                # Straight XZ approximation, not exact rotation/collision.
                target=self.coords[a.node];dx=target[0]-q[0];dz=target[2]-q[2];d=math.hypot(dx,dz)
                if d>=1:
                    v=min(d,2*(0,0x9a,0xe6,0x1c2)[a.walk_speed]/4096)
                    if self.turn:
                        target_angle=math.atan2(dx,dz)
                        diff=(target_angle-angle+math.pi)%(2*math.pi)-math.pi
                        limit=2*0x324/4096
                        angle+=max(-limit,min(limit,diff))
                        remaining=(target_angle-angle+math.pi)%(2*math.pi)-math.pi
                        v*=max(0,1-abs(remaining)/(0x3244/4096))
                        q=(q[0]+math.sin(angle)*v,q[1],q[2]+math.cos(angle)*v)
                    else:q=(q[0]+dx*v/d,q[1],q[2]+dz*v/d)
            n=a.node
            if self.occ=='cached':
                d=xyzdist(q,self.coords[n])
                for k in self.geo.nodes[n]['neighbors']:
                    if xyzdist(q,self.coords[k])<d:n=k
            elif self.occ=='nearest':n=min(self.coords,key=lambda k:xyzdist(q,self.coords[k]))
            if max(abs(q[0]-p[0]),abs(q[2]-p[2]))>25:continue
            out.append(replace(a,xyz=q,node=n,heading=angle))
        return replace(s,actors=tuple(out))

    def walk_branches(self,s,m,i):
        branches=[(s,m)]
        if not self.walk:return branches
        for j,a in enumerate(s.actors):
            if a.track or a.walk_speed!=-1 or i-a.born<2*(1000//33+1+4000//33+1):continue
            modes={}
            for sp in set(map(int,self.tables[a.table])):
                p=self.params[sp];v=p['speed'] if p['moveType'] in (1,3,4,5) and p['speed'] in (1,2,3) else 0
                modes[v]=modes.get(v,0)|self.species(a.draw,a.table,sp)
            nxt=[]
            for st,ms in branches:
                for v,mask in modes.items():
                    if not ms&mask:continue
                    actors=list(st.actors);actors[j]=replace(actors[j],walk_speed=v,walk_started=i)
                    nxt.append((replace(st,actors=tuple(actors)),ms&mask))
            self.stats['walkSplits']+=max(0,len(nxt)-len(branches));branches=nxt
        return branches

    def tick(self,s,m,i):
        return [pair for st,mask in self.walk_branches(s,m,i) for pair in self.spawn_tick(st,mask,i)]

    def spawn_tick(self,s,m,i):
        p,cs=self.info[i];s=self.pos_update(s,i);G=s.G;t=s.timer+33
        s=replace(s,timer=t)
        if t<1000 or len(s.actors)>=12:return [(s,m)]
        if sum(abs(a.xyz[0]-p[0])<=15 and abs(a.xyz[2]-p[2])<=15 and -.5<=a.xyz[1]-p[1]<=1.5 for a in s.actors)>=3:return [(s,m)]
        occupied={a.node for a in s.actors};free=[c for c in cs if c[0] not in occupied]
        if not free:return [(s,m)]
        best=max(free,key=lambda c:c[1])
        if best[1]>0:choices=[(best,m)]
        else:
            G+=1;choices=self.split(G,free,m,'mod')
        out=[]
        for (n,score,q,groups),ms in choices:
            st=replace(s,G=G)
            if q is None or not groups or any(abs(a.xyz[0]-q[0])<=3 and abs(a.xyz[1]-q[1])<=5 and abs(a.xyz[2]-q[2])<=3 for a in s.actors):
                out.append((st,ms));continue
            for table,mt in self.split(G+1,groups,ms,'weighted'):
                g=self.groups[table];threshold=1000*(7-((g['settings']>>21)&15))
                if t<threshold:
                    out.append((replace(st,G=G+1),mt));continue
                # Species can be deferred while the actor has no species-dependent
                # modeled motion. Its draw index and table remain in the registry.
                actor=Actor(n,q,i,table,G+2,heading=math.atan2(p[0]-q[0],p[2]-q[2]) if self.turn else 0.)
                out.append((replace(st,timer=0,G=G+2,actors=st.actors+(actor,)),mt))
        return out

    def observe(self,s,m,event):
        k=event['track'];out=[]
        for j,a in enumerate(s.actors):
            if a.track or math.dist((a.xyz[0],a.xyz[2]),event['xz'])>self.tol:continue
            mb=m&self.species(a.draw,a.table,event['species'])
            self.stats['observationChecks']+=1
            if not mb:
                self.stats['contradictionSpecies']+=1;continue
            actors=list(s.actors);actors[j]=replace(a,track=k)
            bind=(k,a.draw,a.table,a.born,a.node)
            out.append((replace(s,actors=tuple(actors),binds=s.binds+(bind,)),mb))
        if not out:self.stats['observationRejectedBranches']+=1
        return out

    def run(self,phase,limit_states=100000):
        # Enumerate equivalence classes for all active group thresholds and
        # initial eligibility. Bounds are hypotheses, not certified limits.
        thresholds={1000,*[1000*(7-((g['settings']>>21)&15)) for g in self.groups.values()]}
        min_timer=-33*self.activation_delay_ticks
        timers=sorted({0,self.timer_max,min_timer,*[t-33*k for t in thresholds for k in range(max(0,t-min_timer)//33+1) if min_timer<=t-33*k<=self.timer_max]})
        states={State(t,self.initial_draws):self.full for t in timers};history=[];seen=set()
        started=time.monotonic();maxstates=len(states)
        for i,r in enumerate(self.frames):
            # Capture frame sees writes from previous frame. Phase is not read
            # from target traces; both parity alternatives are independently run.
            if i>0 and (i-1)%2==phase:
                states=advance_dag(states,lambda s,m:self.tick(s,m,i-1),self.stats)
            for e in r['visible']:
                if e['track'] in seen:continue
                seen.add(e['track']);new={}
                before=sorted({s.G for s in states})
                compatible=sorted({a.draw for s in states for a in s.actors if not a.track and math.dist((a.xyz[0],a.xyz[2]),e['xz'])<=self.tol})
                states=advance_dag(states,lambda s,m:self.observe(s,m,e),self.stats);union=0
                for m in states.values():union|=m
                rows=[dict(G=s.G,binds=s.binds,starts=[self.lo+j for j in range(self.N) if m>>j&1]) for s,m in states.items()]
                history.append(dict(frame=r['frame'],track=e['track'],species=e['species'],count=union.bit_count(),branches=len(states),rows=rows,preObservationG=before,geometryCompatibleDraws=compatible,
                    lower=min((self.lo+(m&-m).bit_length()-1+s.G for s,m in states.items()),default=None)))
                print('phase',phase,'obs',len(history),r['frame'],'starts',union.bit_count(),'branches',len(states),'G',sorted({s.G for s in states})[:40],flush=True)
            maxstates=max(maxstates,len(states))
            if not states:break
            if len(states)>limit_states:
                return dict(phase=phase,history=history,status='budget',maxStates=maxstates,stats=dict(self.stats),seconds=time.monotonic()-started)
        return dict(phase=phase,history=history,status='inconsistent' if not states else 'covered-prefix',maxStates=maxstates,stats=dict(self.stats),seconds=time.monotonic()-started)


def main():
    p=argparse.ArgumentParser();p.add_argument('input');p.add_argument('output');p.add_argument('--seed',required=True,type=lambda x:int(x,0));p.add_argument('--lower',required=True,type=int);p.add_argument('--upper',required=True,type=int)
    p.add_argument('--maxframe',type=int);p.add_argument('--anchor',default='manhattan');p.add_argument('--occupancy',default='birth',choices=['cached','nearest','birth']);p.add_argument('--tolerance',type=float,default=.15);p.add_argument('--budget',type=int,default=100000);p.add_argument('--timer-max',type=int,default=4000);p.add_argument('--initial-draws',type=int,default=0);p.add_argument('--activation-delay-ticks',type=int,default=0);p.add_argument('--interpolate',nargs='?',const='linear',choices=['linear','late','early'])
    p.add_argument('--walk',action='store_true')
    p.add_argument('--turn',action='store_true')
    a=p.parse_args();d=json.load(open(a.input,encoding='utf-8'));out=[]
    for phase in (0,1):
        s=Solver(d,a.seed,a.lower,a.upper,anchor=a.anchor,occupancy=a.occupancy,tol=a.tolerance,maxframe=a.maxframe,timer_max=a.timer_max,initial_draws=a.initial_draws,activation_delay_ticks=a.activation_delay_ticks,interpolate=a.interpolate,walk=a.walk,turn=a.turn)
        out.append(s.run(phase,a.budget))
    pathlib.Path(a.output).write_text(json.dumps(dict(domain=[a.lower,a.upper],seed=a.seed,timerMax=a.timer_max,initialDraws=a.initial_draws,activationDelayTicks=a.activation_delay_ticks,occupancy=a.occupancy,model='nominal first-walk approximation; no reference' if a.walk else 'nominal stationary hidden actors; no reference',modelComplete=False,provenLower=0,runs=out),indent=2),encoding='utf-8')

if __name__=='__main__':main()