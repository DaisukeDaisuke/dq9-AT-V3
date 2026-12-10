"""Conditional map-exit gate sensitivity, not a complete live tracker.

Only at a recognized unload, permit an earlier field-POP stop on the final
approach. The observed collision-direction anomaly supplies candidate onset
frames. This experiment assumes no other consumer after the gate; a movement
draw, pickup, etc. would require an independent event edge. This projection
does not carry actor state across a gate; it is for a cleared boundary only.
"""
import json,pathlib
from facing_dag import alternatives
from follow_projection import indices

def exit_candidates(frames,prediction,exit_frame,lookback=90):
    lo=prediction['runs'][0]['lo'];masks={}
    for run in prediction['runs']:
        for r in run['frames']:masks[r['frame']]=masks.get(r['frame'],0)|int(r['bits'],16)
    # Recognition hypothesis: unload within a short terminal approach;
    # permit gate onset at every collision-proxy frame in that window.
    a=alternatives([r['hero'] for r in frames]);gates=[frames[i]['frame'] for i in a if exit_frame-lookback<=frames[i]['frame']<exit_frame]
    frozen=0
    for f in gates:frozen|=masks.get(f,0)
    return dict(exitFrame=exit_frame,gateCandidates=gates,values=list(indices(frozen,lo)),modelComplete=False,provenLower=0)

if __name__=='__main__':
    get=lambda f:json.loads(pathlib.Path(f).read_text(encoding='utf-8'))
    out=exit_candidates(get('second-motion-input.json')['frames'],get('project-facing-dag.json'),100396)
    pathlib.Path('exit-gate-result.json').write_text(json.dumps(out,indent=2),encoding='utf-8');print(out)