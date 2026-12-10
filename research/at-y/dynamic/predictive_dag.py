"""Conditional forward Y-DAG from a synchronized index and assumed hero path.

No future sightings or native actor state enter the forecast. Motion is an
ordinary-walk approximation; the 33..34 ms timer envelope is a declared
hypothesis, not complete lag/detection/collision coverage. Preserve the
baseline as a separate model, not a certified exclusion.
"""
import argparse,json,math,pathlib,time
from dataclasses import dataclass,replace
from dynamic_y import Actor,State,advance_dag,xyzdist
from facing_dag import FacingDAG
from follow_projection import project,indices
from hero_timing_test import gap_candidates
from event_bridge import advance_cost

def at_mask(states,lo,at):
    out={}
    for s,m in states.items():
        k=at-lo-s.G
        if 0<=k<m.bit_length() and (m>>k)&1:out[s]=1<<k
    return out

def movement_options(node,neighbors,occupied,group_mask):
    """func_02078e60: adjacency order matters; occupied nodes excluded."""
    return tuple(n for n,mask in neighbors if n not in occupied and (mask==0 or mask&group_mask))

@dataclass(frozen=True,slots=True)
class Walker(Actor):
    stage:str='first'
    earliest:int=0
    latest:int=0

def wait_bounds(i,initial=False):
    # One native update per two displayed frames, nominal effective time
    # between 33 and 34ms. Strict thresholds: state0 >1000, idle >4000.
    return tuple(i+2*((4000//d+1)+(1000//d+1 if initial else 0)) for d in (34,33))

class Predictive(FacingDAG):
    def __init__(self,data,*args,sync_frame,ordinary=False,initial_candidates=None,events=None,**kwargs):
        # Enforce the held-out boundary even for direct Python callers.
        # Future hero coordinates are a route hypothesis, not a claim of
        # causal video recognition. Never construct caches from future mobs.
        data=dict(data,frames=[dict(r,visible=r['visible'] if r['frame']<=sync_frame else []) for r in data['frames']])
        super().__init__(data,*args,**kwargs)
        self.sync_frame=sync_frame;self.ordinary=ordinary
        self.initial_mask=self.full
        if initial_candidates is not None:
            if any(type(a) is not int or not self.lo<=a<=self.hi for a in initial_candidates):raise ValueError('candidate outside domain')
            self.initial_mask=0
            for a in initial_candidates:self.initial_mask|=1<<(a-self.lo)
            if not self.initial_mask:raise ValueError('empty candidate set')
        self.events=events or {}
        # An event edge is appropriate only at a caller-established boundary
        # with unchanged field state and no overlapping counted AT consumer.
        if any(type(f) is not int or f<=sync_frame or type(k) is not int or k<0 for f,k in self.events.items()):raise ValueError('invalid future event cost')

    def seed_walker(self,a,i):
        if isinstance(a,Walker):return a
        first,last=wait_bounds(a.born,True)
        if a.walk_speed>0:
            # Prior approximate walking state; do not forget cached node.
            return Walker(**{k:getattr(a,k) for k in Actor.__dataclass_fields__},stage='walking')
        if i>first:
            # The prefix did not simulate this actor's ordinary state machine.
            # Its first-walk flag/timer can no longer be inferred from age.
            # Keep the old stationary hypothesis instead of inventing a new
            # first attempt at synchronization. This is not complete coverage.
            return Walker(**{k:getattr(a,k) for k in Actor.__dataclass_fields__},stage='unresolved')
        return Walker(**{k:getattr(a,k) for k in Actor.__dataclass_fields__},stage='first',earliest=max(i,first),latest=max(i,last))

    def start_walk(self,s,m,j,i,first):
        a=s.actors[j];modes={}
        for sp in set(map(int,self.tables[a.table])):
            p=self.params[sp];v=p['speed'] if p['moveType'] in (1,3,4,5) else 0
            modes[v]=modes.get(v,0)|self.species(a.draw,a.table,sp)
        occ={b.node for k,b in enumerate(s.actors) if k!=j}
        out=[]
        for v,mask in modes.items():
            sub=m&mask
            if not sub:continue
            g=s.G
            if not v:choices=[(a.node,sub)]
            elif first or not self.geo.nodes[a.node]['neighbors']:choices=[(a.node,sub)]
            else:
                nbr=[(n,self.geo.nodes[n]['mask']) for n in self.geo.nodes[a.node]['neighbors']]
                opts=movement_options(a.node,nbr,occ,(self.groups[a.table]['settings']>>13)&255)
                if opts:
                    g+=1;choices=self.split(g,opts,sub,'mod');self.stats['ordinaryMoveDraws']+=1
                else:choices=[(a.node,sub)]
            for node,bits in choices:
                first_blocked=first and a.node in occ
                distance=xyzdist(a.xyz,self.coords[node])
                if not v:
                    b=replace(a,stage='static',walk_speed=0)
                elif first_blocked:
                    b=replace(a,stage='first',earliest=i+2,latest=i+2,walk_speed=0)
                elif distance<1:
                    # Enter-state 2 may fail: first flag already set, no timer
                    # reset. Retry on next eligible update (or later idle).
                    b=replace(a,node=node,stage='next',earliest=i+2,latest=i+2,walk_speed=0)
                else:
                    b=replace(a,node=node,stage='walking',walk_speed=v,walk_started=i)
                aa=list(s.actors);aa[j]=b
                out.append((replace(s,G=g,actors=tuple(aa)),bits))
        return out

    def walk_branches(self,s,m,i):
        if not self.ordinary or self.frames[i]['frame']<self.sync_frame:
            return super().walk_branches(s,m,i)
        s=replace(s,actors=tuple(self.seed_walker(a,i) for a in s.actors));branches=[(s,m)]
        for j in range(len(s.actors)):
            new=[]
            for st,bits in branches:
                a=st.actors[j]
                if a.stage=='walking' and math.dist(a.xyz[::2],self.coords[a.node][::2])<1:
                    lo,hi=wait_bounds(i);aa=list(st.actors);aa[j]=replace(a,stage='next',earliest=lo,latest=hi,walk_speed=0)
                    new.append((replace(st,actors=tuple(aa)),bits));continue
                if a.stage not in ('first','next') or i<a.earliest:
                    new.append((st,bits));continue
                if i<a.latest:new.append((st,bits))
                new.extend(self.start_walk(st,bits,j,i,a.stage=='first'))
            branches=new
        return branches

    def pos_update(self,s,i):
        if not self.ordinary or self.frames[i]['frame']<self.sync_frame:
            return super().pos_update(s,i)
        # Run base XZ walking even for previously seen actors. Track identity
        # is restored afterward; no future observation is used to move them.
        # Base pos_update may remove actors; carry identity by unique birth draw.
        tracks={(a.born,a.draw):a.track for a in s.actors}
        st=replace(s,actors=tuple(replace(a,track='') for a in s.actors))
        st=super().pos_update(st,i)
        return replace(st,actors=tuple(replace(a,track=tracks[a.born,a.draw]) for a in st.actors))

    def forecast(self,phase,at,*,timing=False,budget=100000,joint=False):
        gaps=set(gap_candidates(self.frames)) if timing else set()
        thresholds={1000,*[1000*(7-((g['settings']>>21)&15)) for g in self.groups.values()]}
        mn=-33*self.activation_delay_ticks
        timers=sorted({0,self.timer_max,mn,*[t-33*k for t in thresholds for k in range(max(0,t-mn)//33+1) if mn<=t-33*k<=self.timer_max]})
        states={State(t,self.initial_draws):self.initial_mask for t in timers};seen=set();out=[];start=time.monotonic();current_phase=phase
        for i,r in enumerate(self.frames):
            delay=i+1 in gaps and (i-1)%2==current_phase
            late=i in gaps and (i-2)%2==current_phase
            if late:current_phase=1-current_phase
            if i>0 and not delay and (i-1)%2==current_phase:
                states=advance_dag(states,lambda s,m:self.tick(replace(s,timer=s.timer+(17 if late else 0)),m,i-1),self.stats)
            f=r['frame']
            if f in self.events:states=advance_cost(states,self.events[f])
            if f<=self.sync_frame:
                for e in r['visible']:
                    if e['track'] in seen:continue
                    seen.add(e['track']);states=advance_dag(states,lambda s,m:self.observe(s,m,e),self.stats)
            if f==self.sync_frame:states=at_mask(states,self.lo,at)
            if f>=self.sync_frame:
                # Predict the concrete species of each possible actor using
                # its correlated original-start mask, never a union of draws.
                predicted=set()
                for s,m in states.items():
                    for a in s.actors:
                        for sp in set(map(int,self.tables[a.table])):
                            if m&self.species(a.draw,a.table,sp):predicted.add((a.born,a.node,sp,*a.xyz[::2]))
                out.append(dict(frame=f,values=list(indices(project(states),self.lo)),states=len(states),actors=sorted(predicted)))
                if joint:
                    # Preserve the common start across every actor in the
                    # hypothesis. The union of actor predictions above is
                    # only a display projection, not a joint scene.
                    hypotheses=set()
                    for s,m in states.items():
                        for a in indices(m,self.lo):
                            mobs=[]
                            for actor in s.actors:
                                sp=tuple(x for x in sorted(set(map(int,self.tables[actor.table]))) if self.species(actor.draw,actor.table,x)&(1<<(a-self.lo)))
                                mobs.append((actor.born,actor.node,sp,*actor.xyz[::2]))
                            hypotheses.add((a+s.G,tuple(sorted(mobs))))
                    out[-1]['joint']=sorted(hypotheses)
            if not states or len(states)>budget:break
        return dict(phase=phase,ordinary=self.ordinary,frames=out,stats=dict(self.stats),seconds=time.monotonic()-start,modelComplete=False,provenLower=0,status='inconsistent' if not states else 'budget' if len(states)>budget else 'covered-prefix')

def main():
    p=argparse.ArgumentParser();p.add_argument('input');p.add_argument('output');p.add_argument('--seed',type=lambda s:int(s,0),default=0x2f6f2);p.add_argument('--lower',type=int,required=True);p.add_argument('--upper',type=int,required=True);p.add_argument('--sync-frame',type=int,required=True);p.add_argument('--at',type=int,required=True);p.add_argument('--timing',action='store_true');p.add_argument('--ordinary',action='store_true');p.add_argument('--joint',action='store_true');p.add_argument('--end',type=int);a=p.parse_args()
    data=json.loads(pathlib.Path(a.input).read_text(encoding='utf-8'))
    # Physically strip future monster observations before solver construction,
    # so even precomputed caches cannot leak future sightings.
    data['frames']=[dict(r,visible=r['visible'] if r['frame']<=a.sync_frame else []) for r in data['frames'] if a.end is None or r['frame']<=a.end]
    runs=[Predictive(data,a.seed,a.lower,a.upper,walk=True,turn=True,activation_delay_ticks=60,sync_frame=a.sync_frame,ordinary=a.ordinary).forecast(ph,a.at,timing=a.timing,joint=a.joint) for ph in (0,1)]
    pathlib.Path(a.output).write_text(json.dumps(dict(syncFrame=a.sync_frame,at=a.at,runs=runs),indent=2),encoding='utf-8')
    print([(r['phase'],len(r['frames']),r['seconds'],r['frames'][-1]['values'] if r['frames'] else None) for r in runs],flush=True)

if __name__=='__main__':main()
