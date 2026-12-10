"""Per-frame projection of the existing dynamic Y DAG, no truth input.

Original starts remain correlated with G and modeled future state. Project
to absolute current indices only for reporting or a fully cleared boundary.
No projected candidate is a certified exclusion under an incomplete model.
"""
import argparse,json,pathlib,time
from dataclasses import replace
from dynamic_y import Solver,State,advance_dag
from hero_timing_test import gap_candidates

def project(states):
    mask=0
    for s,m in states.items(): mask |= m << s.G
    return mask

def indices(mask,lo=0):
    while mask:
        b=mask&-mask;yield lo+b.bit_length()-1;mask-=b

class Following(Solver):
    def follow(self,phase,*,timing=False,budget=100000):
        gaps=set(gap_candidates(self.frames)) if timing else set()
        thresholds={1000,*[1000*(7-((g['settings']>>21)&15)) for g in self.groups.values()]}
        mn=-33*self.activation_delay_ticks
        timers=sorted({0,self.timer_max,mn,*[t-33*k for t in thresholds for k in range(max(0,t-mn)//33+1) if mn<=t-33*k<=self.timer_max]})
        states={State(t,self.initial_draws):self.full for t in timers}
        out=[];seen=set();started=time.monotonic();current_phase=phase
        for i,r in enumerate(self.frames):
            delay=i+1 in gaps and (i-1)%2==current_phase
            late=i in gaps and (i-2)%2==current_phase
            if late:current_phase=1-current_phase
            if i>0 and not delay and (i-1)%2==current_phase:
                states=advance_dag(states,lambda s,m:self.tick(replace(s,timer=s.timer+(17 if late else 0)),m,i-1),self.stats)
            new=[]
            for e in r['visible']:
                if e['track'] in seen:continue
                seen.add(e['track']);new.append(e['track'])
                states=advance_dag(states,lambda s,m:self.observe(s,m,e),self.stats)
            projected=project(states)
            row=dict(frame=r['frame'],bits=hex(projected),count=projected.bit_count(),new=new,states=len(states))
            if new:
                offsets={}
                for s,m in states.items():offsets[s.G]=offsets.get(s.G,0)|m
                row['startMasks']={str(G):hex(m) for G,m in offsets.items()}
            out.append(row)
            if not states or len(states)>budget:break
        return dict(phase=phase,lo=self.lo,hi=self.hi,frames=out,stats=dict(self.stats),seconds=time.monotonic()-started)

def main():
    p=argparse.ArgumentParser();p.add_argument('input');p.add_argument('output');p.add_argument('--lower',type=int,required=True);p.add_argument('--upper',type=int,required=True);p.add_argument('--timing',action='store_true');p.add_argument('--walk',action='store_true');p.add_argument('--turn',action='store_true');p.add_argument('--delay',type=int,default=60);p.add_argument('--tolerance',type=float,default=.15)
    a=p.parse_args();d=json.loads(pathlib.Path(a.input).read_text(encoding='utf-8'));runs=[]
    for ph in (0,1):
        s=Following(d,0x2f6f2,a.lower,a.upper,walk=a.walk,turn=a.turn,activation_delay_ticks=a.delay,tol=a.tolerance)
        runs.append(s.follow(ph,timing=a.timing));print(ph,runs[-1]['frames'][-1],runs[-1]['seconds'],flush=True)
    pathlib.Path(a.output).write_text(json.dumps(dict(modelComplete=False,provenLower=0,runs=runs)),encoding='utf-8')

if __name__=='__main__':main()