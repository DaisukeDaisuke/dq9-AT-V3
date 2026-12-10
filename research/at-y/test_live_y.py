import unittest
from y_live import LiveY, CutoffLedger, draws, species_mask

class TestLiveY(unittest.TestCase):
    def setUp(self):
        self.seed=0x2f6f2
        self.groups=[{'id':1,'monsters':[{'id':1,'weight':3},{'id':2,'weight':1}]}]
        self.references=[{'id':'a','events':[{'offset':18,'node':3,'table':1,'frame':10},{'offset':25,'node':4,'table':1,'frame':20}]}, {'id':'b','events':[{'offset':18,'node':3,'table':1,'frame':11},{'offset':27,'node':4,'table':1,'frame':24}]}]
        self.events=[{'track':'x','node':3,'species':1,'frame':100},{'track':'y','node':4,'species':2,'frame':200}]

    def test_whole_start(self):
        tracker=LiveY(self.seed,0,2000,self.references,self.groups,mode='whole')
        first=tracker.observe(self.events[0])
        self.assertEqual(tracker.observe(self.events[0]),first)
        result=tracker.observe(self.events[1])
        r=draws(self.seed,2027)
        m1=species_mask(self.groups,1)
        m2=species_mask(self.groups,2)
        expected=[a for a in range(2001) if m1[r[a+18]] and (m2[r[a+25]] or m2[r[a+27]])]
        self.assertEqual(result['starts'],expected)
        self.assertEqual(result['conditionalLower'],min(a+d for a in expected for d in (25,27) if m2[r[a+d]]))
        self.assertIsNone(result['upperAtCapture'])
        self.assertFalse(result['modelComplete'])

    def test_unbounded_timestamp(self):
        a=LiveY(self.seed,0,2000,self.references,self.groups)
        b=LiveY(self.seed,0,2000,self.references,self.groups,frame_window=0)
        for e in self.events:a.observe(e);b.observe(e)
        self.assertGreater(len(a.history[-1]['starts']),0)
        self.assertEqual(b.history[-1]['starts'],[])
        self.assertIsNone(b.history[-1]['conditionalLower'])

    def test_transition_same_global_start(self):
        a=LiveY(self.seed,0,2000,self.references,self.groups,mode='transition')
        b=LiveY(self.seed,0,2000,self.references,self.groups,mode='whole')
        for e in self.events:self.assertEqual(a.observe(e)['starts'],b.observe(e)['starts'])

    def test_ledger(self):
        x=CutoffLedger(7)
        x.update('first',100)
        x.update('second',110)
        self.assertEqual(x.bounds()['priorityLower'],110)
        self.assertEqual(x.bounds()['unresolvedEarlierRange'],[7,109])
        x.invalidate('first')
        self.assertEqual(x.bounds()['priorityLower'],7)
        self.assertIsNone(x.bounds()['upper'])

if __name__=='__main__':unittest.main()
