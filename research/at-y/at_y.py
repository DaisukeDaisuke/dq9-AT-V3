"""Research-only known-origin Y^G alignment. No target RAM input.
A complete Y branch has a single shared start; masks are compatible with
the legacy at-observation-compiler possibleMask output.
A finite search domain and model coverage are distinct.
"""
import json, math, collections
import numpy as np
A,C,MASK=0x41c64e6d,0x3039,0xffffffff

def jump(seed,n):
    if type(seed) is not int or not 0<=seed<=MASK or type(n) is not int or n<0:
        raise ValueError("invalid origin/index")
    a,b=A,C
    while n:
        if n&1: seed=(a*seed+b)&MASK
        a,b=a*a&MASK,(a*b+b)&MASK
        n>>=1
    return seed

def observations(path):
    """Lua identity token is an ideal recognition hypothesis, not birth proof.
    Ignore internal spawnTable, other fields, and all target AT values.
    """
    last=-1; known={}
    with open(path,encoding="utf-8") as f:
        for line in f:
            x=json.loads(line)
            if set(x)!={"frame","visible"} or type(x["frame"]) is not int or x["frame"]<=last:
                raise ValueError("expected one ordered Lua segment; split rewinds")
            last=x["frame"]; visible=[];seen=set()
            for m in x["visible"]:
                k,sp=m["track"],m["species"]
                if k in seen or known.setdefault(k,sp)!=sp: raise ValueError("invalid track")
                seen.add(k)
                v=m["relativeXYZ"]
                if len(v)!=3 or not all(math.isfinite(t) for t in v): raise ValueError("invalid coordinate")
                visible.append((k,sp,tuple(round(t*4096) for t in v)))
            yield last,visible

def first_tracks(rows):
    seen=set()
    for f,ms in rows:
        for k,sp,xyz in ms:
            if k not in seen:
                seen.add(k);yield f,sp,xyz

def masks(groups):
    """ROM encounter weights, not rounded percentages; known regular groups.
    A missing/unresolved species is treated as unknown by the scanner.
    For unresolved groups use all-ones masks from the legacy compiler instead.
    """
    lut={}
    for g in groups:
        t=[m["id"] for m in g["monsters"] for _ in range(m["weight"])]
        if not t:continue
        for r in range(32768):
            k=math.trunc(len(t)*(r-1)/32767)
            ks=[k]
            if k>0 and (len(t)*(r-1))%32767==0:ks.append(k-1)
            for k in ks:
                if 0<=k<len(t):lut.setdefault(t[k],np.zeros(32768,dtype=bool))[r]=True
                else:
                    # Keep the unresolved outcome for every known species.
                    for sp in set(t):lut.setdefault(sp,np.zeros(32768,dtype=bool))[r]=True
    return lut

def matrix_from_alignments(rows,alignments,count,moves=None):
    """Alignments MUST come from independently generated hypotheses, never
    target birth timestamps or target RNG. Geometry association is conditional."""
    tracks=list(first_tracks(rows));branches=[];moves=moves or {}
    for source in alignments:
        if len(source)<count or len(tracks)<count:raise ValueError("incomplete Y")
        branch=[]
        for j,r in enumerate(source[:count]):
            f,sp,_=tracks[j]
            if (r["first_sight"],r["species"])!=(f,sp):raise ValueError("wrong observation association")
            branch.append(dict(offset=r["offset"],species=sp,moves=moves.get(str(j+1),[])))
        branches.append(branch)
    return branches

def validate(seed,lo,hi,branches,chunk):
    jump(seed,lo)
    if type(hi) is not int or hi<lo or type(chunk) is not int or chunk<1:raise ValueError("invalid domain")
    if not branches or not branches[0]:raise ValueError("explicit Y required")
    length=len(branches[0]);maxd=0
    for b in branches:
        if len(b)!=length:raise ValueError("unequal observation horizons")
        last=0
        for r in b:
            d=r["offset"]
            if type(d) is not int or d<=last:raise ValueError("explicit positive draw order required")
            last=d;maxd=max(maxd,d)
            for d,m,c in r.get("moves",[]):
                if type(d) is not int or d<1 or type(m) is not int or type(c) is not int or not 0<=c<m:raise ValueError("invalid move")
                maxd=max(maxd,d)
    if any([r["species"] for r in b]!=[r["species"] for r in branches[0]] for b in branches):raise ValueError("mismatched observation order")
    return length,maxd

def raw_chunk(seed,lo,n,maxd):
    raw=np.empty(n+maxd,dtype=np.uint16);state=jump(seed,lo)
    for k in range(len(raw)):
        raw[k]=(state>>16)&32767;state=(state*A+C)&MASK
    return raw

def scan_fixed(seed,lower,upper,branches,lut,chunk_size=262144):
    length,maxd=validate(seed,lower,upper,branches,chunk_size)
    history=[0]*length;by_branch=[0]*len(branches);hits=[]
    for lo in range(lower,upper+1,chunk_size):
        n=min(chunk_size,upper-lo+1);raw=raw_chunk(seed,lo,n,maxd)
        alive=[np.arange(n,dtype=np.int64) for _ in branches]
        for j in range(length):
            union=np.zeros(n,dtype=bool)
            for i,b in enumerate(branches):
                r=b[j];ids=alive[i]
                if r["species"] in lut:ids=ids[lut[r["species"]][raw[ids+r["offset"]]]]
                for d,m,c in r.get("moves",[]):ids=ids[raw[ids+d]%m==c]
                alive[i]=ids;union[ids]=True
            history[j]+=int(union.sum())
        hits.extend(lo+int(x) for x in np.flatnonzero(union))
        for i,ids in enumerate(alive):by_branch[i]+=len(ids)
    return dict(domain=[lower,upper],tested=upper-lower+1,candidateStarts=hits,history=history,
                branchCounts=by_branch,modelComplete=False,outsideDomainUnresolved=True,
                currentAtRecovered=False,method="whole-Y-translation")

