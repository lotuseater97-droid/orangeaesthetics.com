"""Append new, diverse full-question native speech. Training-only teacher assets.
No original corpus regeneration, no V9, no model-dependent row selection.
New phrase holdout and reserved full-task source identities remain disjoint.
"""
import argparse,audioop,hashlib,io,json,subprocess,time,wave
from collections import defaultdict,Counter
from pathlib import Path
from oa_sequence import np,digest,canonical_hash,features,MAX_FRAMES,MAX_PHONE_TOKENS
from oa_phone_metrics import normalized,BASE_SHA
from oa_phrase_prepare import symbols
from oa_phrase_frontend import Frontend
from oa_complete_corpus import FRONT_SHA,QUESTIONS_SHA,HELD_SOURCE
from oa_sequence_corpus import native_wave,fetch_file
from custom_speech_v2_assets import ASSETS,ROOT
from custom_speech_diversity import PIPER,prepare_synthetic_pcm,Kokoro,KOKORO_REPO,KOKORO_REV,KOKORO_SHA,KOKORO_VOICES
from oa_more_speech import kokoro_native
from custom_speech_v2_train import augment_v2
from oa_full_question_model import SEM
SCHEMA="oa-full-question-expansion-v5"
V4_SHA="b0ca36c9018eff688c39b2bc020f1019a20555cc15cfce10dff9f2e766a7282f"
# All these identities were explicitly authorized as synthetic training
# sources in earlier development. The old full-task source holdouts remain
# held here, not globally unseen to preceding short-guided checkpoints.
# Additional speaker IDs from the same pinned, previously authorized
# LibriTTS model; validate against its immutable config. eSpeak variants
# are synthetic configurations, not independent human speakers.
NEW_LIBRI_IDS={41,206,389,570,741}
NEW_HELD_LIBRI_ID=731
HELD_SOURCE=set(HELD_SOURCE)|{'piper:en_US-libritts-high:799',f'piper:en_US-libritts-high:{NEW_HELD_LIBRI_ID}','espeak:es-la+f5'}
PROFILES={
 "en":[("en_US-libritts-high",41,"train"),("en_US-libritts-high",206,"train"),("en_US-libritts-high",389,"train"),("en_US-libritts-high",570,"train"),("en_US-libritts-high",741,"train"),("en_US-libritts-high",NEW_HELD_LIBRI_ID,"source")],
 "es":[("espeak","es-la+m4","train"),("espeak","es-la+f3","train"),("espeak","es+f4","train"),("es_MX-ald-medium",0,"train"),("es_ES-carlfm-x_low",0,"train"),("espeak","es-la+f5","source")]
}
V4_PIN={"en":"389a4ca6819c6808fbefada9ae7b699729bc35b8f3a4a24de9b8b5d257e5412f","es":"812318ef1f9c2048602bc389ebad655467d8103136d6c30f002aae711efb3bd1"}
V3_PIN={"en":"7372efbb6d78581928839b5d50e97f39ffe83a9dd9d9049539688329f308cc38","es":"7b8832d229793bebdfdedf824ddb6980b02e857230c4a025ebdc2a1d0fcf826f"}
CHALLENGE_PIN={"en":"d039572d7a4ad08841807f386d076b9ed4b2bf152c5032770e91bd79aa5773c1","es":"6fbce25089c60eabae96f65a8e36ae38d3b5d69a4685637a091c125ab42ceeb5"}
# New independently authored evaluation only; never add these to train.
# New train-only syntactic families; labels describe caller requests, not
# clinical answers. New held families below are separately authored and never
# used for gradient/count learning. Exact disjointness is mandatory.
SERVICES={"en":["Botox","Dysport","Xeomin","laser hair removal","microneedling","dermal fillers","IV hydration","glutathione"],
          "es":["Botox","Dysport","Xeomin","depilación láser","microneedling","rellenos dérmicos","hidratación intravenosa","glutatión"]}
