# More precise dynamic Y tracking, story F98800–137000

**Follow-up:** [Known-index forward Y-DAG](README-forecast.md) predicts held-out offscreen actors and tests repeated node movement.

Reuse the native v7 replay in dq9-story-rolling-y-evaluation.zip. Primary
source JPN v4 / clangd 23.1.0 (ShakeCamera incoming-call search succeeded;
func_020733d8, func_02078e60, UpdateCamera_0202e0a4). This is not a new
full-story emulator replay. All exact AT values and LR are evaluation-only.
Ideal hero XYZ and Lua-visible tracks/species/XZ remain recognition proxies.

## Findings

* Project each *correlated* DAG node's start bitset by its G: OR(S << G).
  Never independently combine union(S) and union(G). Use the projected
  set for reporting and reanchor only when future state is cleared. At
  F100113 146 starts in phase 1 and 37 in phase 0 project to seven current
  indices across both phases. At F111618 seven starts project to six.
* All-frame audit: second window 1609 frames, first missing actual index
  F100333 (75 total misses); postbattle 1261, first missing F111918 (40).
  Native F100332 has a node-fallback LR 0x02074b50; previous projected
  branch uses positive dot for node41, no draw. Source uses rotation.y,
  not displacement. At F111917 native 0x02079ed8 is a movement choice.
* Heading sensitivity: replacing heading by a held estimate throughout
  loses all states at observation five. Instead branch on detected sudden
  displacement slowdown/direction changes and retain both alternatives;
  merge exact future states. This retains all six original observations
  and extends the first missing index to F100341 (69 misses). The final
  approach has no more real draws after F100334. Under a recognized exit
  and no-other-consumer hypothesis, gate onset at any of eight collision
  proxy frames in the last 90 frames gives 25 possible exit indices,
  including native 2706. This is retrospective sensitivity, not a causal
  detector, complete field-state continuation or proof of gating time.
* New dungeon windows from movement discontinuities and assumed field
  return boundaries; all compatible static sections tested. First
  B1F F112970–113716: three observed births, current indices 2866 ->1570
  ->277 (domain 1800..8000), first miss F113647. With previous priority
  lower 2888 at the origin, 2346 ->1299 ->231 at F113559; conditional
  lower 3126 vs native 4134. Other windows often fail or remain wide;
  F118749 and F120467 zone7104 retain native index for all tested frames
  but with thousands of candidates. Do not identify a map merely because
  one incomplete model fails. Raw map 0x1022 is insufficient for floor ID.
* Adding the first B1F observation prefix to the reversible previous
  ledger changes final conditional priority 2924 ->3126. This is NOT a
  certified floor and does not use unobserved predictions after loss.
  No overestimates/decreases on all 38200 replay frames. Invalidation
  restores 2924. Upper 8000 is only an experimental search budget.
* Camera LR 0x0202de30: 176 calls in combat intervals before F125381,
  332 after. Grouping calls with gaps <=10F gives 50 bursts. Exact
  source timer decay uses 33 per camera update regardless of field
  TrueDeltaTime. Known fixed event cost is a deterministic shift, unknown
  cost range is a union of shifts; if no upper bound use a suffix. Do
  not double count calls already in Y. Event labels, trigger counts and
  visual recognition have NOT been independently established. The source
  has multiple callers and a freeze flag, so not all shakes have one cost.

## Reproduce

Extract the previous rolling evaluation ZIP and overlay the precision ZIP,
then use these repository scripts (retain the guarded base Solver). Python
+ NumPy. The included dungeon inputs are sanitized observation and
ROM-derived hypotheses, not native truth. dungeon_windows.py regenerates
them using the earlier local ROM tools at the documented paths.

```
python -m unittest test_precision test_follow -v
python follow_projection.py second-motion-input.json project-second.json --lower 1800 --upper 4000 --timing --walk --turn
python follow_projection.py third-postbattle-input.json project-postbattle.json --lower 2397 --upper 6000 --walk --turn
python heading_hypothesis.py
python facing_dag.py second-motion-input.json project-facing-dag.json --lower 1800 --upper 4000
python exit_gate.py
python follow_projection.py dungeon-112970-7102-input.json dungeon-112970-7102-anchored.json --lower 2888 --upper 8000 --timing --walk --turn
python audit_projection.py
```

Other dungeon inputs can be run with lower 1800, upper 8000 and the same
flags. Comparison JSONs are evaluation-only. Nine unit tests passed in the
original evaluation. No native ROM, save, or raw trace is committed.
