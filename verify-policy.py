"""Verify processed data; no original blog Markdown is needed."""
import json,itertools
from pathlib import Path
def read(p): return json.loads(Path(p).read_text(encoding="utf-8"))
p=read("shape-conflict-policy.json")
enc=read("enc.json")
cat=read("encounter-catalog.json")
assert len(set(p["mapIds"]))==149 and len(enc["main"])==223
assert p["schemaVersion"]==1 and len(p["romKey"])==64
assert set(enc["main"])==set(cat["tables"])
for k,v in enc["main"].items():
    assert v["name"]==cat["tables"][k]["name"]
    assert "toString" not in v
    assert [(r["monsterId"],r["monsterName"],float(r["percent"])) for r in v["data"] if not r["trapMonster"] and float(r["percent"])>0]==[(r["id"],r["name"],r["weight"]) for r in cat["tables"][k]["spawn"]]
for k,v in p["maps"].items():
    assert int(k) in p["mapIds"]
    for field in ["required","conditional","registered","incomplete"]:
        assert len(set(map(tuple,v[field])))==len(v[field])
        assert all(len(x)==2 and x[0]<x[1] for x in v[field])
assert set(tuple(x) for v in p["maps"].values() for x in v["required"])=={(1,3),(285,286)}
assert sum(len(v["required"]) for v in p["maps"].values())==4
assert len(set(tuple(x) for v in p["maps"].values() for x in v["incomplete"]))==31
assert sum(len(v["incomplete"]) for v in p["maps"].values())==38
assert p["maps"].get("7402") is None
assert p["registeredCandidates"]["7102"]==[4,7,9,20,30,43]
print("149-map conflict policy; 223 corrected encounter tables; 4 exact map-pairs; 31 incomplete species-pairs (38 map-pairs)")
