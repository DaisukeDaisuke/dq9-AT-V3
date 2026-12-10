"""Evaluation only. This script reads native AT after predictions exist."""
import pathlib,json,collections,glob
from follow_projection import indices

def get(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8'))
def audit(root):
    root=pathlib.Path(root)
    fs={r['state']['frame']:r['state']['atDraws'] for r in map(json.loads,(root/'native-seeded/frames.jsonl').open(encoding='utf-8'))}
    ws=collections.defaultdict(list)
    camera=[]
    for w in map(json.loads,(root/'native-seeded/writes.jsonl').open(encoding='utf-8')):
        ws[w['frame']].append(hex(w['lr']))
        if w['lr']==0x202de30:camera.append(w['frame'])
    summaries={}
    paths=list(root.glob('project-*.json'))+list(root.glob('dungeon-*-project.json'))+list(root.glob('dungeon-*-anchored.json'))
    for path in sorted(paths):
        d=get(path);masks={};sights=set()
        for p in d['runs']:
            for r in p['frames']:
                f=r['frame'];masks[f]=masks.get(f,0)|int(r['bits'],16)
                if r['new']:sights.add(f)
        lo=d['runs'][0]['lo'];wrong=[f for f,m in masks.items() if fs[f]<lo or not ((m>>(fs[f]-lo))&1)]
        bad=min(wrong,default=None)
        def row(f):
            m=masks[f];vals=list(indices(m,lo));return dict(frame=f,actual=fs[f],count=len(vals),lower=min(vals,default=None),truth=fs[f] in vals,values=vals if len(vals)<=20 else None,previousWriteLRs=ws[f-1])
        summaries[path.name]=dict(frames=len(masks),wrong=len(wrong),firstWrong=bad,firstWrongDetail=row(bad) if bad else None,overestimates=sum(bool(m) and lo+(m&-m).bit_length()-1>fs[f] for f,m in masks.items()),observations=[row(f) for f in sorted(sights)],end=row(max(masks)))
    bursts=[]
    for f in camera:
        if not bursts or f-bursts[-1][-1]>10:bursts.append([])
        bursts[-1].append(f)
    return dict(windows=summaries,camera=dict(total=len(camera),bursts=[dict(first=r[0],last=r[-1],count=len(r)) for r in bursts],before125381=sum(f<125381 for f in camera),after125381=sum(f>=125381 for f in camera)))

if __name__=='__main__':
    root=pathlib.Path(__file__).parent;(root/'projection-audit.json').write_text(json.dumps(audit(root),indent=2),encoding='utf-8')