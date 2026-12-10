import unittest
from collections import Counter
from dynamic_y import State,advance_dag
from follow_projection import project,indices
from event_bridge import translate,shake_calls

class PrecisionTests(unittest.TestCase):
    def test_project_preserves_joint_offset(self):
        states={State(0,2):0b101,State(0,4):0b001}
        self.assertEqual(list(indices(project(states),100)),[102,104])
    def test_event_translation(self):
        mask=(1<<2)|(1<<8)|(1<<19)
        for lo in range(5):
            for hi in range(lo,20):
                self.assertEqual(translate(mask,lo,hi)['bits'],sum(1<<i for i in {a+b for a in (2,8,19) for b in range(lo,hi+1)}))
        self.assertEqual(translate(mask,8),dict(bits=0,suffix=10))
    def test_fixed_cost_keeps_holes(self):
        self.assertEqual(list(indices(translate((1<<5)|(1<<17),8,8)['bits'])),[13,25])
    def test_shake(self):
        self.assertEqual([shake_calls(204,t) for t in (300,600,900)],[8,17,26])
        self.assertEqual(shake_calls(204,500),14)
        self.assertEqual(shake_calls(204,1),0)

if __name__=='__main__':unittest.main()