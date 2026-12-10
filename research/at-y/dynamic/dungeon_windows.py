"""Test distinct scene hypotheses derived from visible movement discontinuities.

Window boundary candidates come from recognizable warp / return events.
Hero XYZ and visible species/track/XZ are ideal recognition proxies. No
hidden actor data, AT or native table is used in inputs. Run all static
sections whose species sets can explain a window. Empty initial actor
registry, consecutive native frame grid and nominal timing are hypotheses.
"""
import json,pathlib,sys,math
from follow_projection import Following
ROOT=pathlib.Path(__file__).parent
def read(p):return [json.loads(l) for l in pathlib.Path(p).open(encoding='utf-8')]
def signed(x):return (x if x<2**31 else x-2**32)/4096
def inputs():
    # ROM parser and static graph export from earlier experiments.
    sys.path.insert(0,'/mnt/data/story_work/firstfield_eval/dq9-at-engine')
    from rom import Rom,instructions
    d=json.loads(pathlib.Path('/mnt/data/story_work/firstfield_eval/game-data.json').read_text(encoding='utf-8'))
    params={str(v[0]):dict(moveType=v[3]&7,speed=(v[3]>>3)&7,detection=(v[3]>>6)&7) for op,v in instructions(Rom('/mnt/data/story_work/dq9.nds').read('data/prm/fld_mons_data.bin')) if op==101}
    hero={x['actors']['frame']:list(map(signed,x['actors']['playerRaw'])) for x in read(ROOT/'native-seeded/frames.jsonl')}
    rows=[]
    for x in read(ROOT/'native-seeded/lua/enc_jp-visible.jsonl'):
        f=x['frame'];p=hero[f]
        rows.append(dict(frame=f,hero=p,visible=[dict(track=m['track'],species=m['species'],xz=[p[0]+m['relativeXYZ'][0],p[2]+m['relativeXYZ'][2]]) for m in x['visible']]))
    for start,end in [(112970,113716),(113717,114696),(118749,119188),(120467,121086),(122385,123359)]:
        fs=[r for r in rows if start<=r['frame']<=end];sps={m['species'] for r in fs for m in r['visible']}
        for zone in (7102,7103,7104):
            gs=next(s['groups'] for s in d['sections'] if s['zone_id']==zone);allowed={m['id'] for g in gs for m in g['monsters']}
            if not sps or not sps<=allowed:continue
            nodes=d['graphs'][d['maps'][str(zone)]['graph']]['nodes']
            data=dict(zone=zone,nodes=nodes,groups=gs,fieldParams={str(k):params[str(k)] for k in allowed},frames=fs)
            p=ROOT/f'dungeon-{start}-{zone}-input.json';p.write_text(json.dumps(data),encoding='utf-8');yield p,data

if __name__=='__main__':
    for p,d in inputs():
        runs=[]
        for ph in (0,1):
            s=Following(d,0x2f6f2,1800,8000,walk=True,turn=True,activation_delay_ticks=60)
            runs.append(s.follow(ph,timing=True))
        name=p.name.replace('-input','-project');(ROOT/name).write_text(json.dumps(dict(modelComplete=False,provenLower=0,runs=runs)),encoding='utf-8')
        print(name,[(r['frames'][-1]['frame'],r['frames'][-1]['count'],r['seconds']) for r in runs],flush=True)