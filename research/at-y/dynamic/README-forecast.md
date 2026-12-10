# Known-index forward Y-DAG (2026-12-10)

Question: once AT is known, can the same map's DAG predict the invisible
actors and advance the candidate set before any subsequent monster sighting?
This is a conditional forecast experiment, NOT a fresh AT identification.
Use the existing private native replay for verification after predictions.

The oracle index is supplied at a single synchronization point to represent
a hypothetical successful identification. No true start, hidden actor,
native timer, or future visible monster enters the solver. At the anchor,
intersect each existing (state,G,start-mask) separately with the known
absolute index; do not discard distinct future states that project to the
same AT. Future hero XYZ is supplied as a planned route hypothesis (here
the ideal recorded trajectory); this is not an online controller or a
demonstration that the trajectory can be predicted from video. The input
constructor itself strips future monster sightings before building caches.
The base model remains available. Both update phases tested.

## Source-based movement

JPN v4 language-server/clangd 23.1.0 status ready; incoming call query for
func_02078e60 returned func_02076df4 and func_02078d84. Source:
func_02076d5c state0 >1000ms; func_02076df4 idle >4000ms and first flag;
func_02078e60 lines 88..149: first selection of own node sets flag 0x40
without RNG unless occupied (blocked, no draw); later eligible free neighbors
filtered by table mask and node order, rand()%count even if count=1, immediate
cached node change; func_02076fdc enter walk fails if distance <1; stateTime
reset only on successful transition (func_02076ccc). Thus failed first walk
at the own node may consume a movement draw on the next eligible update.
func_020771fc returns to idle on arrival. Approximate ordinary movement only,
not all move types/detection/ground collision. Effective delta assumed
33..34ms for new wait intervals, not a verified lag envelope. Existing
aged actors whose first-walk state was not modeled are marked unresolved
and use a stationary witness, rather than restarting their first wait.

## Held-out results

All frame ranges inclusive; XZ tolerance .15. Forecast on the full preceding
observed prefix, then no further monsters. Native snapshot truth only in
audit_forecast.py. Existing 38,200-frame v7 logs reused. Attempted fresh
per-frame movement RAM replay from F100000 exceeded the 120-second execution
limit before obtaining actor timer snapshots; no claims about exact native
flag/timer values are based on that attempt.

| Window | Known AT | Forecast frames | Baseline AT misses | Ordinary-walk AT misses | Baseline joint misses | Ordinary-walk joint misses |
|---|---:|---:|---:|---:|---:|---:|
| Postbattle F111618..111959 | 3784 | 342 | 39 | 0 | 99 | 43 |
| Second field F100113..100395 | 2589 | 283 | 55 | 55 | not measured | 109 |

Joint match: same modeled start/state must contain the actual AT, same actor
count and one-to-one species/XZ matching. Not a comparison of internal node,
timers, direction or flags. Postbattle first AT miss previously F111918
(after movement LR 0x02079ed8 at F111917); new model contains true AT all
342 frames, at most 2 distinct current indices and 12 total modeled branches
across phases. Final candidate set {3894}, native 3894; baseline {3912,3913}.
First attempt at enabling movement incorrectly restarted older actors at
anchor and produced 238 misses: corrected by not resetting unknown old
movement history. The corrected model still has joint misses, including
unload/despawn; this is not a fully correct hidden state reconstruction.

Postbattle new offscreen birth F111860 species32, XZ(48,39), predicted node43.
Individual offscreen species/XZ projection hits 418/418 actor-frames vs
368/418 baseline. Different individual hits need not be from one joint state;
the joint match is 299/342 vs 243/342. Second window F100263 new offscreen
birth species23 XZ(33,38) predicted exactly by both, ordinary individual hits
262/311 vs 241/311; actual exit AT2706 remains absent from {2734,2735,2736}.
Do not use a coincident final AT alone as evidence of correct full history.

## Events and boundaries

advance_cost applies a known, AT-only event at an explicitly supplied
same-map boundary without resetting actors or masks. Existing translate
handles cleared map boundaries and unknown intervals/suffixes.
Predictive accepts sparse initial_candidates and optional events
(frame -> cost), avoiding re-expansion to a dense range if the premise
is justified. Never double-count AT calls or collapse unknown costs.
Native 508 camera calls form 42 bursts of 8, four of 17, four of 26.
These fixed-length patterns favor per-recognized-event costs, not a new
natural POP branch. Exact named event labels, freeze/overlap, and C-table
combat consumption laws have not been established. Do not apply 508 or
176/332 as a universal cost. Combat can change field state as well as AT;
keep a separate transition and use a new field origin only when cleared.

## Reproduction

In this directory with locally extracted rolling/precision ZIP data:
```
python -m unittest test_predictive test_precision test_follow -v
python predictive_dag.py third-postbattle-input.json forecast-post-base-joint.json --lower 2397 --upper 6000 --sync-frame 111618 --at 3784 --end 111959 --joint
python predictive_dag.py third-postbattle-input.json forecast-post-ordinary-joint.json --lower 2397 --upper 6000 --sync-frame 111618 --at 3784 --end 111959 --ordinary --joint
python predictive_dag.py second-motion-input.json forecast-second-ordinary-final.json --lower 1800 --upper 4000 --sync-frame 100113 --at 2589 --timing --end 100395 --ordinary --joint
python predictive_dag.py second-motion-input.json forecast-second-base.json --lower 1800 --upper 4000 --sync-frame 100113 --at 2589 --timing --end 100395
python audit_forecast.py native-seeded/frames.jsonl forecast-audit.json forecast-post-base-joint.json forecast-post-ordinary-joint.json forecast-second-base.json forecast-second-ordinary-final.json
```
15 local regression tests succeeded. Raw observations/ROM/savestates and
native memory logs are not published. The current model is conditional
and must retain rollback/alternative hypotheses; the precise future state
must not be merged merely because the projected AT is equal.
