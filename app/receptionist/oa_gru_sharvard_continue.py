"""Fixed-capacity continuation of the independently trained GRU.
Training and reserved evaluation run in separate jobs. No production use.
"""
import argparse
import collections
import math
from pathlib import Path
from types import SimpleNamespace
import numpy as np
import torch
from oa_human_corpus import ALPHABET, canonical_hash, digest, need
from oa_human_asr_train import batch
from oa_acoustic_first_model import Acoustic, objective, decode
from oa_acoustic_first_train import state_hash, new_stats, accumulate, finish
from oa_whisper_pilot_learning import read, tensor_hash
from oa_whisper_frontend_probe import write
from oa_public_feature_store import sha_array
from oa_gru_word_boundary import train_store, paired_rows, TRAIN_INDEX
from oa_compact_prefix_decode import search, string

PARENT = "d693d481c5fa085201cc56c000797d7fd57bb3c05e9f53c45fca13e64c34004f"
STATE = "bcbaaebe743fa07b3293a817402769988741778a57978dd5a5a54cf6eaad3660"
OPT = "8e8a1ea7344e1aaa4c83124945fb4edb2ba6d939ed7a0d0475925d2a4293b23c"
SOURCE = "ce4c20be86aa8e8d98ef95fb58ce9ff2d2e79fc251eafbddff54f525cacec512"
TRAIN = "da67ae013abcb38b84a231c5fc2865c971698054cd4bcc814e1ffe6b9c6cf33b"
HELD = "ca1205fc641165958729dc492ef16e24b06624e562aff355dc2dd0e0c860fbe2"
START, STEPS, MID, PARAMS = 3408, 253, 126, 1233444
SCHEMA = "oa-gru-sharvard-continuation-v1"
SEED = 20261213
IDENTITIES = ("id", "pcmSha256", "textSha256")

def require(ok, message):
    if not ok:
        raise ValueError(message)

def parent(root):
    p = root / "control-final.pt"
    m = read(root / "control-final.json")
    require(digest(p) == PARENT and m["checkpointSha256"] == PARENT, "Wrong parent checkpoint")
    s = torch.load(p, map_location="cpu", weights_only=True)
    require(s["kind"] == "control" and s["steps"] == START and s["position"] == 128
            and s["trainIndexSha256"] == TRAIN_INDEX and s["exactNextStepRecovery"] is True
            and s["stateSha256"] == STATE and s["optimizerSha256"] == OPT
            and s["heldTraining"] is False and s["canExecute"] is False
            and s["promotionAllowed"] is False, "Invalid parent lineage")
    net = Acoustic("conv_gru")
    net.load_state_dict(s["model"], strict=True)
    opt = torch.optim.AdamW(net.parameters())
    opt.load_state_dict(s["optimizer"])
    require(state_hash(net) == STATE and tensor_hash(opt.state_dict()) == OPT
            and len(opt.state_dict()["state"]) == 60
            and sum(p.numel() for p in net.parameters()) == PARAMS, "Parent state mismatch")
    torch.set_rng_state(s["rng"])
    return net, opt

