"""Evaluation-only full-prefix comparison for both local Y windows."""
import json,pathlib
from rolling_floor import by_frame

P=pathlib.Path(__file__).resolve().parent
def get(p):return json.loads(p.read_text(encoding='utf-8'))

def check(result,truth,base,anchor):
    rows=by_frame(result);prefix=[];out=[]
    for t in truth:
        if t['frame'] not in rows:continue
        prefix.append(t['birthAT']-base)
        r=rows[t['frame']];valid=[x for x in r if base in x['starts'] and [b[1] for b in x['binds']]==prefix and x['G']==t['actual']-base]
        values=[(a+x['G'],a) for x in r for a in x['starts'] if a>=anchor]
        out.append(dict(frame=t['frame'],birthG=prefix[-1],captureG=t['actual']-base,actual=t['actual'],correctPrefixAndCapture=bool(valid),candidateCount=len({x[1] for x in values}),conditionalLower=min((x[0] for x in values),default=None)))
    return out

if __name__=='__main__':
    truth=get(P/'native-audit.json')['truth'];second=P/'second-hero-timing.json'
    if not second.exists():second=P/'../lr_audit/second-hero-timing.json'
    result={'second':check(get(second),truth,2332,1800),
            'thirdPostBattle':check(get(P/'third-postbattle-turn.json'),truth,3612,2397)}
    assert len(result['second'])==len(result['thirdPostBattle'])==6
    assert all(x['correctPrefixAndCapture'] for rows in result.values() for x in rows)
    (P/'postbattle-audit.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(result)