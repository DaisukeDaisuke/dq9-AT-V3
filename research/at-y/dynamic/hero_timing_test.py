"""Diagnostic timing hypothesis from hero XZ updates, not AT logs.

The 2,2,...,3,1,1,2,2 pattern is a proposed observable lag signature,
not a proven classification of all video timing. This tests POP timing only.
"""
import json,sys,time,pathlib
import numpy as np
from dataclasses import replace
from party_trail_test import BASE
from dynamic_y import Solver,State,advance_dag

def gap_candidates(frames):
    q=np.asarray([r['hero'] for r in frames])[:,[0,2]]
    changes=np.flatnonzero(np.linalg.norm(np.diff(q,axis=0),axis=1)>1e-5)+1
    g=np.diff(changes)
    return [int(changes[j+1]) for j in range(8,len(g)-4)
            if g[j]==3 and all(g[j-8:j]==2) and list(g[j+1:j+5])==[1,1,2,2]]

class TimingSolver(Solver):
    def run_timing(self,phase,limit_states=100000):
        gaps=set(gap_candidates(self.frames));current_phase=phase
        thresholds={1000,*[1000*(7-((g['settings']>>21)&15)) for g in self.groups.values()]}
        mn=-33*self.activation_delay_ticks
        timers=sorted({0,self.timer_max,mn,*[t-33*k for t in thresholds for k in range(max(0,t-mn)//33+1) if mn<=t-33*k<=self.timer_max]})
        states={State(t,self.initial_draws):self.full for t in timers};history=[];seen=set();start=time.monotonic();maxstates=len(states)
        for i,r in enumerate(self.frames):
            delay=i+1 in gaps and (i-1)%2==current_phase
            late=i in gaps and (i-2)%2==current_phase
            if late:current_phase=1-current_phase
            if i>0 and not delay and (i-1)%2==current_phase:
                states=advance_dag(states,lambda s,m:self.tick(replace(s,timer=s.timer+(17 if late else 0)),m,i-1),self.stats)
            for e in r['visible']:
                if e['track'] in seen:continue
                seen.add(e['track']);states=advance_dag(states,lambda s,m:self.observe(s,m,e),self.stats)
                union=0
                for m in states.values():union|=m
                rows=[dict(G=s.G,binds=s.binds,starts=[self.lo+j for j in range(self.N) if m>>j&1]) for s,m in states.items()]
                history.append(dict(frame=r['frame'],track=e['track'],species=e['species'],count=union.bit_count(),rows=rows,lower=min((self.lo+(m&-m).bit_length()-1+s.G for s,m in states.items()),default=None)))
                print(phase,r['frame'],union.bit_count(),flush=True)
            maxstates=max(maxstates,len(states))
            if not states or len(states)>limit_states:break
        return dict(phase=phase,history=history,gaps=[self.frames[i]['frame'] for i in gaps],stats=dict(self.stats),seconds=time.monotonic()-start,maxStates=maxstates)

if __name__=='__main__':
    data=json.loads((BASE/'second-motion-input.json').read_text(encoding='utf-8'))
    runs=[TimingSolver(data,0x2f6f2,1800,4000,walk=True,turn=True,activation_delay_ticks=60).run_timing(p) for p in (0,1)]
    pathlib.Path(sys.argv[1]).write_text(json.dumps(dict(modelComplete=False,provenLower=0,runs=runs)),encoding='utf-8')
