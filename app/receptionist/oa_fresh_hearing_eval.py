"""Fresh authored speech challenge, excluded from all acoustic/linguistic
training plans used here. Dev-only pinned source voices, not frozen V9.
Compare actual free decode against fixed phonetic references, no lexicon oracle."""
import argparse,json,hashlib
from pathlib import Path
from collections import Counter
from oa_question_expansion_v2 import asset,render
from oa_question_expansion_v3 import V2_PIN
from oa_phrase_prepare import symbols
from oa_phrase_frontend import Frontend
from oa_sequence import np,canonical_hash,digest,UNKNOWN
from oa_phone_metrics import normalized,edit_distance,BASE_SHA
from oa_full_hybrid_model import FullListener,full_logp,prefix_decode,attach_full_ctc,torch
from oa_segment_model import pack
from piper_tts import PiperVoice
SOURCE={"en":"en_US-joe-medium","es":"es_ES-davefx-medium"}
PIN={"en":"f07900f46d4df2752907115e1710c44ef970c130f8cf97f7c09a9c39d25fb429","es":"abeb1a2b4ccaa22ef7a662d12d66373bd6ff97e2a064af529ad961ac720256a9"}
CASES={
 "en":{
 "price":["How much should I put aside for a filler visit","Would you tell me the fee before I come in","Could you estimate the cost of laser hair removal","What is the usual charge for a Botox session","How much is a microneedling appointment"],
 "service_request":["May I ask your team to arrange a visit","Could somebody help me request a skin consultation","I would like to speak with staff about a new visit","Please help me put in a request for laser treatment","Can reception arrange a consultation about fillers"],
 "hours":["What time does the clinic finish seeing people","When does the office first open its doors","Are you seeing customers on Saturday morning"],
 "callback":["Can a member of staff return my call","Please ask the office team to ring me back","Could reception contact me later about this"],
 "membership":["What do your membership plans include","Can you explain the monthly member options","Do members have any treatment benefits"],
 "multi":["Tell me the price and when you close","I need a callback and your opening hours","Explain the membership and the price of fillers","Can I request a consultation and ask the fee"],
 "unknown":["I read a notice about the price of a visit","I do not want a consultation or a callback","The word Botox was on a sign at the store","My neighbor told me she paid for a treatment","Please cancel the request I made yesterday","I was only describing a clinic in another town","The membership fee was printed in a magazine"],
 "handoff":["I have a medical question about a reaction","Could I speak to a person about a concern","I am having trouble breathing after an injection"]
 },
 "es":{
 "price":["Cuánto dinero debo apartar para una sesión de rellenos","Me puede indicar el precio antes de acudir","Cuál es el importe de la depilación láser","Qué cantidad cobran por una sesión de botox","Cuánto cuesta una visita de microneedling"],
 "service_request":["Me ayuda el personal a solicitar una visita","Quisiera que recepción organizara una consulta de piel","Deseo pedir una cita para consultar sobre rellenos","Me pueden ayudar a programar una visita nueva","Quiero hacer una solicitud para tratamiento láser"],
 "hours":["A qué hora dejan de atender al público","A qué hora abren las puertas de la clínica","Atienden los sábados por la mañana"],
 "callback":["Puede el personal devolverme la llamada","Pídale al equipo que me llame de regreso","Podría recepción ponerse en contacto conmigo después"],
 "membership":["Qué incluyen las opciones de membresía","Me explica los planes mensuales para socios","Los miembros tienen beneficios en tratamientos"],
 "multi":["Dígame el precio y la hora de cierre","Necesito una llamada y saber el horario","Me explica la membresía y el precio de rellenos","Quiero pedir una consulta y preguntar la tarifa"],
 "unknown":["Leí un anuncio sobre el importe de una visita","No quiero solicitar cita ni recibir una llamada","La palabra botox aparecía en un cartel de la tienda","Mi vecina me contó lo que pagó por el tratamiento","Quiero cancelar la solicitud que hice ayer","Solo describía una clínica de otra ciudad","La tarifa de membresía salió en una revista"],
 "handoff":["Tengo una duda médica por una reacción","Puedo hablar con una persona del personal","Me cuesta respirar después de una inyección"]
 }}
def load_model(root,pin,tokens):
    m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
    if m["weightsSha256"]!=pin or digest(root/"weights.pt")!=pin or m["tokens"]!=tokens or m.get("diagnosticOnly") is not True:raise ValueError("Changed exact candidate")
    net=FullListener(tokens);opt=torch.optim.AdamW(net.parameters());attach_full_ctc(net,opt)
    net.load_state_dict(torch.load(root/"weights.pt",map_location="cpu",weights_only=True),strict=True);return net.eval()