def features(root, r):
    p = root / "features" / r["file"]
    require(digest(p) == r["fileSha256"], "Feature payload changed")
    with np.load(p, allow_pickle=False) as z:
        require(set(z.files) == {"clean", "phone", "chars", "phones"}, "Feature keys changed")
        y, ph = z["chars"].tolist(), z["phones"].tolist()
        require(y == r["chars"] and ph == r["phones"] and string(y) == r["reference"]
                and canonical_hash(string(y)) == r["textSha256"]
                and y and all(type(c) is int and 0 < c < len(ALPHABET) for c in y), "Target changed")
        out = []
        for k, h in (("clean", "featureSha256"), ("phone", "telephoneFeatureSha256")):
            x = z[k]
            require(x.ndim == 2 and x.shape[1] == 40 and x.dtype == np.dtype("<f4")
                    and np.isfinite(x).all() and sha_array(x) == r[h]
                    and need(y) <= (len(x) + 1) // 2, "Feature or CTC alignment changed")
            out.append((x, None, y, ph, r))
    return out

def sharvard(root, training):
    require(not any(p.is_symlink() for p in root.rglob("*")), "Symlink in Sharvard archive")
    p = root / "manifest.json"
    require(digest(p) == (TRAIN if training else HELD)
            and digest(root / "source.json") == SOURCE, "Wrong sealed Sharvard archive")
    m = read(p)
    count = 506 if training else 140
    require(m["schema"] == "oa-sharvard-short-es-v1"
            and m["part"] == ("train" if training else "evaluation-only")
            and m["accepted"] is training and m["sourceSha256"] == SOURCE
            and m["trainAudioDecoded"] is training and m["heldAudioDecoded"] is (not training)
            and m["rawAudioIncluded"] is False and m["testReserved"] is True
            and m["canExecute"] is False and m["promotionAllowed"] is False
            and m["rows"] == count and len(m["records"]) == count, "Wrong partition")
    rows = m["records"]
    keys = (*IDENTITIES, "sentenceId", "publisherWaveSha256")
    for k in keys:
        require(len({r[k] for r in rows}) == count, "Duplicate Sharvard identity " + k)
    require(len({r["speaker"] for r in rows}) == 1, "Unexpected source speakers")
    names = {"manifest.json", "source.json"}
    for i, r in enumerate(rows):
        require(r["lang"] == "es" and r["part"] == ("train" if training else "validation")
                and r["sourceSha256"] == SOURCE and r["file"] == f"{i:04d}.npz"
                and 0 < r["seconds"] <= 4, "Changed source row")
        names.add("features/" + r["file"])
        features(root, r)
    require(names == {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()},
            "Unexpected archive payload")
    require(math.isclose(sum(r["seconds"] for r in rows), m["distinctSeconds"], abs_tol=1e-8),
            "Source duration changed")
    return rows, m["distinctSeconds"]

def identity(r):
    return {k: r[k] for k in IDENTITIES}

def curriculum(idx, rows):
    # Prefer short complete replay utterances. Stable randomized ordering, no
    # replacement, equal originals per language, no target/reference at inference.
    eligible = [i for i,r in enumerate(idx["rows"])
                if r["record"]["lang"] == "en" and r["record"]["telephoneFeatureSha256"] is not None]
    eligible.sort(key=lambda i: (idx["rows"][i]["record"]["seconds"],
                                canonical_hash([idx["rows"][i]["record"]["id"], SEED])))
    require(len(eligible) >= 506, "Insufficient English replay")
    rng = np.random.default_rng(SEED)
    en = [eligible[int(i)] for i in rng.permutation(506)]
    es = [int(i) for i in rng.permutation(len(rows))]
    replay = [idx["rows"][i]["record"] for i in en]
    require(len(en) == len(set(en)) == len(es) == len(set(es)) == 506, "Incomplete balanced schedule")
    for k in IDENTITIES:
        require(len({r[k] for r in replay}) == 506
                and not ({r[k] for r in replay} & {r[k] for r in rows}), "Duplicate replay identity " + k)
    order = [{"en": en[2*j:2*j+2], "es": es[2*j:2*j+2]} for j in range(STEPS)]
    return order, replay

def schedule_receipt(idx, rows, seconds):
    order, replay = curriculum(idx, rows)
    return {"schema": SCHEMA, "parent": PARENT, "trainManifest": TRAIN,
            "replayIndex": TRAIN_INDEX, "order": order, "scheduleSha256": canonical_hash(order),
            "newSpanish": [dict(identity(r), speaker=r["speaker"], sentenceId=r["sentenceId"],
                                publisherWaveSha256=r["publisherWaveSha256"], seconds=r["seconds"]) for r in rows],
            "englishReplay": [identity(r) for r in replay], "spanishSeconds": seconds,
            "heldTraining": False, "canExecute": False, "promotionAllowed": False}

def update(net, opt, idx, folder, root, rows, entry):
    rr = paired_rows(idx, folder, entry["en"])
    for i in entry["es"]:
        rr.extend(features(root, rows[i]))
    require(len(rr) == 8 and collections.Counter(r[4]["lang"] for r in rr) == {"en": 4, "es": 4},
            "Unbalanced training presentation")
    net.train()
    f, n, _ = batch(rr)
    lp, k = net(f, n)
    loss = objective(lp, k, [r[2] for r in rr])
    opt.zero_grad(set_to_none=True)
    loss.backward()
    norm = torch.nn.utils.clip_grad_norm_(net.parameters(), 5., error_if_nonfinite=True)
    opt.step()
    return {"loss": float(loss.detach()), "gradientNorm": float(norm)}

def state(net, opt):
    return {"stateSha256": state_hash(net), "optimizerSha256": tensor_hash(opt.state_dict()),
            "rngSha256": tensor_hash(torch.get_rng_state())}

def save(root, name, net, opt, pos, receipt, history, parity):
    coverage = {lang: [i for b in receipt["order"][:pos] for i in b[lang]] for lang in ("en", "es")}
    require(all(len(v) == len(set(v)) == 2*pos for v in coverage.values()), "Invalid training coverage")
    s = {"schema": SCHEMA, "parent": PARENT, "position": pos, "steps": START+pos,
         "scheduleSha256": receipt["scheduleSha256"], "trainManifest": TRAIN,
         "replayIndex": TRAIN_INDEX, "history": history, "coverage": coverage,
         "model": net.state_dict(), "optimizer": opt.state_dict(), "rng": torch.get_rng_state(),
         "exactNextStepRecovery": parity, "heldTraining": False, "canExecute": False,
         "promotionAllowed": False, **state(net,opt)}
    p = root / (name + ".pt")
    tmp = root / (name + ".tmp")
    torch.save(s, tmp)
    tmp.replace(p)
    m = {k:v for k,v in s.items() if k not in ("model","optimizer","rng","history","coverage")}
    m.update({"checkpointSha256": digest(p), "parameters": sum(p.numel() for p in net.parameters()),
              "optimizerStates": len(opt.state_dict()["state"]), "distinctSpanish": len(coverage["es"]),
              "distinctEnglishReplay": len(coverage["en"]), "pairedPresentations": 8*pos,
              "newSpanishSecondsUsed": sum(receipt["newSpanish"][i]["seconds"] for i in coverage["es"]),
              "meanLoss": sum(x["loss"] for x in history)/pos})
    require(m["parameters"] == PARAMS and m["optimizerStates"] == 60 and m["stateSha256"] != STATE,
            "No genuine fixed-capacity learning")
    write(root / (name + ".json"), m)
    print("OA_GRU_SHARVARD_CHECKPOINT", m, flush=True)
    return m

def load_saved(root, name, net, opt, pos, receipt, parity):
    p = root / (name + ".pt")
    m = read(root / (name + ".json"))
    require(digest(p) == m["checkpointSha256"], "Changed saved checkpoint")
    s = torch.load(p, map_location="cpu", weights_only=True)
    require(s["schema"] == SCHEMA and s["parent"] == PARENT and s["position"] == pos
            and s["steps"] == START+pos and s["trainManifest"] == TRAIN and s["replayIndex"] == TRAIN_INDEX
            and s["scheduleSha256"] == receipt["scheduleSha256"]
            and s["exactNextStepRecovery"] is parity and s["heldTraining"] is False
            and s["canExecute"] is False and s["promotionAllowed"] is False
            and len(s["history"]) == pos
            and all(s["coverage"][l] == [i for b in receipt["order"][:pos] for i in b[l]]
                    for l in ("en", "es")), "Changed resume lineage")
    net.load_state_dict(s["model"], strict=True)
    opt.load_state_dict(s["optimizer"])
    torch.set_rng_state(s["rng"])
    require(all(state(net,opt)[k] == s[k] == m[k] for k in state(net,opt))
            and len(opt.state_dict()["state"]) == 60, "Changed resume state")
    return s

def train(a, resume):
    rows, seconds = sharvard(a.spanish, True)
    idx, folder = train_store(SimpleNamespace(archive=a.replay))
    receipt = schedule_receipt(idx, rows, seconds)
    net,opt = parent(a.parent)
    pos, history, parity = 0, [], False
    if resume:
        require(read(a.out/"schedule.json") == receipt, "Changed curriculum")
        s = load_saved(a.out, "midpoint", net,opt,MID,receipt,False)
        pos, history = MID, s["history"]
        metrics = update(net,opt,idx,folder,a.spanish,rows,receipt["order"][pos])
        require(read(a.out/"witness.json") == {"metrics":metrics, **state(net,opt),
                                                "midpointSha256":digest(a.out/"midpoint.pt")},
                "Exact interrupted next-step recovery failed")
        history.append(metrics)
        pos += 1
        parity = True
    else:
        a.out.mkdir(parents=True, exist_ok=False)
        write(a.out/"schedule.json", receipt)
    end = STEPS if resume else MID
    while pos < end:
        history.append(update(net,opt,idx,folder,a.spanish,rows,receipt["order"][pos]))
        pos += 1
        if pos % 16 == 0:
            print("OA_GRU_SHARVARD_STEP", START+pos, history[-1], flush=True)
    m = save(a.out,"final" if resume else "midpoint",net,opt,pos,receipt,history,parity)
    if resume:
        require(m["distinctSpanish"] == 506 and m["distinctEnglishReplay"] == 506
                and m["pairedPresentations"] == 2024 and math.isclose(m["newSpanishSecondsUsed"],seconds,abs_tol=1e-8),
                "Incomplete accepted training coverage")
    else:
        metrics = update(net,opt,idx,folder,a.spanish,rows,receipt["order"][pos])
        write(a.out/"witness.json", {"metrics":metrics, **state(net,opt),
                                     "midpointSha256":m["checkpointSha256"]})

@torch.no_grad()
def evaluate(a):
    rows,_ = sharvard(a.reserved,False)
    receipt = read(a.candidate/"schedule.json")
    require(receipt["schema"] == SCHEMA and receipt["parent"] == PARENT
            and receipt["trainManifest"] == TRAIN and receipt["replayIndex"] == TRAIN_INDEX
            and canonical_hash(receipt["order"]) == receipt["scheduleSha256"]
            and len(receipt["order"]) == STEPS and len(receipt["newSpanish"]) == 506
            and len(receipt["englishReplay"]) == 506, "Changed coverage receipt")
    for k in (*IDENTITIES,"speaker","sentenceId","publisherWaveSha256"):
        require(not ({r[k] for r in rows} & {r[k] for r in receipt["newSpanish"]}), "Held overlap " + k)
    for k in IDENTITIES:
        require(not ({r[k] for r in rows} & {r[k] for r in receipt["englishReplay"]}), "Held replay overlap " + k)
    a.out.mkdir(parents=True, exist_ok=False)
    for kind in ("parent","candidate"):
        net,opt = parent(a.parent)
        if kind == "candidate":
            load_saved(a.candidate,"final",net,opt,STEPS,receipt,True)
        initial = state_hash(net)
        net.eval()
        result, groups = [], {}
        for ci,condition in enumerate(("clean","telephone")):
            stats = {mode:new_stats() for mode in ("greedy","beam")}
            for j in range(0,len(rows),8):
                rr = rows[j:j+8]
                presentations = [features(a.reserved,r)[ci] for r in rr]
                f,n,_ = batch(presentations)
                lp,k = net(f,n)
                greedy = decode(lp,k)
                for i,r in enumerate(rr):
                    p,_ = search(lp[i,:int(k[i])].numpy().astype(np.float64))
                    hyp = {"greedy":greedy[i],"beam":string(p)}
                    for mode,h in hyp.items():
                        accumulate(stats[mode],r["reference"],h)
                    result.append({**identity(r),"speaker":r["speaker"],"condition":condition,
                                   "reference":r["reference"],**hyp})
            groups[condition] = {mode:finish(g) for mode,g in stats.items()}
        require(len(result) == 280 and state_hash(net) == initial, "Changed frozen evaluation")
        write(a.out/(kind+".json"),{"schema":SCHEMA,"kind":kind,"stateSha256":initial,
              "heldManifest":HELD,"groups":groups,"rows":result,"heldTraining":False,
              "canExecute":False,"promotionAllowed":False,
              "limitation":"140 read sentences from one reserved source speaker; no conversational or cross-source speaker claims."})
        print("OA_GRU_SHARVARD_EVAL",kind,groups,flush=True)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--public-human-asr-only", action="store_true", required=True)
    p.add_argument("--phase",choices=("first","finish","evaluate"),required=True)
    for k in ("parent","spanish","replay","reserved","candidate","out"):
        p.add_argument("--"+k,type=Path)
    a = p.parse_args()
    torch.set_num_threads(3)
    torch.set_num_interop_threads(1)
    torch.use_deterministic_algorithms(True)
    require(a.parent is not None and a.out is not None, "Missing required paths")
    if a.phase == "evaluate":
        require(a.reserved is not None and a.candidate is not None and a.spanish is None and a.replay is None,
                "Evaluation must not receive training-feature archives")
        evaluate(a)
    else:
        require(a.spanish is not None and a.replay is not None and a.reserved is None and a.candidate is None,
                "Training must not receive held inputs")
        train(a,a.phase == "finish")

if __name__ == "__main__":
    main()