TRAIN_FAMILIES={
 "en":[
 (["price"],"Before I decide about {s} could you explain what I would owe"),
 (["price"],"I am trying to budget for {s} and need the approximate charge"),
 (["service_info"],"Could reception tell me whether you provide {s} at this clinic"),
 (["service_info"],"I was wondering if your service list includes {s}"),
 (["service_request"],"Please help me request an initial consultation about {s}"),
 (["service_request"],"I would like your staff to arrange a visit to discuss {s}"),
 (["callback"],"Would someone from the office call me back about {s}"),
 (["price","hours"],"I need to know what {s} costs and when the office opens"),
 (["service_info","membership"],"Do you offer {s} and what are the membership benefits"),
 (["service_request","callback"],"Help me request a consultation about {s} and have someone call"),
 (["unknown"],"I was only repeating what a friend paid for {s}"),
 (["unknown"],"I do not want to make a new appointment for {s}"),
 (["unknown"],"Please disregard the earlier request I made about {s}"),
 (["clinical"],"I have a medical question about the side effects of {s}")],
 "es":[
 (["price"],"Antes de decidir sobre {s} quisiera saber cuánto tendría que pagar"),
 (["price"],"Estoy calculando el presupuesto para {s} y necesito el importe aproximado"),
 (["service_info"],"Podría recepción decirme si ofrecen {s} en este consultorio"),
 (["service_info"],"Quisiera saber si su lista de servicios incluye {s}"),
 (["service_request"],"Ayúdeme a solicitar una consulta inicial sobre {s}"),
 (["service_request"],"Quisiera que el personal organizara una visita para hablar de {s}"),
 (["callback"],"Podría alguien del consultorio devolverme la llamada sobre {s}"),
 (["price","hours"],"Necesito saber cuánto cuesta {s} y cuándo abre el consultorio"),
 (["service_info","membership"],"Ofrecen {s} y cuáles son las ventajas de membresía"),
 (["service_request","callback"],"Ayúdeme a solicitar una consulta sobre {s} y que alguien me llame"),
 (["unknown"],"Solo estaba repitiendo lo que una amiga pagó por {s}"),
 (["unknown"],"No quiero concertar una cita nueva para {s}"),
 (["unknown"],"Por favor ignore la solicitud anterior que hice sobre {s}"),
 (["clinical"],"Tengo una pregunta médica sobre los efectos secundarios de {s}")]
}
FRESH={
 "en":[
 (["price"],"What kind of expense should I plan for a single treatment"),
 (["price"],"May I find out the usual amount charged for a skin appointment"),
 (["service_info"],"Which procedures are performed at your aesthetic practice"),
 (["service_info"],"Is a treatment involving skin needles among your offerings"),
 (["hours"],"At what times can a prospective client contact reception"),
 (["hours"],"On which days does your staff answer the office phone"),
 (["location"],"Where should a new client travel for the first visit"),
 (["location"],"Can you point me toward the building housing the practice"),
 (["service_request"],"Would reception assist with getting my first assessment scheduled"),
 (["service_request"],"Could somebody help coordinate an appointment to talk with the team"),
 (["callback"],"Can I ask the office to ring me at a convenient time"),
 (["callback"],"Would you pass on my request for a return telephone call"),
 (["membership"],"What would joining the monthly clinic program involve"),
 (["membership"],"How does someone become a member of the practice plan"),
 (["price","membership"],"Tell me about the membership benefits and the charge for treatment"),
 (["hours","service_request"],"When are you available and can you help arrange a visit"),
 (["location","callback"],"Give me the clinic address and ask someone to phone me"),
 (["unknown"],"The number I mentioned was from a different office receipt"),
 (["unknown"],"I have changed my mind about requesting a new visit"),
 (["unknown"],"A coworker was describing her previous skin treatment"),
 (["unknown"],"I am reading aloud a price printed on a leaflet"),
 (["human"],"Could I speak with an actual member of reception"),
 (["clinical"],"A medical professional needs to answer my question about a reaction"),
 (["emergency"],"I am having serious trouble breathing and need immediate help")],
 "es":[
 (["price"],"Qué gasto tendría que prever para un solo tratamiento"),
 (["price"],"Puedo averiguar la cantidad habitual que cobran por una visita de piel"),
 (["service_info"],"Qué procedimientos realizan en su consultorio estético"),
 (["service_info"],"Tienen entre sus servicios un tratamiento con agujas en la piel"),
 (["hours"],"A qué horas puede un cliente nuevo comunicarse con recepción"),
 (["hours"],"Qué días contesta el personal el teléfono del consultorio"),
 (["location"],"A dónde tendría que viajar un cliente para la primera visita"),
 (["location"],"Puede indicarme el edificio donde se encuentra la clínica"),
 (["service_request"],"Podría recepción ayudarme a programar mi valoración inicial"),
 (["service_request"],"Podría alguien coordinar una cita para conversar con el equipo"),
 (["callback"],"Puedo pedir al consultorio que me llame a una hora conveniente"),
 (["callback"],"Podría transmitir mi petición de una llamada de vuelta"),
 (["membership"],"Qué implica inscribirse en el programa mensual de la clínica"),
 (["membership"],"Cómo se incorpora una persona al plan de socios del consultorio"),
 (["price","membership"],"Cuénteme las ventajas para socios y cuánto cobran por el tratamiento"),
 (["hours","service_request"],"Cuándo atienden y pueden ayudarme a concertar una visita"),
 (["location","callback"],"Deme la dirección de la clínica y pida que alguien me llame"),
 (["unknown"],"La cantidad mencionada estaba en un recibo de otro consultorio"),
 (["unknown"],"He cambiado de opinión sobre solicitar una nueva visita"),
 (["unknown"],"Una compañera describía su tratamiento de piel anterior"),
 (["unknown"],"Estoy leyendo en voz alta un precio impreso en un folleto"),
 (["human"],"Podría hablar con una persona de recepción"),
 (["clinical"],"Un profesional médico debe responder mi pregunta sobre una reacción"),
 (["emergency"],"Tengo mucha dificultad para respirar y necesito ayuda inmediata")]
}
V2_PIN={"en":"f2a75cca5e8bd86db360f3f0d6e3fd65c2411e375499ab2089aa667d2a35f59a","es":"c34b282137f664c1dd74b74fcb5d9e249562f0976d648857adb6bc86dacf70d7"}
TRAIN_COND=("clean","phone6db","phone12db","phone18db")
DEV_COND=("clean","phone12db")
PHRASES_PER_LANG=180
def write(p,x):
    tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding="utf8");tmp.replace(p)
