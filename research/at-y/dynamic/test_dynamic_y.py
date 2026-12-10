import unittest
from dynamic_y import Solver,State,Actor

def fixture():
    return dict(zone=1,nodes=[dict(id=0,mask=0,xyz=[0,0,0],neighbors=[1,2]),dict(id=1,mask=0,xyz=[-8,0,0],neighbors=[0]),dict(id=2,mask=0,xyz=[8,0,0],neighbors=[0])],
        groups=[dict(id=12,settings=4<<21,monsters=[dict(id=56,weight=6),dict(id=57,weight=5)])],
        frames=[dict(frame=i,hero=[0,0,0],visible=[]) for i in range(3)])

class TestDynamicY(unittest.TestCase):
    def setUp(self):self.s=Solver(fixture(),0x2f6f2,0,2000)
    def test_partition(self):
        s=self.s
        for kind in ('mod','weighted'):
            for n in (1,2,3,7,21):
                p=s.partition(18,n,kind)
                self.assertEqual(sum(x.bit_count() for x in p),2001)
                self.assertEqual(sum(p),s.full)
                for a in range(2001):
                    r=int(s.raw[a+18]);j=r%n if kind=='mod' else int(n*((r-1)/32767.))
                    self.assertTrue(p[j]>>a&1)
    def test_same_start_and_node_state(self):
        s=self.s;m=s.partition(18,2,'mod')[0]
        for j,child in s.split(19,[38,39],m,'mod'):
            self.assertEqual(child & ~m,0)
            self.assertEqual(child,m&s.partition(19,2,'mod')[j-38])
        a=Actor(39,(-46.66,1.,-.645),51,12,18);b=Actor(38,a.xyz,a.born,a.table,a.draw)
        self.assertNotEqual(State(0,18,(a,)),State(0,18,(b,)))
    def test_species_deferred_equivalence(self):
        s=self.s;p=s.species(18,12,56)
        for a in range(2001):
            r=int(s.raw[a+18]);self.assertEqual(bool(p>>a&1),s.tables[12][int(len(s.tables[12])*((r-1)/32767.))]==56)
    def test_singleton_advances(self):
        s=self.s;st=State(3000,0)
        out=s.tick(st,s.full,0)
        self.assertEqual(len(out),1);self.assertEqual(out[0][0].G,2)
        self.assertEqual(out[0][1],s.full)
    def test_gap_rejected(self):
        f=fixture();f['frames'][1]['frame']=99
        with self.assertRaises(ValueError):Solver(f,1,0,1)
