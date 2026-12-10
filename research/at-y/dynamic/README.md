# Dynamic Y source-model experiments (2026-12-10)

**Extended story:** [rolling floor and recovery](README-rolling.md), [per-frame AT projection, facing DAG, event bridge and dungeon hypotheses](README-precision.md).

**Latest revision:** [Story first/revisit DAG evaluation](README-revisit.md). The old cross-map measurements below are historical; the current solver includes the corrected crowd range and optional first-walk/turn model.

Primary evidence: dq9-code-prebuilt_v4-sandbox, c60dbc1ef5921297f7f7cc1dbfbff7872d668245, JPN configuration / clangd 23.1.0. No reference replay offsets in the dynamic solver. Only the sanitized hero XYZ history, Lua-visible track/species/XZ, static ROM graph and encounter groups. Target AT, internal node, actor fields, birth and caller traces are evaluation-only.

## Connection contract

The original V3 frontend is unchanged. Import dynamic-y-bridge.mjs to export observationEnvelope(ObservationState.update(...)). It retains all scene and association alternatives. makeDynamicYInput consumes RomInputs and ONE explicit selected map/section/track/coordinate/native-frame hypothesis. It does not manufacture native frames from media timestamps, select a preferred scene, infer birth or collapse ambiguous identity. The Python dynamic_y.py CLI receives that sanitized JSON; an empty entry, native frame grid and group section are conditional. The existing V3 live browser UI is not yet wired to run this Python engine; this is a connection boundary, not a complete browser port. ROM assets, DSM/DST, raw logs and private story inputs are not published.

Each branch stores G, timer, occupancy/actor state, retrospective bindings and a bitset S of the same original starts. Singleton draws increment G without splitting S. Branches only merge when the modeled state is equal. Deferred species selection is only valid within the stationary-actor approximation; implement species-dependent motion before treating it as a complete model.

## Native cross-map test

Replay with the project's v7, CRC mismatch explicitly allowed. Story replay from checkpoint F90000 reached F115000 with index 4547 (no AT reset). Story seed 0x2f6f2. New whole-frame captures: Wolllo revisit F98780..100409, Hexagon B1F F106100..106876 (encounter F106877 excluded), v4 Shrine F4301..6100 (before refill burst). The later story search window 1800..4000 is an experimental reanchor range, not a proven upper limit; initial 2000 applies only to first field. F98780 still has mapRaw=0; first field mapRaw at F98787. F106100 is a selected empty segment, not physical map entry. The story's late map transition can include pre-field object initialization and spawn activation delay.

| Map / first sightings | Actual relative species draws | Model offsets on true-start branch | Result |
|---|---|---|---|
| First Wolllo F78000, seed 0x2f6f2, entry 1586 | 18,25 | both included after two sightings | all branches lost at third |
| v4 Shrine, entry 243 | 89,294,358,403,548 | 89; 295; no true branch after third | all branches lost at fifth |
| Story Wolllo revisit, entry 2325 | 49,83,87,89,155,247 | 49 included; 83 absent; none at third | lost exact path at second |
| Story Hexagon B1F, segment index 2729 | first visible 241, capture 242 | 241 included only in tolerance .5 sensitivity; exact capture path absent | all 2201 starts remain |

v4 model with initial_draws=26 (measured diagnostic only), activation_delay_ticks=60, tol=.15: counts 983,513,138,45,0 (per phase). Without delayed activation, no branch at first sight. Story Wolllo with initial_draws=7 (measured diagnostic only), delay 60: 2197/2198,1843/1863,0. With zero init draws, first true species offset unavailable (maximum geometry-compatible offset 42), despite retention of true start number. Hexagon tol=.15 failed first sight even with delay; .5 retains all candidates but misses true joint path. These are sensitivity tests, not proof the measured init draws are computable externally or that a broader tolerance is safe.

Native callers in each interval:
- v4: weighted 492, node fallback 113, InitNPC 13, second object initializer 13; 631 draws.
- Wolllo revisit: weighted 282, node fallback 92, NPC/second initializer one each, field-item presentation initialization 5; 381 draws.
- Hexagon: weighted 124, node fallback 119; 243 draws (no pickup/initialization in selected segment).

JPN 0x0208fbd8 is inside func_0208f168 (JPN start 0x0208fa7c): it calls rand()%animation_duration for each available field item during effect setup. The five Wolllo calls at F98836 are map-entry presentation draws, not the periodic refill (0x0208f7a4/0x0208f814). Passing 19 minutes reduces initial refill relevance but does not remove this consumer. v4 F4334 has 26 init draws; source func_020733d8 invokes group and species selection after geometry and occupancy checks. The load delay is not the same as an AT shift; the model's negative initial timer is a restricted activation-delay hypothesis, not a general lag model.

All five v4 and six Wolllo revisit visible actors first appear at their birth XZ (evaluation only). Hexagon first visible F106846 was born F106617 at (10,9) XZ and moved ~0.437 before sight. func_02076b58 dispatches state updates and calls detection func_020790ac; func_02076df4 waits >4000ms in ordinary idle but detection/other transitions can precede that, so stationary hidden actors are insufficient. func_02078e60 uses an actor's cached occupancy node, updates it on later eligible neighbor selection and can consume modulo-one; occupancy is not nearest-node geometry. func_020733d8 also checks node flag bit 2, ground/party proximity and internal IsVisible; the current graph reader lacks node flags and solver has approximate terrain, despawn and initial heading. These are model gaps, not RNG scan faults.

## Run / audit

Use Python 3.10+ and NumPy.

`python research/at-y/dynamic/dynamic_y.py input.json result.json --seed 0x2f6f2 --lower 1800 --upper 4000 --activation-delay-ticks 60`

Audit after prediction only: `python research/at-y/dynamic/compare_y.py native-run result.json 98780 audit.json`. It matches visible actors to actual birth/capture frames in the native logs and compares truth-start branches, all prior birth bindings and the current capture offset; it never feeds the solver. The full local replay/audit material is separate from this public branch. The published module is the same restricted tree algorithm with input checks, not a validated full emulator replacement. Permanent cutoff remains disabled: true path lost even when starting index survives. Do not use the minimum of incomplete branch sets as a proven floor.

Next high-value implementation: resolve activation gating from source/observable map transitions; derive map item availability initialization independently; add source-driven actor state (species speed/detection, target node/first move flag), geometry/height and update timing hypotheses. Compare first divergence before adding broader correction. Do not replace Y with independent per-sighting offsets.