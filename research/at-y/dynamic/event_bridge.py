"""Candidate translation at a certified cleared-state boundary.

An exact event cost preserves the holes in the absolute AT bitset. A bounded
unknown cost is a union of translated sets. An unbounded cost deliberately
returns a suffix, never a finite search claimed to cover all later indices.
Caller must establish seed continuity, reset of field state and event timing.
Do not add an event cost to a Y that already counts the same calls.
"""
from dataclasses import replace

def advance_cost(states, cost):
    """Fixed AT-only event at a known same-map transition boundary.

    This changes only G; no actor or history reset. Do not use this for
    battle/unload/other state-changing events or calls already counted in Y.
    """
    if type(cost) is not int or cost<0:raise ValueError('invalid event cost')
    return {replace(s,G=s.G+cost):mask for s,mask in states.items()}

def translate(bits, minimum, maximum=None):
    if bits<0 or minimum<0 or (maximum is not None and maximum<minimum):
        raise ValueError('invalid domain')
    if not bits:return dict(bits=0,suffix=None)
    if maximum is None:
        return dict(bits=0,suffix=(bits&-bits).bit_length()-1+minimum)
    # Contiguous shift union in O(log(maximum-minimum+1)) big-int operations.
    n=maximum-minimum+1;block=bits;result=0;offset=0;length=1
    while n:
        if n&1:result|=block<<offset;offset+=length
        n>>=1
        if n:block|=block<<length;length*=2
    return dict(bits=result<<minimum,suffix=None)

def shake_calls(amplitude,duration):
    """Exact for one camera, unfrozen, uninterrupted positive-duration shake.

    UpdateCamera_0202e0a4 decreases by 33 before consuming rand()%4.
    Overlaps, frozen flag, disabled updates and event recognition need separate
    state. This does NOT classify the story's bursts into named events.
    """
    if amplitude<0 or duration<0:raise ValueError('invalid duration/amplitude')
    if duration==0:raise ValueError('setter does not start a zero-duration shake')
    n=0
    while duration>33:
        duration-=33;amplitude-=33*amplitude//duration
        n+=amplitude>0
    return n