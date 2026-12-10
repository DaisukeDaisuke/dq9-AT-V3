"""Separate ideal-observation extraction from native truth audit."""
import json,collections,pathlib,math
from lower_dag import run,Draws

ROOT=pathlib.Path(__file__).resolve().parent
def read(p):return [json.loads(x) for x in p.open(encoding='utf-8')]
def write(p,x):p.write_text(json.dumps(x,indent=2,ensure_ascii=False),encoding='utf-8')
def signed(x):return (x if x<2**31 else x-2**32)/4096

def extract(native):
    # Map scene labels are ideal recognition proxies, not exact zone IDs.
    # The two dungeon visits may include several floors. Keep the entire
    # dungeon visit as one epoch, even across combat and floor transitions.
    scenes={0x1821:[20001],0x1022:[7102,7103,7104]}
    obs=[];seen=set();segments=[];epoch=0;previous=None
    for a,b in zip(read(native/'frames.jsonl'),read(native/'lua/enc_jp-visible.jsonl'),strict=True):
        f=a['actors']['frame'];assert f==b['frame']
        raw=a['actors']['mapRaw'];scene=(raw&~0x400) if raw!=0x7fff else raw
        if scene!=previous:
            if scene in scenes:epoch+=1
            segments.append(dict(frame=f,scene=hex(scene),epoch=epoch));previous=scene
        for m in b['visible']:
            if m['track'] in seen:continue
            seen.add(m['track'])
            if scene not in scenes:raise ValueError('unknown visible map; preserve unresolved evidence')
            obs.append(dict(frame=f,epoch=epoch,track=m['track'],species=m['species'],zoneCandidates=scenes[scene]))
    return obs,segments

def audit(native,obs,results,segments):
    # Open actual state only AFTER inference. Verify complete LCG chain.
    frames={r['state']['frame']:r for r in read(native/'frames.jsonl')}
    writes=[w for w in read(native/'writes.jsonl') if w['address']==0x20eee90]
    at=1752142991;index=2325;draws=Draws(0x2f6f2)
    assert draws.at(index)==(at>>16)&32767 and draws.s==at
    by_index={}
    for w in writes:
        nxt=(at*0x41c64e6d+0x3039)&0xffffffff
        assert w['old']==at and w['written']==nxt and w['lcg'] and not w['patched']
        at=nxt;index+=1;by_index[index]=w
    assert at==frames[max(frames)]['state']['at'] and index==frames[max(frames)]['state']['atDraws']
    births={}
    for f,r in frames.items():
        for m in r['actors']['monsters']:
            births.setdefault((m['ptr'],m['instance'],m['species']),(f,r['state']['atDraws'],m['spawnTable'],m['xyzRaw']))
    visible={r['frame']:r['visible'] for r in read(native/'lua/enc_jp-visible.jsonl')}
    truth=[]
    for o in obs:
        f=o['frame'];r=frames[f];m=next(m for m in visible[f] if m['track']==o['track']);h=list(map(signed,r['actors']['playerRaw']));q=[h[0]+m['relativeXYZ'][0],h[2]+m['relativeXYZ'][2]]
        matches=[v for v in r['actors']['monsters'] if v['species']==m['species'] and math.dist(q,[signed(v['xyzRaw'][0]),signed(v['xyzRaw'][2])])<1e-6]
        assert len(matches)==1
        v=matches[0];bf,bi,tab,xyz=births[v['ptr'],v['instance'],v['species']]
        calls=[by_index.get(bi-1),by_index.get(bi)]
        natural=all(w and w['lr']==0x2031eb4 for w in calls) and calls[-1]['frame']==bf-1
        truth.append(dict(**o,actual=r['state']['atDraws'],birthFrame=bf,birthAT=bi,table=tab,naturalPair=natural,movedXZ=math.dist(q,[signed(xyz[0]),signed(xyz[2])])))
    # Independent frame-by-frame floor verification (including gaps/battles).
    checks={}
    for key,rows in results.items():
        it=iter(rows);n=next(it,None);floor=0;violations=[];decreases=[];checks_count=0
        for f,r in frames.items():
            while n is not None and n['frame']<=f:
                if n['floor']<floor:decreases.append(f)
                floor=n['floor'];n=next(it,None)
            if floor>r['state']['atDraws']:violations.append(f)
            checks_count+=1
        checks[key]=dict(frames=checks_count,violations=violations,decreases=decreases,finalFloor=floor)
    return dict(traceCount=len(writes),startAT=2325,endAT=index,resetCount=frames[max(frames)]['state']['atResets'],callers=dict(collections.Counter(hex(w['lr']) for w in writes)),truth=truth,checks=checks,segments=[dict(s,actual=frames[s['frame']]['state']['atDraws']) for s in segments])

if __name__=='__main__':
    native=ROOT/'native-seeded';obs,segments=extract(native);write(ROOT/'observations.json',obs);write(ROOT/'scene-epochs.json',segments)
    if (ROOT/'groups.json').exists():sections=json.loads((ROOT/'groups.json').read_text(encoding='utf-8'))
    else:
        sections=json.loads((ROOT/'../../firstfield_eval/game-data.json').read_text(encoding='utf-8'))['sections']
        sections=[s for s in sections if s['zone_id'] in (20001,7102,7103,7104)];write(ROOT/'groups.json',sections)
    results={'origin0':run(obs,sections,0x2f6f2,0),'assumed1800':run(obs,sections,0x2f6f2,1800),'conditional2390':run(obs,sections,0x2f6f2,1800,(2,2390))};write(ROOT/'lower-results.json',results)
    result=audit(native,obs,results,segments);write(ROOT/'native-audit.json',result)
    print('checks',result['checks']);print('natural pairs',sum(x['naturalPair'] for x in result['truth']),len(result['truth']))
    for i,t in enumerate(result['truth']):print(t['frame'],t['epoch'],t['species'],t['actual'],*[results[k][i]['floor'] for k in results])