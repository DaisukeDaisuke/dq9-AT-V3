"""Evaluation only: join forecasts to native AT and actor snapshots."""
import argparse,json,math,pathlib,collections

def xyz(m):return tuple(((v+2**31)%2**32-2**31)/4096 for v in m['xyzRaw'][::2])

def match(native,actors,tol):
    if len(native)!=len(actors):return False
    def go(i,used):
        if i==len(native):return True
        sp,q=native[i]
        return any(j not in used and sp in a[2] and math.dist(q,a[3:])<=tol and go(i+1,used|{j}) for j,a in enumerate(actors))
    return go(0,set())

def audit(native,prediction,tol=.15):
    d=json.loads(pathlib.Path(prediction).read_text(encoding='utf-8'))
    rows=collections.defaultdict(list);actors=collections.defaultdict(set);values=collections.defaultdict(set)
    for run in d['runs']:
        for x in run['frames']:
            f=x['frame'];rows[f].extend(x.get('joint',[]));values[f].update(x['values']);actors[f].update(tuple(a) for a in x['actors'])
    if not values:raise ValueError('empty forecast')
    joint_requested=any('joint' in x for run in d['runs'] for x in run['frames'])
    actual={r['state']['frame']:r for line in pathlib.Path(native).open(encoding='utf-8') if (r:=json.loads(line)) and r['state']['frame'] in values}
    missing=[];joint_missing=[];hidden=hidden_hit=0;births=[];seen=set()
    for f in sorted(values):
        r=actual[f];at=r['state']['atDraws'];ms=r['actors']['monsters']
        if at not in values[f]:missing.append(f)
        if joint_requested and not any(v==at and match([(a['species'],xyz(a)) for a in ms],m,tol) for v,m in rows[f]):joint_missing.append(f)
        for a in ms:
            key=(a['ptr'],a['instance'],a['species']);q=xyz(a);ds=[math.dist(q,b[3:]) for b in actors[f] if b[2]==a['species']];dist=min(ds,default=None)
            if not a['encLuaVisible']:
                hidden+=1;hidden_hit+=dist is not None and dist<=tol
            if key not in seen and f>d['syncFrame']:births.append(dict(frame=f,species=a['species'],xz=q,visible=a['encLuaVisible'],predictionDistance=dist))
            seen.add(key)
    end=max(values)
    return dict(frames=len(values),atMisses=missing,jointMisses=joint_missing if joint_requested else None,maxCandidates=max(map(len,values.values())),endFrame=end,endAT=actual[end]['state']['atDraws'],endCandidates=sorted(values[end]),hiddenActorFrames=hidden,hiddenActorHits=hidden_hit,newBirths=births)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('native');p.add_argument('output');p.add_argument('predictions',nargs='+');a=p.parse_args()
    out={pathlib.Path(x).name:audit(a.native,x) for x in a.predictions};pathlib.Path(a.output).write_text(json.dumps(out,indent=2),encoding='utf-8')
    for n,r in out.items():print(n,r['frames'],len(r['atMisses']),None if r['jointMisses'] is None else len(r['jointMisses']),r['endCandidates'],r['hiddenActorHits'],r['hiddenActorFrames'],r['newBirths'])
