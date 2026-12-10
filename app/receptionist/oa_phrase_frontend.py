"""Own bounded phonetic text bridge and approved response lookup.
Runtime contains only stdlib; no external phonemizer, TTS, speech model,
network, fuzzy matching, price calculation, request or controller authority.
"""
import hashlib
import json
from collections import defaultdict
from pathlib import Path

SCHEMA="oa-own-phrase-frontend-v1"
MAX_SYMBOLS=512
MAX_TOKENS=180
def digest(path):
    with Path(path).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def canonical_hash(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode("utf8")).hexdigest()
class Frontend:
    def __init__(self,path,expected_sha=None):
        p=Path(path)
        if p.is_symlink() or not 0<p.stat().st_size<=12*1024*1024 or expected_sha is not None and digest(p)!=expected_sha:raise ValueError("Invalid bounded frontend")
        m=json.loads(p.read_text(encoding="utf8"))
        if m.get("synthetic") is not True or m.get("schema")!=SCHEMA or not 3<=len(m["tokens"])<=MAX_SYMBOLS or m["tokens"][:2]!=["<blank>","<unseen>"] or len(set(m["tokens"]))!=len(m["tokens"]):raise ValueError("Invalid frontend inventory")
        self.m=m;self.tokens=m["tokens"];self.listener_tokens=m["listenerTokens"]
        if type(self.listener_tokens) is not int or not 3<=self.listener_tokens<=len(self.tokens):raise ValueError("Invalid listener inventory")
        if canonical_hash({k:m[k] for k in ("tokens","listenerTokens","questions","responses")})!=m["dataSha256"]:raise ValueError("Changed frontend data")
        self.questions=defaultdict(set);self.responses={}
        for r in m["questions"]:
            seq=self.sequence(r["phones"],self.listener_tokens)
            if r["lang"] not in ("en","es") or not isinstance(r["text"],str) or not 0<len(r["text"])<=256 or not r["labels"]:raise ValueError("Invalid question")
            self.questions[(r["lang"],seq)].add((r["text"],tuple(r["labels"])))
        for r in m["responses"]:
            if r["lang"] not in ("en","es") or not isinstance(r["text"],str) or not 0<len(r["text"])<=1200 or not 1<=len(r["chunks"])<=40:raise ValueError("Invalid response")
            chunks=r["chunks"]
            if "".join(q["text"] for q in chunks)!=r["text"]:raise ValueError("Response chunks changed original text")
            seqs=tuple(self.sequence(q["phones"],len(self.tokens)) for q in chunks)
            key=(r["lang"],r["text"])
            if key in self.responses and self.responses[key]!=seqs:raise ValueError("Ambiguous approved response")
            self.responses[key]=seqs
    @staticmethod
    def sequence(seq,bound):
        if not isinstance(seq,(list,tuple)) or not 1<=len(seq)<=MAX_TOKENS or any(type(v) is not int or not 2<=v<bound for v in seq):raise ValueError("Invalid complete phone sequence")
        return tuple(seq)
    def question(self,lang,phones,synthetic=False):
        # This is a full-phrase diagnostic, not a calibrated ASR acceptance
        # rule, and cannot execute a command. No substring/nearest match.
        if synthetic is not True or lang not in ("en","es"):raise ValueError("Explicit synthetic question required")
        out={"synthetic":True,"text":"","decision":"clarify","canExecute":False,"requiresPhysicalKeypad":True}
        try:seq=self.sequence(phones,self.listener_tokens)
        except ValueError:return out
        matches=self.questions.get((lang,seq),set())
        if len(matches)!=1:return out
        text,labels=next(iter(matches))
        if "unknown" in labels:return {**out,"decision":"unknown"}
        return {**out,"text":text,"decision":"diagnostic_text","labels":list(labels)}
    def response(self,lang,text,synthetic=False):
        if synthetic is not True or lang not in ("en","es") or not isinstance(text,str) or not 0<len(text)<=1200:raise ValueError("Explicit bounded synthetic response required")
        # Exact full approved output, not free-text synthesis or guessed price.
        seq=self.responses.get((lang,text))
        if seq is None:raise ValueError("Uncovered approved response; no partial rendering")
        return seq
