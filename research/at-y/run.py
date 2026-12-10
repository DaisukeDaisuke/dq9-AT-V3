"""CLI for the research engine. JSON observations/matrices remain local."""
import argparse,json,time
from at_y import observations,masks,matrix_from_alignments,scan_fixed,scan_windows,conditional_lower

p=argparse.ArgumentParser()
p.add_argument("observations");p.add_argument("rom_data")
p.add_argument("--zone",required=True,type=int);p.add_argument("--seed",required=True,type=lambda s:int(s,0))
p.add_argument("--lower",required=True,type=int);p.add_argument("--upper",required=True,type=int)
p.add_argument("--alignments",nargs="+");p.add_argument("--count",type=int);p.add_argument("--moves")
p.add_argument("--blocks",type=int,nargs="+");p.add_argument("--drift",type=int,default=0)
p.add_argument("--jump-limit",type=int,default=0);p.add_argument("--out",required=True)
p.add_argument("--lower-bound-only",action="store_true")
a=p.parse_args()
rows=list(observations(a.observations))
groups=[g for s in json.load(open(a.rom_data,encoding="utf-8"))["sections"] if s["zone_id"]==a.zone for g in s["groups"]]
if not groups:raise ValueError("missing encounter groups")
lut=masks(groups);t=time.monotonic()
if a.lower_bound_only:
    result=dict(history=list(conditional_lower(rows,a.seed,lut,a.lower,a.upper)),modelComplete=False)
else:
    if not a.alignments or not a.count:raise ValueError("explicit matrices and count required")
    alignments=[json.load(open(x,encoding="utf-8")) for x in a.alignments]
    moves=json.load(open(a.moves,encoding="utf-8")) if a.moves else None
    branches=matrix_from_alignments(rows,alignments,a.count,moves)
    result=scan_windows(a.seed,a.lower,a.upper,branches,a.blocks,lut,a.drift,a.jump_limit) if a.blocks else scan_fixed(a.seed,a.lower,a.upper,branches,lut)
    result["branches"]=branches
result["seconds"]=time.monotonic()-t
with open(a.out,"w",encoding="utf-8") as f:json.dump(result,f,indent=2)
print(json.dumps({k:v for k,v in result.items() if k not in ("candidateStarts","candidates","terminalShiftMasks","branches","history")}))
