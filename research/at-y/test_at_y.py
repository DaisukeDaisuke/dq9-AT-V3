import unittest, tempfile, pathlib, json, itertools
import numpy as np
from at_y import *

class Test(unittest.TestCase):
    def setUp(self):
        self.seed=0x2f6f6
        self.lut=masks([{"monsters":[{"id":31,"weight":5},{"id":108,"weight":5},{"id":83,"weight":5},{"id":3,"weight":1}]}])
    def scalar(self,a,b,d=0):
        return all((r["species"] not in self.lut or self.lut[r["species"]][jump(self.seed,a+r["offset"]+d)>>16&32767]) and all((jump(self.seed,a+o+d)>>16&32767)%m==c for o,m,c in r.get("moves",[])) for r in b)
    def test_jump(self):
        s=self.seed
        for i in range(1000):
            self.assertEqual(jump(self.seed,i),s);s=(s*A+C)&MASK
        self.assertEqual(jump(self.seed,2**32),self.seed)
    def test_fixed(self):
        b=[[dict(offset=90,species=108),dict(offset=152,species=31,moves=[(153,2,0)]),dict(offset=155,species=3,moves=[(156,2,0)])]]
        r=scan_fixed(self.seed,100,10000,b,self.lut,17)
        expected=[i for i in range(100,10001) if self.scalar(i,b[0])]
        self.assertEqual(r["candidateStarts"],expected)
        self.assertIn(178,expected)
        self.assertFalse(r["modelComplete"]);self.assertFalse(r["currentAtRecovered"])
    def test_no_cross_branch_mix(self):
        b=[[dict(offset=2,species=31),dict(offset=7,species=3)],[dict(offset=3,species=31),dict(offset=9,species=3)]]
        expected=[i for i in range(1000) if any(self.scalar(i,x) for x in b)]
        self.assertEqual(scan_fixed(self.seed,0,999,b,self.lut,13)["candidateStarts"],expected)
    def test_window(self):
        b=[[dict(offset=20,species=108),dict(offset=25,species=31),dict(offset=40,species=83),dict(offset=45,species=3)],[dict(offset=21,species=108),dict(offset=27,species=31),dict(offset=42,species=83),dict(offset=47,species=3)]]
        expected={}
        for a in range(400):
            if not any(self.scalar(a,x[:2]) for x in b):continue
            shifts=[d for d in range(-2,3) if any(self.scalar(a,x[2:],d) for x in b)]
            if shifts:expected[a]=sum(1<<(d+2) for d in shifts)
        r=scan_windows(self.seed,0,399,b,[2,4],self.lut,2,2,19)
        self.assertEqual(dict(zip(r["candidates"],r["terminalShiftMasks"])),expected)
    def test_lua_and_lower(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"visible.jsonl"
            p.write_text('\n'.join(json.dumps({"frame":i,"visible":[{"track":"v1","species":108,"relativeXYZ":[1,0,2],"spawnTable":999}]}) for i in range(3)),encoding="utf-8")
            rows=list(observations(p))
            self.assertEqual(rows[0][1],[("v1",108,(4096,0,8192))])
            lower=list(conditional_lower(rows,self.seed,self.lut,0,100))
            self.assertEqual(lower[-1]["tracks"],1)
            self.assertEqual(lower[-1]["provenLower"],0)
            self.assertIsNone(lower[-1]["upper"])
    def test_multiset(self):
        self.assertEqual(multiset_prefix([{31},{31},{108},{108}],{31:1,108:1}),4)
if __name__=="__main__":unittest.main()
