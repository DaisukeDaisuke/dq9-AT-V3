import unittest
from party_trail_test import trail
from hero_timing_test import gap_candidates

class LRDiagnosticTests(unittest.TestCase):
    def test_trail_uses_only_past_path(self):
        path=[[0,0,0],[1,0,0],[2,0,0],[2,0,1],[2,0,2]]
        r=trail(path,1.9)
        self.assertIsNone(r[0])
        self.assertIsNone(r[1])
        for a,b in zip(r[2],(.1,0,0)): self.assertAlmostEqual(a,b)
        for a,b in zip(r[3],(1.1,0,0)): self.assertAlmostEqual(a,b)
        for a,b in zip(r[4],(2,0,.1)): self.assertAlmostEqual(a,b)
        self.assertEqual(r[:4],trail(path[:4],1.9))

    def test_lag_signature(self):
        changes=[2]
        for gap in [2]*8+[3,1,1,2,2]: changes.append(changes[-1]+gap)
        frames=[dict(hero=[sum(t<=i for t in changes),0,0]) for i in range(changes[-1]+1)]
        self.assertEqual(gap_candidates(frames),[21])

    def test_nominal_cadence(self):
        frames=[dict(hero=[i//2,0,0]) for i in range(60)]
        self.assertEqual(gap_candidates(frames),[])

if __name__=='__main__':unittest.main()