def scan_windows(seed,lo,hi,branches,ends,lut,drift,jump_limit,chunk=262144):
    """Alternative experiment, not whole-Y global translation.
    One shift per block, first block anchored, branch changes only at block
    boundaries. No independent row wiggle. Return possible terminal shifts;
    they are not current AT states. All bounds are conditional."""
    length,maxd=validate(seed,lo,hi,branches,chunk)
    if not 0<=drift<=31 or not 0<=jump_limit<=2*drift:raise ValueError("invalid drift")
    if not ends or ends[-1]!=length or any(a>=b for a,b in zip([0]+ends,ends)):raise ValueError("invalid block endpoints")
    if min([r["offset"] for b in branches for r in b]+[d for b in branches for r in b for d,_,_ in r.get("moves",[])])<=drift:raise ValueError("negative offset possible")
    # This compact DP merges histories with the same shift, so require that
    # every allowed cross-block transition preserves draw order.
    for j in ends[:-1]:
        if min(b[j]["offset"] for b in branches)-max(b[j-1]["offset"] for b in branches)<=jump_limit:
            raise ValueError("cross-block order requires a branch-aware DP")
    width=2*drift+1;allbits=np.uint64((1<<width)-1)
    counts=[0]*len(ends);hits=[];shifts=[]
    for start in range(lo,hi+1,chunk):
        n=min(chunk,hi-start+1);raw=raw_chunk(seed,start,n,maxd+drift)
        ids=np.arange(n,dtype=np.int64);reachable=np.full(n,np.uint64(1<<drift),dtype=np.uint64);j0=0
        for g,j1 in enumerate(ends):
            allowed=reachable.copy()
            if g:
                for d in range(1,jump_limit+1):
                    allowed|=reachable<<d;allowed|=reachable>>d
                allowed&=allbits
            nxt=np.zeros(len(ids),np.uint64)
            for d in ([0] if not g else range(-drift,drift+1)):
                bit=np.uint64(1<<(d+drift));active=(allowed&bit)!=0
                if not active.any():continue
                pool=np.flatnonzero(active);a=ids[pool];good=np.zeros(len(a),bool)
                for branch in branches:
                    ok=np.ones(len(a),bool)
                    for r in branch[j0:j1]:
                        if r["species"] in lut:ok&=lut[r["species"]][raw[a+r["offset"]+d]]
                        for off,mod,choice in r.get("moves",[]):ok&=raw[a+off+d]%mod==choice
                    good|=ok
                nxt[pool[good]]|=bit
            valid=nxt!=0;ids=ids[valid];reachable=nxt[valid];counts[g]+=len(ids);j0=j1
        hits.extend(start+int(x) for x in ids);shifts.extend(int(x) for x in reachable)
    return dict(domain=[lo,hi],tested=hi-lo+1,blocks=ends,drift=drift,jumpLimit=jump_limit,
                history=counts,candidates=hits,terminalShiftMasks=shifts,modelComplete=False,
                outsideDomainUnresolved=True,currentAtRecovered=False)

def multiset_prefix(draws,counts,limit_states=2000000):
    """Lower bound with unknown birth order and distinct draws.
    Conditional on empty entry, natural births, >=2 draws per birth."""
    size=1;axes=[]
    for sp,c in sorted(counts.items()):
        if c:axes.append((sp,c,size));size*=c+1
    if size>limit_states:return None
    if size==1:return 0
    masks=[]
    for sp,c,stride in axes:
        mask=0;block=(1<<(stride*c))-1
        for off in range(0,size,stride*(c+1)):mask|=block<<off
        masks.append((sp,stride,mask))
    goal=1<<(size-1);prevprev=prev=1
    for i,eligible in enumerate(draws,1):
        cur=prev
        if i>=2:
            for sp,stride,mask in masks:
                if sp in eligible:cur|=(prevprev&mask)<<stride
        if cur&goal:return i
        prevprev,prev=prev,cur
    return None

def conditional_lower(rows,seed,lut,entry_lower=0,max_draws=1000000):
    """Do not turn a sighting or unknown time interval into a proven bound.
    Returns a conditional minimum absolute index, never an upper bound."""
    draws=[];state=jump(seed,entry_lower);n=entry_lower;bound=entry_lower
    supply=collections.Counter();seen=set();counts=collections.Counter()
    for frame,visible in rows:
        changed=False
        for k,sp,_ in visible:
            if k in seen:continue
            if sp not in lut:raise ValueError("unknown natural species")
            seen.add(k);counts[sp]+=1;changed=True
        if changed:
            def extend():
                nonlocal n,state
                if n>=max_draws:raise ValueError("incomplete lower-bound scan")
                n+=1;state=(state*A+C)&MASK;r=(state>>16)&32767
                eligible={sp for sp,m in lut.items() if m[r]};draws.append(eligible);supply.update(eligible)
            while n<entry_lower+2*len(seen) or any(supply[s]<c for s,c in counts.items()):extend()
            have=collections.Counter()
            for i,eligible in enumerate(draws,1):
                have.update(eligible)
                if i>=2*len(seen) and all(have[s]>=c for s,c in counts.items()):
                    weak=entry_lower+i;break
            if math.prod(c+1 for c in counts.values())<=2000000:
                b=multiset_prefix(draws,counts)
                while b is None:
                    extend();b=multiset_prefix(draws,counts)
                bound=max(bound,entry_lower+b)
            else:bound=max(bound,weak)
        yield dict(frame=frame,tracks=len(seen),conditionalLower=bound,
                   provenLower=0,upper=None,currentAtRecovered=False)
