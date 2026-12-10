"""Evaluation only: compare the observed Y prefix to native birth/capture logs."""
import argparse,json,math
from pathlib import Path

def read(p):
    return [json.loads(x) for x in Path(p).read_text(encoding='utf-8').splitlines()]

def evaluate(run,base,init,results):
    run=Path(run);frames={x['state']['frame']:x for x in read(run/'frames.jsonl')};births={}
    def signed(n):return (n if n<2**31 else n-2**32)/4096
    for f,x in frames.items():
        for m in x['actors']['monsters']:births.setdefault((m['ptr'],m['instance'],m['species']),(f,x['state']['atDraws']))
    obs=[];seen=set()
    for x in read(run/'lua/enc_jp-visible.jsonl'):
        f=x['frame'];a=frames[f]['actors'];h=list(map(signed,a['playerRaw']))
        for m in x['visible']:
            k=m['track']
            if k in seen:continue
            seen.add(k);q=[h[0]+m['relativeXYZ'][0],h[2]+m['relativeXYZ'][2]]
            ms=[v for v in a['monsters'] if v['species']==m['species'] and math.dist(q,[signed(v['xyzRaw'][0]),signed(v['xyzRaw'][2])])<1e-6]
            if len(ms)!=1:raise ValueError('ambiguous native association')
            v=ms[0];bf,bi=births[v['ptr'],v['instance'],v['species']]
            obs.append(dict(frame=f,species=m['species'],birthFrame=bf,birthG=bi-base-init,captureG=frames[f]['state']['atDraws']-base-init,absolute=frames[f]['state']['atDraws']))
    out=dict(base=base,postInitOffset=init,observations=obs,experiments={})
    for path in results:
        d=json.loads(Path(path).read_text(encoding='utf-8'));rows=[]
        for j,t in enumerate(obs):
            hs=[r['history'][j] for r in d['runs'] if j<len(r['history'])]
            if not hs:break
            if any(h['frame']!=t['frame'] or h['species']!=t['species'] for h in hs):raise ValueError('observation mismatch')
            rr=[x for h in hs for x in h['rows']];union={a for x in rr for a in x['starts']}
            true=[x for x in rr if base+init in x['starts']]
            exact=[x for x in true if [b[1] for b in x['binds']]==[v['birthG'] for v in obs[:j+1]]]
            rows.append(dict(**t,candidates=len(union),conditionalLower=min((min(x['starts'])+x['G'] for x in rr if x['starts']),default=None),trueStart=bool(true),predictedTruthOffsets=sorted({(x['binds'][-1][1],x['G']) for x in true}),fullObservedBirthPrefix=bool(exact),fullObservedPrefixAndCapture=any(x['G']==t['captureG'] for x in exact)))
        out['experiments'][Path(path).stem.split('-',1)[-1]]=dict(rows=rows,stats=[r['stats'] for r in d['runs']],seconds=sum(r['seconds'] for r in d['runs']))
    return out

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('run');p.add_argument('base',type=int);p.add_argument('init',type=int);p.add_argument('output');p.add_argument('results',nargs='+');a=p.parse_args()
    Path(a.output).write_text(json.dumps(evaluate(a.run,a.base,a.init,a.results),indent=2),encoding='utf-8')