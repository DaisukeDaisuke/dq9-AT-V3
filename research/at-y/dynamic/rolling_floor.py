"""Reversible priority ledger. Never treats an incomplete Y model as proof."""
import json,pathlib
from lower_dag import Epoch,Draws

ROOT=pathlib.Path(__file__).resolve().parent

def model_lower(rows,anchor,upper):
    values=[(a+r['G'],a) for r in rows for a in r['starts'] if a>=anchor]
    if not values:return None,0
    # The unchecked suffix a>upper cannot have terminal a+G<upper+1.
    return min(min(x[0] for x in values),upper+1),len({x[1] for x in values})

def by_frame(result):
    out={}
    for run in result['runs']:
        for h in run['history']:out.setdefault(h['frame'],[]).extend(h['rows'])
    return out

def rolling(obs,sections,models,seed=0x2f6f2,initial_floor=0,enabled=()):
    """All observations replayed on invalidation; exact DAG results are cached.

    Epoch bases are set only at a map unload/re-entry. Model anchors are set
    once at the actual start frame of each local Y window using the floor
    preceding that window. Do not advance the anchor as G grows.
    """
    floor=initial_floor;cur=None;epoch=None;draw=Draws(seed);anchors={};out=[]
    for row in obs:
        for name,model in models.items():
            if name in enabled and name not in anchors and model['startFrame']<=row['frame']:
                anchors[name]=floor
        if cur!=row['epoch']:
            groups=[g for s in sections if s['zone_id'] in row['zoneCandidates'] for g in s['groups']]
            epoch=Epoch(floor,groups,draw);cur=row['epoch']
        before=floor
        relaxed=epoch.observe(row['track'],row['species'])
        if relaxed is None:continue
        floor=max(floor,relaxed['floor']);proposals=[]
        for name,model in models.items():
            if name not in enabled or row['frame'] not in model['rows']:continue
            anchor=anchors[name]
            v,n=model_lower(model['rows'][row['frame']],anchor,model['upper'])
            proposals.append(dict(model=name,anchor=anchor,candidates=n,lower=v))
            if v is not None:floor=max(floor,v)
        out.append(dict(row,floor=floor,relaxedFloor=relaxed['floor'],proposals=proposals))
    return out

def recover(obs,sections,models,seed=0x2f6f2,initial_floor=0,enabled=()):
    """If an explored model becomes empty, stop relying on its priorities.

    Emptiness in a bounded, incomplete model is not proof of inconsistency
    of the game. Recompute all downstream anchors from stored observations.
    No silent restoration of a disproved model or destruction of old range.
    """
    active=set(enabled);invalidated=[]
    while True:
        rows=rolling(obs,sections,models,seed,initial_floor,active)
        bad=[(row['frame'],p['model']) for row in rows for p in row['proposals'] if p['candidates']==0]
        if not bad:return dict(rows=rows,active=sorted(active),invalidated=invalidated)
        f,name=min(bad);active.remove(name);invalidated.append(dict(frame=f,model=name,reason='explored-model-empty'))

if __name__=='__main__':
    from evaluate_follow import audit,write
    def get(p):return json.loads(p.read_text(encoding='utf-8'))
    obs=get(ROOT/'observations.json');sections=get(ROOT/'groups.json');seg=get(ROOT/'scene-epochs.json')
    second=ROOT/'second-hero-timing.json'
    if not second.exists():second=ROOT/'../lr_audit/second-hero-timing.json'
    models={'second-timing':dict(rows=by_frame(get(second)),upper=4000,startFrame=98800),
            'third-postbattle':dict(rows=by_frame(get(ROOT/'third-postbattle-turn.json')),upper=6000,startFrame=110700)}
    results={'source-relaxation':rolling(obs,sections,models),
             'priority-both':rolling(obs,sections,models,initial_floor=1800,enabled=tuple(models)),
             'rollback-second':rolling(obs,sections,models,initial_floor=0,enabled=('third-postbattle',)),
             'rollback-all':rolling(obs,sections,models)}
    attempted=dict(models,**{'third-prebattle':dict(rows=by_frame(get(ROOT/'third-prebattle-wide.json')),upper=6000,startFrame=109688)})
    recovery=recover(obs,sections,attempted,initial_floor=1800,enabled=tuple(attempted))
    assert recovery['rows']==results['priority-both']
    write(ROOT/'recovery-results.json',recovery)
    write(ROOT/'rolling-results.json',results)
    a=audit(ROOT/'native-seeded',obs,results,seg);write(ROOT/'rolling-audit.json',a)
    for i,t in enumerate(a['truth']):
        print(t['frame'],t['actual'],*[results[k][i]['floor'] for k in results],results['priority-both'][i]['proposals'])
    print(a['checks'])