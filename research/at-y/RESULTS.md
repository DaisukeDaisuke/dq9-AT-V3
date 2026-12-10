# Native evaluation addendum

All figures below are from local native v7 experiments with enc_jp-visible.lua (interval 1), not from a video recognizer or the GitHub CI. The ground-truth counters are opened for evaluation only after the scan. Neither ROM nor target traces are published.

| Experiment | Finite domain | Matrix candidates | Native verification |
| --- | ---: | ---: | --- |
| v3, one fixed Y, 8 species + 2 movement modulo predicates | 0..4,999,999 | 26 | all 26 replayed, only 178 matches through 13195F |
| v4, two independent whole Y branches, 17 sightings | 0..999,999 | 0 | lost true start 243 |
| v4, four blocks (3,7,12,17), drift/jump 8 | 0..999,999 | 31 | lost true start |
| v4, same blocks, drift/jump 16 | 0..999,999 | 260 | true start retained, 23 of 260 replayed |
| v4, same model, prefix 0..99,999 | 0..99,999 | 23 | all 23 replayed; only 243 matches through 24407F |
| v4, same blocks, drift/jump 31 | 0..999,999 | 1399 | true start retained; not fully replayed |

These are finite declared experimental domains, not estimates or production upper limits. The native verifier requires the exact non-AT map-entry DST and the movie input. It is a conditional control, not an implementable external-video solver as-is.

**A start match does not prove correct ongoing AT:** at v4 frame 9704 the true index is 2120, or 1877 draws after entry 243. The drift-16 block model admits start 243 only with terminal shift -9. Its last reference offsets are 1921 and 1908, so the hypothesized final species draw is 1912 or 1899 draws after entry. Both exceed the actual capture boundary (1877); the real consumption path was lost even though the initial start survives. Do not treat this as synchronization success. The direct replay predicts the complete boundary conditionally, independently of that faulty path.

| Lower bound test | Matched observation frames | Final conditional lower | Actual final index | Lower > actual |
| --- | ---: | ---: | ---: | ---: |
| v3 | 8531 | 66 | 2776 | 0 |
| v4 | 20107 | 135 | 6658 | 0 |

The lower bound assumes distinct naturally generated visible tracks after empty entry, unknown birth order, at least two draws per birth. Source func_020733d8 initializes its group pointer each invocation; func_02073ec4 selects a group with ATRandInt even with a single eligible group; func_02073fdc selects a species. Sightings alone do not certify natural birth, so the unconditional proven lower remains zero. Bounds are much too weak to solve identification alone.

v3 candidate 178: relative draws 2598 and 8530 observed frames from entry to 13195F (pre-encounter). v4 candidate 243: relative draws 6415 and 20106 observed frames from entry to 24407F. These reproduce the actual final index under the supplied DST/input. They do not demonstrate maintenance under external-only observations, game-clock/respawn differences, or real-device lag at 19m30s.

Next decisive question: can the observable scene/track constraints and ROM node/update rules produce a whole Y that admits the real event-to-capture path? Further global-start search optimization cannot repair a wrong Y.
