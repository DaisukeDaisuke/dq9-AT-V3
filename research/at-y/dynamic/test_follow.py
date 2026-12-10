import unittest
from lower_dag import Epoch, Draws
from rolling_floor import model_lower, rolling, recover

class FollowTests(unittest.TestCase):
    def setUp(self):
        self.groups=[dict(id=1,monsters=[dict(id=1,weight=1)])]
    def test_distinct_and_duplicate(self):
        e=Epoch(100,self.groups,Draws(1))
        self.assertEqual(e.observe('a',1)['floor'],102)
        self.assertIsNone(e.observe('a',1))
        self.assertEqual(e.observe('b',1)['floor'],104)
    def test_budget_weakens(self):
        e=Epoch(100,self.groups,Draws(1),budget=1)
        self.assertEqual(e.observe('a',1)['floor'],102)
        self.assertTrue(e.degraded)
    def test_suffix_not_excluded(self):
        self.assertEqual(model_lower([dict(G=40,starts=[99])],0,100),(101,1))
        self.assertEqual(model_lower([dict(G=40,starts=[99])],100,100),(None,0))
    def test_rollback_and_reanchor(self):
        o=[dict(frame=f,epoch=e,track=str(f),species=1,zoneCandidates=[1]) for f,e in [(1,1),(2,1),(3,2),(4,2)]]
        s=[dict(zone_id=1,groups=self.groups)]
        m={'first':dict(upper=100,startFrame=1,rows={1:[dict(G=5,starts=[30])],2:[dict(G=7,starts=[30])]}),'next':dict(upper=100,startFrame=3,rows={3:[dict(G=2,starts=[7,40])],4:[dict(G=4,starts=[7,40])]})}
        a=rolling(o,s,m,enabled=('first','next'))
        self.assertEqual([x['floor'] for x in a],[35,37,42,44])
        self.assertEqual(a[3]['proposals'][0]['anchor'],37)
        b=rolling(o,s,m,enabled=('next',))
        self.assertEqual([x['floor'] for x in b],[2,4,9,11])
        self.assertEqual([x['floor'] for x in rolling(o,s,m)],[2,4,6,8])
        m['first']['rows'][2]=[]
        recovered=recover(o,s,m,enabled=('first','next'))
        self.assertEqual(recovered['rows'],b)
        self.assertEqual(recovered['invalidated'][0]['model'],'first')
    def test_anchor_before_first_model_observation(self):
        o=[dict(frame=f,epoch=1,track=str(f),species=1,zoneCandidates=[1]) for f in [1,3,5]]
        s=[dict(zone_id=1,groups=self.groups)]
        m={'a':dict(upper=100,startFrame=2,rows={5:[dict(G=20,starts=[3,40])]})}
        result=rolling(o,s,m,enabled=('a',))
        self.assertEqual(result[-1]['proposals'][0]['anchor'],2)
        self.assertEqual(result[-1]['floor'],23)

if __name__=='__main__':unittest.main()