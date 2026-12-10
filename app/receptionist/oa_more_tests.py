import unittest
from oa_more_speech import NEW,voice_id
from oa_more_train import Combined
from oa_sequence import np,LANGS,LABELS,UNKNOWN,BANDS
class Tests(unittest.TestCase):
    def test_unique_new_profiles(self):
        ids=[voice_id(n,s) for rows in NEW.values() for n,s,_ in rows]
        self.assertEqual(len(ids),10);self.assertEqual(len(set(ids)),10)
        self.assertFalse(any(x in v for v in ids for x in ("norman","claude","joe","davefx")))
    def test_balanced_sampler_and_unknowns(self):
        c=Combined.__new__(Combined);c.groups={};c.labels={lang:[l for ln,l in LABELS if ln==lang and l!=UNKNOWN] for lang in LANGS}
        c.shards=[]
        for lang,label in LABELS:
            for cond in ("clean","phone12db"):
                for i in range(2):
                    v=lang+str(i);k=len(c.shards);m={"lang":lang,"label":label,"condition":cond,"voice":v,"offset":0,"frames":12,"phones":[2,3]}
                    c.shards.append((np.zeros((12,BANDS),dtype=np.float16),[m]))
                    c.groups.setdefault((lang,label,cond),{})[v]=[(k,0)]
        observed=set();unknown=0
        for step in range(128):
            _,locs=c.batch(step);rows=[c.example(x)[1] for x in locs]
            self.assertEqual(sum(r["lang"]=="en" for r in rows),2)
            unknown+=sum(r["label"]==UNKNOWN for r in rows)
            observed.update((r["lang"],r["label"]) for r in rows)
        self.assertEqual(observed,set(LABELS));self.assertGreater(unknown,100)
if __name__=="__main__":unittest.main()