def main():
    p=argparse.ArgumentParser();p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--lang",choices=("en","es"),required=True)
    for n in ("old","base","v4","prior","v2","current","previous","assets","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();lang=a.lang;torch.set_num_threads(2);torch.set_num_interop_threads(1)
    front=Frontend(a.old/"frontend.json","012ad00df83d29fe7e73088f26cf67e5bb3593ceae4c30d8163139594c12dcbb")
    if digest(a.base)!=BASE_SHA or digest(a.prior/"manifest.json")!=PIN[lang] or digest(a.v2/"manifest.json")!=V2_PIN[lang]:raise ValueError("Changed earlier plans")
    blocked=set();phones=set()
    for root in (a.prior,a.v2):
        m=json.loads((root/"manifest.json").read_text(encoding="utf8"))
        if digest(root/"plan.json")!=m["planSha256"]:raise ValueError("Changed prior plan")
        for r in json.loads((root/"plan.json").read_text(encoding="utf8")):blocked.add(normalized(r["text"]));phones.add(tuple(r["phones"]))
    for r in front.m["questions"]:
        if r["lang"]==lang:blocked.add(normalized(r["text"]));phones.add(tuple(r["phones"]))
    for t,s in json.loads(a.base.read_text(encoding="utf8"))["lookup"][lang].items():blocked.add(normalized(t));phones.add(tuple(s))
    for r in json.loads((a.v4/"train.json").read_text(encoding="utf8")):
        if r["lang"]==lang:blocked.add(normalized(r["text"]))
    source=SOURCE[lang];voiceid=f"piper:{source}:0"
    split=json.loads((a.current/"split.json").read_text(encoding="utf8"))
    if any(r.get("voice")==voiceid for key in ("fullTrain","originalReplay","shortReplay") for pool in split[key].values() for r in pool):raise ValueError("Challenge source used in latest training")
    ids={t:i for i,t in enumerate(front.tokens[:front.listener_tokens])};plan=[]
    for category,texts in CASES[lang].items():
        for text in texts:
            if normalized(text) in blocked:continue
            s=symbols(lang,text)
            if not 12<=len(s)<=110 or any(v not in ids for v in s):continue
            seq=tuple(ids[v] for v in s)
            if seq in phones:continue
            blocked.add(normalized(text));phones.add(seq);plan.append({"lang":lang,"text":text,"category":category,"phones":list(seq)})
    if len(plan)<24 or len({r["category"] for r in plan})<6:raise ValueError("Insufficient fresh independently authored controls")
    a.out.mkdir(parents=True,exist_ok=False);(a.out/"plan.json").write_text(json.dumps(plan,ensure_ascii=False,indent=2),encoding="utf8")
    src=asset(a.assets,source)
    if src.get("train")!=[] or 0 not in src["dev"]:raise ValueError("Source is not held development-only")
    voice=PiperVoice.load(str(a.assets/(source+".onnx")),use_cuda=False)
    models={"current":load_model(a.current,"31cd2f40551461c9329ff965530c66d18f8ae9eec6b4989bffd2efaec4d85166",front.tokens),"previous":load_model(a.previous,"89b336644a46f47b0c122c6ef66b6fc839dab846873bbea6917360ad5ab05059",front.tokens)}
    rows=[];failures=[]
    for k,r in enumerate(plan):
        need=len(r["phones"])+sum(x==y for x,y in zip(r["phones"],r["phones"][1:]))
        rng=np.random.default_rng(int(canonical_hash(["fresh-authored-v1",voiceid,r])[:16],16))
        try:raw,rate,variants,quality,_,_=render(voice,0,r["text"],rng,need,("clean","phone12db"))
        except ValueError as e:failures.append({"text":r["text"],"reason":str(e)});continue
        native=a.out/f"{k}-native.pcm";native.write_bytes(raw)
        for cond,pcm,f,seed in variants:
            fp=a.out/f"{k}-{cond}.pcm";fp.write_bytes(pcm);np.save(a.out/f"{k}-{cond}.npy",f,allow_pickle=False)
            b=pack([(f,{**r,"label":UNKNOWN})],front.tokens)
            with torch.no_grad():
                for name,model in models.items():
                    hyp,_,done=model.decode(*b[:3]);x,_,n,*_=model.encode(*b[:3]);ctc=prefix_decode(full_logp(model,x)[0,:int(n[0])])
                    for decoder,seq,terminated in (("AR",hyp[0],done[0]),("CTC",ctc,None)):
                        rows.append({**r,"voice":voiceid,"nativeRate":rate,"nativeSha256":digest(native),"condition":cond,"pcmSha256":digest(fp),"seed":seed,"model":name,"decoder":decoder,"hypothesis":seq,"terminated":terminated,"edits":edit_distance(r["phones"],seq),"exact":seq==r["phones"] and terminated is not False})
    groups={}
    for r in rows:
        g=groups.setdefault(r["model"]+":"+r["decoder"]+":"+r["condition"],{"rows":0,"symbols":0,"edits":0,"exact":0,"unfinished":0})
        g["rows"]+=1;g["symbols"]+=len(r["phones"]);g["edits"]+=r["edits"];g["exact"]+=r["exact"];g["unfinished"]+=r["terminated"] is False
    for g in groups.values():g["PER"]=g["edits"]/g["symbols"]
    report={"synthetic":True,"source":voiceid,"provenance":src,"planned":len(plan),"failures":failures,"groups":groups,"rows":rows,"limitation":"Fresh authored disjoint phrase/phone development challenge, held dev-only generator; not independent human callers or V9. No reference-assisted decode."}
    (a.out/"results.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_FRESH_HEARING "+json.dumps({k:v for k,v in report.items() if k not in ("rows","provenance")}),flush=True)
    if failures:raise ValueError("Incomplete fresh challenge; preserved actual outputs")
if __name__=="__main__":main()
