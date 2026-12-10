import unittest
from collections import Counter
from dataclasses import replace
from dynamic_y import State,Actor,advance_dag,Solver

class RevisitTests(unittest.TestCase):
    def test_history_masks_do_not_cross(self):
        root=State(0,18,(Actor(39,(0,0,0),0,12,18),))
        h1=(('v1',18,12,0,39),);h2=(('v1',17,12,0,39),)
        states={replace(root,binds=h1):0b011,replace(root,binds=h2):0b110}
        calls=[];stats=Counter()
        def transition(s,m):
            calls.append((s,m))
            for g,mask in ((19,0b101),(20,0b010)):
                yield replace(s,G=g,binds=(('v2',g,12,1,39),)),m&mask
        expected={}
        for s,m in states.items():
            for ns,nm in transition(replace(s,binds=()),m):
                if nm:expected[replace(ns,binds=s.binds+ns.binds)]=nm
        calls.clear()
        self.assertEqual(advance_dag(states,transition,stats),expected)
        self.assertEqual(len(calls),1)
        self.assertEqual(stats['futureEvaluationsSaved'],1)

    def test_distinct_future_states_are_not_merged(self):
        root=State(0,18,(Actor(39,(0,0,0),0,12,18),))
        states={root:1,replace(root,timer=33):2,replace(root,G=19):4,replace(root,actors=(replace(root.actors[0],node=38),)):8}
        stats=Counter()
        self.assertEqual(advance_dag(states,lambda s,m:[(s,m)],stats),states)
        self.assertEqual(stats['futureEvaluationsSaved'],0)

    def test_party_crowd_15(self):
        d=dict(nodes=[dict(id=0,xyz=[0,0,0],mask=0,neighbors=[1]),dict(id=1,xyz=[8,0,0],mask=0,neighbors=[0])],groups=[dict(id=12,settings=4<<21,monsters=[dict(id=56,weight=1)])],frames=[dict(frame=i,hero=[0,0,0],visible=[]) for i in range(3)])
        s=Solver(d,0x2f6f2,0,2000)
        actors=tuple(Actor(0,(x,0,z),0,12,1) for x,z in ((8,8),(9,9),(10,10)))
        r=s.tick(State(3000,1,actors),s.full,0)
        self.assertEqual(r,[(State(3033,1,actors),s.full)])

if __name__=='__main__':unittest.main()