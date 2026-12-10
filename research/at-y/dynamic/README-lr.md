# LR audit of the one-draw gaps

Basis: JPN v4 decompilation, native story checkpoint replays, prior DAG evaluation.
The first-field gap is a party-distance rejection after the singleton node
draw at F78701. At F78703 the check succeeds and three draws occur. Party
slot 3 distances are 3.48583984375 and 3.64453125 respectively; threshold 3.5.
The prior model checked only the leader. `party_trail_test.py` is a sensitivity
test with a 1.9-unit historical route lag, not an exact follower simulator.

The second-field gap is a 50ms true delta instead of 33ms at capture F99965.
This shifts update parity and causes the 4000ms group threshold to be met
one update earlier than predicted. `hero_timing_test.py` detects a candidate
from the ideal observed hero XZ history, using a retrospective gap pattern.
It is not a certified lag detector and does not simulate the changed actor
motion delta. The full-range search retains the true birth prefix and capture
G through all six observations, but still has 146 start candidates.

Reproduce using the previous `dq9-story-y-dag-evaluation.zip` extracted into
a directory containing the two motion-input JSON files. Run these commands
from this repository directory; DQ9_DAG_EVAL supplies inputs only, so the
solver imported is the repository version, not an older external copy:

```
export DQ9_DAG_EVAL=/absolute/path/to/extracted/dag-evaluation
python party_trail_test.py first 1.9 first-trail-19.json
python hero_timing_test.py second-hero-timing.json
```

No target AT or hidden actor state is used by these searches. Instruction
traces and full comparison logs remain in dq9-y-lr-audit.zip (evaluation
only). These experiments do not certify a permanent cutoff. First field
still loses all branches at observation 6, after a previously observed actor
leaves the screen and the model incorrectly leaves it stationary; an
additional native movement draw occurs at F79010 (LR 0x02079ed8). Both
experiments retain the existing DAG transition sharing.

## Source and measured differences

- JPN rand entry 0x02003c30, AT write PC 0x02003c4c, node draw caller LR
  0x02074b50. Party distance function 0x02074f88 (func_02073dfc), return
  0x02074cb0. F78701 rejects after one modulo-one node draw; F78703 succeeds
  after node, group and species draws. The follower model is based on the
  hero's path, not a reconstructed 16-entry follower buffer.
- First field: observed birth offsets 18,25,112,118,161 and their capture
  offsets are jointly retained through observation 5. Both phases have
  51 starts at observation 5, conditional lower 1497 (actual 1747).
  Both lose all branches at observation 6 (F79060).
- Second field: detected F99965, 50ms instead of 33ms, based on the
  retrospective 2x8,3,1,1,2,2 hero-coordinate update gap pattern.
  All six birth offsets 42,76,80,82,148,240 and capture offsets are jointly
  retained by a branch. Final phase-1 candidates 146, conditional lower
  2390 (actual 2589); phase 0 has 37 candidates, lower 2589.
  Start-candidate counts per phase are not necessarily union counts.
- Neither diagnostic is a complete or causal external timing/party model.
  The base Solver and browser bridge are unchanged; both diagnostics are
  opt-in Python subclasses. No irreversible cutoff, no production Web
  integration, no raw traces or private input files in this commit.
- Added synthetic regression tests for past-path interpolation and timing
  signature. CI does not include the private replay inputs.
