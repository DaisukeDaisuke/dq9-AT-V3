import unittest
from dynamic_y import Actor,State
from predictive_dag import Predictive,at_mask,movement_options,wait_bounds
from event_bridge import advance_cost
from follow_projection import project,indices

def fixture():
    return dict(zone=1,nodes=[dict(id=0,xyz=[0,0,0],mask=1,neighbors=[1,2]),dict(id=1,xyz=[8,0,0],mask=1,neighbors=[0]),dict(id=2,xyz=[0,0,8],mask=2,neighbors=[0])],groups=[dict(id=12,settings=(4<<21)|(1<<13),monsters=[dict(id=56,weight=1)])],fieldParams={'56':dict(speed=1,moveType=1,detection=0)},frames=[dict(frame=i,hero=[0,0,0],visible=[]) for i in range(8)])

class PredictiveTests(unittest.TestCase):
    def test_at_mask_preserves_future_state(self):
        s=State(0,2);t=State(33,4)
        got=at_mask({s:0b101,t:0b101},100,104)
        self.assertEqual(got,{s:0b100,t:1})
        self.assertEqual(list(indices(project(got),100)),[104])
        self.assertEqual(at_mask(got,100,105),{})

    def test_order_and_mask(self):
        self.assertEqual(movement_options(0,[(4,2),(2,1),(3,0),(7,1)],{2},1),(3,7))
        self.assertEqual(movement_options(0,[(2,1)],{2},1),())

    def test_wait_bounds(self):
        self.assertEqual(wait_bounds(0,True),(296,306))
        self.assertEqual(wait_bounds(0),(236,244))

    def test_held_out_and_sparse_domain(self):
        d=fixture();d['frames'][5]['visible']=[dict(track='secret',species=56,xz=[8,0])]
        s=Predictive(d,1,0,10,sync_frame=3,initial_candidates=[2,8])
        self.assertEqual(s.frames[5]['visible'],[])
        self.assertEqual(s.initial_mask,(1<<2)|(1<<8))
        self.assertTrue(d['frames'][5]['visible'])

    def test_first_walk_retry_and_singleton(self):
        s=Predictive(fixture(),1,0,10,sync_frame=3,ordinary=True,walk=True,turn=True)
        a=s.seed_walker(Actor(0,(0.,0.,0.),0,12,1,'seen'),0)
        self.assertEqual(s.seed_walker(Actor(0,(0.,0.,0.),0,12,1,'seen'),400).stage,'unresolved')
        st=State(0,1,(a,))
        out=s.start_walk(st,s.full,0,296,True)
        self.assertEqual(len(out),1);x,m=out[0]
        self.assertEqual(x.G,1);self.assertEqual(x.actors[0].stage,'next')
        out=s.start_walk(x,m,0,298,False)
        self.assertEqual(len(out),1);x,m=out[0]
        self.assertEqual(x.G,2);self.assertEqual(x.actors[0].node,1)
        self.assertEqual(m,s.full)

    def test_event_keeps_state(self):
        s=State(12,2,(Actor(0,(0,0,0),0,12,1),),())
        r=advance_cost({s:5},8);t=next(iter(r))
        self.assertEqual((t.G,t.timer,t.actors,t.binds,r[t]),(10,s.timer,s.actors,s.binds,5))

if __name__=='__main__':unittest.main()