def sha(b):return hashlib.sha256(b).hexdigest()
def identity(lang,phones):return lang,tuple(phones)
def make_plan(lang,old,base,v4,prior,v2,v3,acoustic_v4,challenge):
    bm=json.loads(base.read_text(encoding="utf8"))
    if digest(base)!=BASE_SHA or digest(old/"frontend.json")!=FRONT_SHA or digest(old/"questions.json")!=QUESTIONS_SHA:raise ValueError("Changed exact prior corpora")
    front=Frontend(old/"frontend.json",FRONT_SHA)
    oldq=json.loads((old/"questions.json").read_text(encoding="utf8"))
    used_text={(r["lang"],normalized(r["text"])) for r in oldq}
    used_phones={identity(r["lang"],r["phones"]) for r in oldq}
    pm=json.loads((prior/"manifest.json").read_text(encoding="utf8"))
    expected={"en":"f07900f46d4df2752907115e1710c44ef970c130f8cf97f7c09a9c39d25fb429","es":"abeb1a2b4ccaa22ef7a662d12d66373bd6ff97e2a064af529ad961ac720256a9"}[lang]
    if digest(prior/"manifest.json")!=expected or pm["complete"] is not True or digest(prior/"plan.json")!=pm["planSha256"]:raise ValueError("Changed previous expansion identity")
    for r in json.loads((prior/"plan.json").read_text(encoding="utf8")):
        used_text.add((lang,normalized(r["text"])));used_phones.add(identity(lang,r["phones"]))
    v2m=json.loads((v2/"manifest.json").read_text(encoding="utf8"))
    if digest(v2/"manifest.json")!=V2_PIN[lang] or v2m["complete"] is not True or digest(v2/"plan.json")!=v2m["planSha256"]:raise ValueError("Changed exact v2 expansion")
    for r in json.loads((v2/"plan.json").read_text(encoding="utf8")):
        used_text.add((lang,normalized(r["text"])));used_phones.add(identity(lang,r["phones"]))
    v3m=json.loads((v3/"manifest.json").read_text(encoding="utf8"))
    if digest(v3/"manifest.json")!=V3_PIN[lang] or v3m["complete"] is not True or digest(v3/"plan.json")!=v3m["planSha256"]:raise ValueError("Changed complete v3 plan")
    if digest(challenge/"plan.json")!=CHALLENGE_PIN[lang]:raise ValueError("Changed fixed challenge")
    v4m=json.loads((acoustic_v4/"manifest.json").read_text(encoding="utf8"))
    if digest(acoustic_v4/"manifest.json")!=V4_PIN[lang] or v4m["complete"] is not True or digest(acoustic_v4/"plan.json")!=v4m["planSha256"]:raise ValueError("Changed complete v4 corpus")
    for path in (v3/"plan.json",acoustic_v4/"plan.json",challenge/"plan.json"):
        for r in json.loads(path.read_text(encoding="utf8")):
            used_text.add((lang,normalized(r["text"])));used_phones.add(identity(lang,r["phones"]))
    for l,rs in bm["lookup"].items():
        used_text.update((l,normalized(t)) for t in rs)
        used_phones.update(identity(l,p) for p in rs.values())
    m=json.loads((v4/"manifest.json").read_text(encoding="utf8"))
    rows=[{k:r[k] for k in ("lang","text","labels")} for r in json.loads((v4/"train.json").read_text(encoding="utf8"))]
    if m["synthetic"] is not True or m["trainSha256"]!=V4_SHA or sha(json.dumps(rows,ensure_ascii=False,separators=(",",":")).encode())!=V4_SHA:raise ValueError("Changed exact V4 train corpus")
    ids={t:i for i,t in enumerate(front.tokens[:front.listener_tokens])}
    groups=defaultdict(list)
    for r in rows:
        if r["lang"]!=lang or not 14<=len(r["text"])<=85 or (lang,normalized(r["text"])) in used_text or not r["labels"] or any(x not in SEM for x in r["labels"]):continue
        if "unknown" in r["labels"] and len(r["labels"])!=1:continue
        # Balance complete intent families and length buckets, without
        # selecting only phrases our recognizer already understands.
        family="+".join(sorted(r["labels"]))
        groups[(family,min(2,(len(r["text"])-14)//24))].append(r)
    for g in groups.values():g.sort(key=lambda r:canonical_hash(["full-expand-v5",r]))
    selected=[]
    while len(selected)<PHRASES_PER_LANG and any(groups.values()):
        for key,pool in sorted(groups.items()):
            if not pool or len(selected)>=PHRASES_PER_LANG:continue
            r=pool.pop(0);t=(lang,normalized(r["text"]))
            if t in used_text:continue
            s=symbols(lang,r["text"])
            if not 12<=len(s)<=110 or any(x not in ids for x in s):continue
            phones=[ids[x] for x in s];k=identity(lang,phones)
            if k in used_phones:continue
            used_text.add(t);used_phones.add(k)
            part="held_phrase" if int(canonical_hash([lang,phones,"expanded-full-v5"])[:8],16)%5==0 else "train"
            selected.append({**r,"phones":phones,"part":part})
    if len(selected)!=PHRASES_PER_LANG or min(Counter(r["part"] for r in selected).values())<24:raise ValueError("Incomplete distinct phrase plan")
    if not {"train","held_phrase"}=={r["part"] for r in selected}:raise ValueError("Missing held phrase split")
    # Independently authored held-only text must be new against every acoustic
    # plan and the exact standalone V4 training text. Keep all old held sets.
    v4text={(r["lang"],normalized(r["text"])) for r in rows}
    fresh=[]
    for labels,text in FRESH[lang]:
        t=(lang,normalized(text));s=symbols(lang,text)
        if t in used_text or t in v4text or not 12<=len(s)<=110 or any(x not in ids for x in s):continue
        phones=[ids[x] for x in s];k=identity(lang,phones)
        if k in used_phones:continue
        used_text.add(t);used_phones.add(k)
        fresh.append({"lang":lang,"text":text,"labels":labels,"phones":phones,"part":"held_phrase","origin":"independently-authored-held-v5"})
    if len(fresh)<16:raise ValueError("Insufficient genuinely new held questions")
    # Reserve held-only text before adding any new authored train families.
    # Whole sentence phone/text exact match is forbidden across all plans.
    authored=[]
    for labels,pattern in TRAIN_FAMILIES[lang]:
        for service in SERVICES[lang]:
            text=pattern.format(s=service);t=(lang,normalized(text));s=symbols(lang,text)
            if t in used_text or t in v4text or not 12<=len(s)<=110 or any(x not in ids for x in s):continue
            phones=[ids[x] for x in s];k=identity(lang,phones)
            if k in used_phones:continue
            used_text.add(t);used_phones.add(k)
            authored.append({"lang":lang,"text":text,"labels":labels,"phones":phones,"part":"train","origin":"new-authored-train-v5"})
    if len(authored)<80:raise ValueError("Insufficient new train family diversity")
    return front,selected+authored+fresh
def asset(root,name):
    item=ASSETS.get(name) or PIPER.get(name)
    if not item or not item.get("sha256"):raise ValueError("Unpinned source")
    root.mkdir(parents=True,exist_ok=True)
    url=f"{ROOT}/resolve/{item['revision']}/{item['folder']}/"
    hashes={}
    for suffix,remote,cap in ((".MODEL_CARD","MODEL_CARD",64000),(".onnx.json",name+".onnx.json",200000),(".onnx",name+".onnx",150000000)):
        path=root/(name+suffix)
        if not path.exists():fetch_file(url+remote,path,cap)
        hashes[suffix]=digest(path)
    if hashes[".onnx"]!=item["sha256"]:raise ValueError("Changed pinned voice")
    card=(root/(name+".MODEL_CARD")).read_text(encoding="utf8")
    if "cardContains" in item and not all(v.lower() in card.lower() for v in item["cardContains"]):raise ValueError("Changed voice license")
    return {**item,"hashes":hashes}
def render(voice,sid,text,rng,need,conds):
    from piper_tts import SynthesisConfig
    why=""
    for attempt in range(5):
        # Whole utterance retry, not crop/keyword replacement. Faster and
        # slower alternatives address bounded native length and IPA density.
        scale=float(rng.uniform(.88,1.10)) if attempt==0 else (1.0,1.15,.83,.70)[attempt-1]
        out=io.BytesIO()
        try:
            with wave.open(out,"wb") as w:voice.synthesize_wav(text,w,syn_config=SynthesisConfig(speaker_id=sid,length_scale=scale,noise_scale=.5,noise_w_scale=.333))
            raw,rate=native_wave(out.getvalue())
            narrow=audioop.ratecv(raw,2,1,rate,8000,None)[0]
            pcm,quality=prepare_synthetic_pcm(narrow)
            variants=[]
            for cond in conds:
                augseed=int(rng.integers(0,2**32));b=augment_v2(pcm,np.random.default_rng(augseed),cond,len(conds)>2)
                f=features(b)
                if f is None or (len(f)+1)//2<need:raise ValueError("Complete phone sequence not covered by frames")
                variants.append((cond,b,f,augseed))
            return raw,rate,variants,quality,scale,attempt
        except ValueError as e:why=str(e)
    raise ValueError("No usable complete rendition: "+why)
_KOKORO=None
_KOKORO_SOURCE=None
def kokoro_assets(root):
    global _KOKORO,_KOKORO_SOURCE
    if _KOKORO is not None:return _KOKORO,_KOKORO_SOURCE
    root.mkdir(parents=True,exist_ok=True)
    url=f"https://huggingface.co/{KOKORO_REPO}/resolve/{KOKORO_REV}/"
    hashes={}
    for filename,cap,expected in (("README.md",64000,None),("VOICES.md",64000,None),("config.json",64000,None),("kokoro-v1_0.pth",350000000,KOKORO_SHA)):
        path=root/("kokoro-"+filename)
        if not path.exists():fetch_file(url+filename,path,cap)
        hashes[filename]=digest(path)
        if expected is not None and hashes[filename]!=expected:raise ValueError("Changed pinned generator")
    if "apache-2.0" not in (root/"kokoro-README.md").read_text(encoding="utf8").lower():raise ValueError("Changed source license")
    for name,pin in KOKORO_VOICES.items():
        path=root/(name+".pt")
        if not path.exists():fetch_file(url+"voices/"+path.name,path,2000000)
        hashes[path.name]=digest(path)
        if hashes[path.name]!=pin:raise ValueError("Changed source voice")
    _KOKORO_SOURCE={"repo":KOKORO_REPO,"revision":KOKORO_REV,"license":"Apache-2.0 per upstream card","hashes":hashes,"pronunciation":"es-419"}
    _KOKORO=Kokoro(root)
    return _KOKORO,_KOKORO_SOURCE
def render_kokoro(voice,sid,text,rng,need,conds):
    reason=""
    for attempt in range(4):
        try:
            raw,rate,pcm,quality=kokoro_native(voice,sid,"es-419",text,rng,attempt)
            variants=[]
            for cond in conds:
                seed=int(rng.integers(0,2**32));b=augment_v2(pcm,np.random.default_rng(seed),cond,len(conds)>2)
                f=features(b)
                if f is None or (len(f)+1)//2<need:raise ValueError("Complete target lacks time coverage")
                variants.append((cond,b,f,seed))
            return raw,rate,variants,quality,None,attempt
        except ValueError as e:reason=str(e)
    raise ValueError("No usable complete rendition: "+reason)
def render_espeak(voice,sid,text,rng,need,conds):
    from oa_sequence_corpus import render_native
    reason=""
    for attempt in range(5):
        try:
            raw,rate,pcm,quality=render_native("espeak",sid,None,text,rng,attempt)
            variants=[]
            for cond in conds:
                seed=int(rng.integers(0,2**32));b=augment_v2(pcm,np.random.default_rng(seed),cond,len(conds)>2)
                f=features(b)
                if f is None or (len(f)+1)//2<need:raise ValueError("Incomplete whole-utterance alignment")
                variants.append((cond,b,f,seed))
            return raw,rate,variants,quality,None,attempt
        except ValueError as e:reason=str(e)
    raise ValueError("No complete synthetic eSpeak rendition: "+reason)
def generate(out,assets,lang,name,sid,role,plan):
    from piper_tts import PiperVoice
    if name=="espeak":
        if (name,sid,role) not in PROFILES[lang]:raise ValueError("Unapproved eSpeak profile")
        card=next((p for p in (Path("/usr/share/doc/espeak-ng/copyright"),Path("/usr/share/doc/espeak-ng-data/copyright")) if p.is_file()),None)
        if card is None:raise ValueError("Missing installed generator license")
        source={"engine":"espeak-ng","version":subprocess.check_output(["espeak-ng","--version"],text=True).strip(),"profile":sid,"licenseFileSha256":digest(card),"syntheticConfiguration":True}
        voice_id="espeak:"+sid;voice=None;renderer=render_espeak
    elif name=="kokoro":
        if lang!="es" or sid not in KOKORO_VOICES or role!="train":raise ValueError("Invalid authorized synthetic source")
        voice,source=kokoro_assets(assets);voice_id="kokoro:"+sid;renderer=render_kokoro
        card=assets/"kokoro-README.md"
    else:
        source=asset(assets,name);voice_id=f"piper:{name}:{sid}"
        allowed=source.get("train",source.get("ids",[]))
        new_profile=name=="en_US-libritts-high" and ((sid in NEW_LIBRI_IDS and role=="train") or (sid==NEW_HELD_LIBRI_ID and role=="source"))
        if (sid not in allowed and not new_profile) or sid in source.get("dev",[]):raise ValueError("Reserved speaker")
        if new_profile:source={**source,"authorizedNewModelSpeakerId":sid}
        cfg=json.loads((assets/(name+".onnx.json")).read_text(encoding="utf8"))
        if not 0<=sid<cfg["num_speakers"]:raise ValueError("Unknown speaker identity")
        voice=PiperVoice.load(str(assets/(name+".onnx")),use_cuda=False);renderer=render
        card=assets/(name+".MODEL_CARD")
    if (role=="source")!=(voice_id in HELD_SOURCE):raise ValueError("Wrong full-source partition")
    planned=[r for r in plan if role=="train" or r["part"]=="held_phrase"]
    ident={"synthetic":True,"schema":SCHEMA,"lang":lang,"voice":voice_id,"role":role,"source":source,"planSha256":canonical_hash(planned),"codeSha256":digest(Path(__file__))}
    folder=out/"shards"/canonical_hash(ident);folder.mkdir(parents=True,exist_ok=False)
    (folder/"MODEL_CARD").write_bytes(card.read_bytes())
    meta=[];arrays=[];offset=foff=0;failures=[]
    with (folder/"native.pcm").open("wb") as native:
        for r in planned:
            part="dev_source" if role=="source" else "dev_phrase" if r["part"]=="held_phrase" else "train"
            conds=TRAIN_COND if part=="train" else DEV_COND
            rng=np.random.default_rng(int(canonical_hash([ident,r])[:16],16))
            need=len(r["phones"])+sum(a==b for a,b in zip(r["phones"],r["phones"][1:]))
            try:raw,rate,variants,quality,scale,attempt=renderer(voice,sid,r["text"],rng,need,conds)
            except ValueError as e:
                failures.append({"text":r["text"],"part":part,"reason":str(e)});continue
            native.write(raw)
            row={**r,"part":part,"voice":voice_id,"nativeRate":rate,"nativeOffset":offset,"nativeBytes":len(raw),"nativeSha256":sha(raw),"quality":quality,"lengthScale":scale,"attempt":attempt,"conditions":[]}
            offset+=len(raw)
            for cond,pcm,f,seed in variants:
                row["conditions"].append({"condition":cond,"offset":foff,"frames":len(f),"pcmSha256":sha(pcm),"augmentationSeed":seed})
                arrays.append(f.astype(np.float16));foff+=len(f)
            meta.append(row)
            if offset>160*1024*1024:raise ValueError("Native shard bound")
    if not arrays:raise ValueError("No native recordings")
    np.save(folder/"frames.npy",np.concatenate(arrays),allow_pickle=False)
    write(folder/"rows.json",meta);write(folder/"failures.json",failures)
    manifest={"identity":ident,"complete":not failures and len(meta)==len(planned),"plannedNative":len(planned),"nativeRows":len(meta),"conditionRows":sum(len(r["conditions"]) for r in meta),"frames":foff,"seconds":sum(r["nativeBytes"]/2/r["nativeRate"] for r in meta),"partCounts":dict(Counter(r["part"] for r in meta)),"conditionCounts":dict(Counter(r["part"] for r in meta for _ in r["conditions"])),"failures":len(failures),"files":{n:digest(folder/n) for n in ("native.pcm","frames.npy","rows.json","failures.json","MODEL_CARD")}}
    write(folder/"manifest.json",manifest)
    print("OA_EXPANSION_V5_SHARD "+json.dumps({k:v for k,v in manifest.items() if k!="identity"}|{"voice":voice_id}),flush=True)
    return manifest
def verify(root,manifest):
    # Verify actual saved native and feature payloads and partitions before
    # a later training job consumes them; no failure row silently becomes training.
    plan=json.loads((root/"plan.json").read_text(encoding="utf8"))
    if digest(root/"plan.json")!=manifest["planSha256"]:raise ValueError("Changed expansion plan")
    lookup={r["text"]:r for r in plan}
    for sm in manifest["shards"]:
        ident=sm["identity"];folder=root/"shards"/canonical_hash(ident)
        if json.loads((folder/"manifest.json").read_text(encoding="utf8"))!=sm:raise ValueError("Changed expansion shard")
        for n,h in sm["files"].items():
            if digest(folder/n)!=h:raise ValueError("Changed payload "+n)
        rows=json.loads((folder/"rows.json").read_text(encoding="utf8"));f=np.load(folder/"frames.npy",mmap_mode="r",allow_pickle=False)
        if f.shape!=(sm["frames"],40) or f.dtype!=np.float16 or not np.isfinite(f).all() or len(rows)!=sm["nativeRows"]:raise ValueError("Invalid saved frame payload")
        offset=foff=0
        with (folder/"native.pcm").open("rb") as native:
            for r in rows:
                expected=lookup[r["text"]]
                part="dev_source" if ident["role"]=="source" else "dev_phrase" if expected["part"]=="held_phrase" else "train"
                if r["part"]!=part or (part=="dev_source" and expected["part"]!="held_phrase") or r["phones"]!=expected["phones"] or r["labels"]!=expected["labels"] or r["nativeOffset"]!=offset:raise ValueError("Partition or target changed")
                b=native.read(r["nativeBytes"])
                if sha(b)!=r["nativeSha256"]:raise ValueError("Changed native waveform")
                offset+=len(b)
                expected_cond=TRAIN_COND if part=="train" else DEV_COND
                if tuple(c["condition"] for c in r["conditions"])!=expected_cond:raise ValueError("Incomplete condition set")
                for c in r["conditions"]:
                    if c["offset"]!=foff or not 1<=c["frames"]<=MAX_FRAMES:raise ValueError("Changed frame offset")
                    foff+=c["frames"]
        if offset!=(folder/"native.pcm").stat().st_size or foff!=len(f):raise ValueError("Incomplete saved audio/features")
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True);p.add_argument("--lang",choices=("en","es"),required=True)
    for n in ("old","base","v4","prior","v2","v3","acoustic_v4","challenge","assets","out"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();front,plan=make_plan(a.lang,a.old,a.base,a.v4,a.prior,a.v2,a.v3,a.acoustic_v4,a.challenge)
    a.out.mkdir(parents=True,exist_ok=False);write(a.out/"plan.json",plan)
    m={"synthetic":True,"schema":SCHEMA,"lang":a.lang,"complete":False,"tokens":front.tokens,"planSha256":digest(a.out/"plan.json"),"frontendSha256":FRONT_SHA,"v4TrainSha256":V4_SHA,"previousExpansionSha256":digest(a.prior/"manifest.json"),"v2ExpansionSha256":digest(a.v2/"manifest.json"),"v3ExpansionSha256":digest(a.v3/"manifest.json"),"v4ExpansionSha256":digest(a.acoustic_v4/"manifest.json"),"newAuthoredTraining":sum(r.get("origin")=="new-authored-train-v5" for r in plan),"excludedChallengePlanSha256":digest(a.challenge/"plan.json"),"independentlyAuthoredHeld":sum(r.get("origin")=="independently-authored-held-v5" for r in plan),"newPhrases":len(plan),"phrasePartitions":dict(Counter(r["part"] for r in plan)),"shards":[],"profileErrors":[]}
    write(a.out/"manifest.json",m)
    for name,sid,role in PROFILES[a.lang]:
        try:m["shards"].append(generate(a.out,a.assets,a.lang,name,sid,role,plan))
        except Exception as e:m["profileErrors"].append({"voice":(name+":"+sid if name in ("kokoro","espeak") else f"piper:{name}:{sid}"),"error":str(e)})
        write(a.out/"manifest.json",m)
    verify(a.out,m)
    m["complete"]=not m["profileErrors"] and len(m["shards"])==len(PROFILES[a.lang]) and all(s["complete"] for s in m["shards"])
    m["nativeRows"]=sum(s["nativeRows"] for s in m["shards"]);m["conditionRows"]=sum(s["conditionRows"] for s in m["shards"])
    write(a.out/"manifest.json",m)
    print("OA_EXPANSION_V5_RESULT "+json.dumps({k:v for k,v in m.items() if k not in ("tokens","shards")}|{"profiles":len(m["shards"]),"nativeHours":sum(s["seconds"] for s in m["shards"])/3600,"manifestSha256":digest(a.out/"manifest.json")}),flush=True)
    if not m["complete"]:raise ValueError("Incomplete planned recording expansion; verified completed data retained, failures explicitly listed")
if __name__=="__main__":main()
