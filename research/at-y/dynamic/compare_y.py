"""Evaluation-only join. Never imported by the source-derived solver."""
import argparse,json,math,pathlib,collections
def read(p):return [json.loads(l) for l in pathlib.Path(p).read_text(encoding='utf-8').splitlines()]
def signed(x):return (x if x<2**31 else x-2**32)/4096
def compare(run,prediction,start):
    run=pathlib.Path(run);rows=read(run/'frames.jsonl');by={r['state']['frame']:r for r in rows};base=by[start]['state']['atDraws']
    births={};seen=set();observations=[];expected={}
    for r in rows:
        if r['state']['frame']<start:continue
        for m in r['actors']['monsters']:
            births.setdefault((m['ptr'],m['instance'],m['species']),(r['state']['frame'],r['state']['atDraws']-base,list(map(signed,m['xyzRaw']))))
    trace=[r for r in read(run/'writes.jsonl') if r['address']==0x20eee90 and r.get('lcg') and start<=r['frame']<max(by)]
    predicted=json.loads(pathlib.Path(prediction).read_text(encoding='utf-8'))
    for r in read(run/'lua/enc_jp-visible.jsonl'):
        f=r['frame'];ac=by[f]['actors'];hero=list(map(signed,ac['playerRaw']))
        for m in r['visible']:
            k=m['track']
            if k in seen:continue
            seen.add(k);xyz=[a+b for a,b in zip(hero,m['relativeXYZ'])]
            matches=[a for a in ac['monsters'] if a['species']==m['species'] and math.dist(xyz,list(map(signed,a['xyzRaw'])))<1e-5]
            if len(matches)!=1:raise ValueError('audit association ambiguous')
            a=matches[0];birth,G,position=births[a['ptr'],a['instance'],a['species']]
            at_birth=[x for x in trace if x['frame']==birth-1]
            if not at_birth or at_birth[-1]['lr']!=0x2031eb4:raise ValueError('birth species draw not final write')
            actualG=by[f]['state']['atDraws']-base;branches=[];expected[k]=G
            for phase in predicted['runs']:
                h=next((h for h in phase['history'] if h['track']==k),None)
                if h is None:continue
                valid=[row for row in h['rows'] if base in row['starts']]
                branches.append(dict(phase=phase['phase'],count=h['count'],trueStartDraws=sorted({x['binds'][-1][1] for x in valid}),trueStartG=sorted({x['G'] for x in valid}),truePathRetained=any(x['G']==actualG and {b[0]:b[1] for b in x['binds']}==expected for x in valid),geometryDraws=h.get('geometryCompatibleDraws',[])))
            observations.append(dict(track=k,species=m['species'],frame=f,birthFrame=birth,birthDraw=G,captureG=actualG,movedXZ=math.dist(position[::2],xyz[::2]),predicted=branches))
    return dict(entryFrame=start,entryAT=base,traceCounts=dict(collections.Counter(hex(x['lr']) for x in trace)),observations=observations)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('run');p.add_argument('prediction');p.add_argument('start',type=int);p.add_argument('output');a=p.parse_args()
    pathlib.Path(a.output).write_text(json.dumps(compare(a.run,a.prediction,a.start),indent=2),encoding='utf-8')
