# Story extended tracking: 98800–137000

Native v7 replay of the uploaded story.dsm from the 98800 checkpoint with
seed 0x2f6f2 and the existing explicit ROM CRC mismatch allowance. The first
attempt without --seed was rejected by checkpoint metadata; the seeded run
completed. All 1609 overlapping Lua frames match the previous experiment.
38,200 frames, 32 distinct visible tracks, 4161 successive verified AT LCG
writes, absolute index 2325 -> 6486, zero reseeds. No ROM/movie/DST included.
Lua executed by the snapshot-backed Lua host (interval 1; anchor visibility,
not raster occlusion). Scene labels and ideal identity/hero coordinates are
recognition proxies. No native AT, internal birth or spawn table in the search
inputs. Raw map 0x1022 spans dungeon floors, so use union of 7102/7103/7104
tables. Unknown scene or identity requires additional hypotheses in production.

## Results
The existing second-field timing solver has a correct full observed prefix
and capture G through six sightings, 146 starts and conditional floor 2390.
The later third-field whole run loses all candidates at first sight F110062;
tolerance .5 also fails. The native birth at F109861 has moved .4396 XZ by
first sight (201 frames later); source detection can enter state 0xa after
2000ms, before ordinary walking. No claim that radius adjustment fixes the
whole state model. The user reported a party wipe; the trace has the encounter
at F106877, scene 0x7fff at F108948 and field re-entry F109688. No AT reset.

After a further encounter F110084, choose F110700 as a visible field-return
window. Unknown post-initialization Y origin, enumerate starts 0..6000, nominal
timing and both phases. The audit-only absolute post-init origin is 3612:
F110708 has two initialization writes (0x20409d0,0x203ccf0). All six visible
birth offsets 2,7,9,11,79,172 and capture offsets 7,9,9,11,85,172 retained
jointly. Full domain 13 candidates; prior priority 2397 gives seven, lower
2888 vs capture 3784. This is a conditional origin/window, not a proof that
the two init calls or start time are externally known. The 6000 upper is a
test budget at this window only, not a global bound.

The weaker DAG relaxes all unobserved draws, permits every birth order and
every table in the scene union. Distinct natural births after a known unload
each have >=2 AT draws, source func_020733d8 -> func_02073ec4 -> func_02073fdc,
weighted JPN func_02031ea8. For a fixed multiset, earlier terminal indices
dominate later ones under arbitrary nonnegative skipped draws. Count-vector
DP merges permutations by keeping earliest terminal. It is a relaxation, NOT
an exact generated Y. Verified actual group/species draw pair for 32/32. If
identity, natural birth, new epoch or seed continuity is uncertain, do not
certify the resulting bound. Budget exhaustion weakens rather than excludes.

Keep separate reversible priority and relaxed floors. With assumed initial
1800 and both incomplete model hypotheses, priority reaches 2924 at F123245;
it remains 2924 through F137000. No overestimates or decreases in all 38200
frames. With source relaxation only from zero, final 67. Disabling the
initial prior and first strong model yields 654 (third model still enabled);
disabling both yields 67. Actual failed prebattle model is automatically
invalidated at F110062, preserving the other hypotheses; synthetic tests
check dependent anchor recomputation and unknown search suffix. These are
offline observations with retrospective lag detection, not causal video
tracking. Do not implement irreversible exclusion from priority alone.

## Additional LR consumers
JPN config/arm9/relocs.txt 0x0202de2c -> rand, LR 0x0202de30, in
UpdateCamera_0202e0a4 (JPN 0x0202dc14, source func_0202e0a4.cpp): if
shakeAmplitude_1e4_ > 0, rand()%4; 508 calls. Native F106877..108947 also has
526 node fallback calls while no new visible tracks appear. F125381 onward
has 332 camera calls and 50 pickup refill writes (25 each 0x208f7e4 and
0x208f814). Treat unobserved combat/camera/script/refill costs as unknown
nonnegative consumption, not as zero. The native no-reset result is scoped
to this story interval; v4 srand references include grotto generation and
other routines. A genuine reseed/rewind requires a new origin or explicit
state translation, not an absolute-index carryover.

## Reproduction
Python 3.10+, NumPy for the original DAG. Copy the scripts from this directory
into the locally extracted dq9-story-rolling-y-evaluation.zip directory, or
copy its evaluation data into a local checkout (do not commit the private
native replay). Keep the repository's guarded dynamic_y.py and LR diagnostics.

```
python -m unittest test_follow -v
python dynamic_y.py third-postbattle-input.json third-postbattle-turn.json --seed 0x2f6f2 --lower 0 --upper 6000 --activation-delay-ticks 60 --walk --turn
python dynamic_y.py third-prebattle-input.json third-prebattle-wide.json --seed 0x2f6f2 --lower 0 --upper 6000 --activation-delay-ticks 60 --walk --turn --tolerance .5
python evaluate_follow.py
python rolling_floor.py
python audit_postbattle.py
```

The old timing model output is included in the ZIP for deterministic replay
of the ledger; its 1609-frame input is identical to the new replay.
Evaluation scripts may read native logs only after computing candidates.
All five new tests passed in the original evaluation.