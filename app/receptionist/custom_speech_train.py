"""Train OA weights on synthetic eSpeak variants only.
Train/dev voices and negative texts are separate. V8/Piper and V9 assets are
not read by training. No real speech or external inference service.
"""
import argparse
import audioop
import hashlib
import io
import json
import subprocess
import time
import wave
from pathlib import Path
from custom_speech import (LANGS,VOCAB,UNKNOWN,RATE,classes,features,pcm8,
                           train,forward,save_model,MIN_SCORE,MIN_MARGIN,np)

VOICES={
 "en":{"train":["en-us+m1","en-us+m3","en-us+f2","en-gb+f3"],"dev":["en-us+f4","en-gb+m4"]},
 "es":{"train":["es+m1","es+m3","es+f2","es-la+f3"],"dev":["es+f4","es-la+m4"]},
}
NEGATIVES={
 "en":{"train":["the weather will change","a truck is outside","please pass the salt","this is a book","not a treatment","I did not ask for that","my brother has seven cats","the door is locked","there is a sign on the wall","I have a blue jacket","say that word to my friend","never send the message","the bus comes at noon","I am just looking","do not book anything","maybe tomorrow","I do not agree","one and three","two or five","yes please","no thanks","one two three four","cancel the television subscription"],
       "dev":["the kettle is boiling","a bicycle is by the window","I have a green umbrella","neither choice is right","four plus seven","no please don't","what does the poster say"]},
 "es":{"train":["va a cambiar el clima","hay un camión afuera","pásame la sal","esto es un libro","no es un tratamiento","yo no pedí eso","mi hermano tiene siete gatos","la puerta está cerrada","hay un letrero en la pared","tengo una chaqueta azul","dile esa palabra a mi amigo","nunca envíes el mensaje","el autobús llega al mediodía","solo estoy mirando","no reserves nada","quizás mañana","no estoy de acuerdo","uno y tres","dos o cinco","sí por favor","no gracias","uno dos tres cuatro","cancela la suscripción de televisión"],
       "dev":["el agua está hirviendo","hay una bicicleta junto a la ventana","tengo un paraguas verde","ninguna opción es correcta","cuatro más siete","no por favor no","qué dice el cartel"]},
}
def negative_phrases(lang,split):
    values=list(NEGATIVES[lang][split])
    names=["Botox","Dysport","Xeomin","PRP","NAD plus"]
    for name in names:
        values += ([f"not interested in {name}",f"the package says {name}"] if lang=="en" else
                   [f"no me interesa {name}",f"el paquete dice {name}"]) if split=="train" else (
                   [f"I read about {name} yesterday",f"anything other than {name}"] if lang=="en" else
                   [f"ayer leí sobre {name}",f"cualquier cosa excepto {name}"])
    return values

def synthesize(voice,phrase,speed,pitch):
    result=subprocess.run(["espeak-ng","--stdout","-v",voice,"-s",str(speed),"-p",str(pitch),"--",phrase],
                          stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,check=True)
    with wave.open(io.BytesIO(result.stdout),"rb") as wav:
        if wav.getnchannels()!=1 or wav.getsampwidth()!=2:
            raise ValueError("Unexpected synthetic voice format")
        rate=wav.getframerate()
        pcm=wav.readframes(rate*8+1)
    return pcm8(pcm,rate)

def augment(pcm,rng,condition):
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)
    # Training conditions include bounded gain, noise and G.711 telephone quantization.
    gain=float(rng.uniform(.65,1.1))
    x=x*gain
    if condition!="clean":
        snr=12 if condition=="phone12db" else 6
        rms=float(np.sqrt(np.mean(x*x)))
        x=x+rng.normal(0,max(1,rms/(10**(snr/20))),len(x))
    out=np.clip(x,-32768,32767).astype("<i2").tobytes()
    return audioop.ulaw2lin(audioop.lin2ulaw(out,2),2) if condition!="clean" else out

def corpus(lang,split,seed):
    rng=np.random.default_rng(seed)
    labels=classes(lang)
    entries=[(label,phrase) for label in labels[1:] for phrase in VOCAB[lang][label]["phrases"]]
    entries += [(UNKNOWN,p) for p in negative_phrases(lang,split)]
    x,y,meta=[],[],[]
    voices=VOICES[lang][split]
    for label,phrase in entries:
        for i,voice in enumerate(voices):
            pcm=synthesize(voice,phrase,int(rng.integers(135,190)),int(rng.integers(40,63)))
            for condition in ("clean","phone12db","phone6db") if split=="train" else ("clean","phone12db"):
                f=features(augment(pcm,rng,condition))
                if f is None:
                    raise ValueError("Synthetic sample has no usable features: "+phrase)
                x.append(f);y.append(labels.index(label))
                meta.append({"class":label,"voice":voice,"condition":condition,"phrase":phrase})
    return np.stack(x),np.array(y),meta

def evaluate(x,y,meta,weights):
    p=forward(x,weights)
    order=np.argsort(p,axis=1)
    best=order[:,-1];second=order[:,-2]
    accepted=(best!=0)&(p[np.arange(len(y)),best]>=MIN_SCORE)&((p[np.arange(len(y)),best]-p[np.arange(len(y)),second])>=MIN_MARGIN)
    rows={}
    for condition in ("clean","phone12db"):
        select=np.array([m["condition"]==condition for m in meta])
        pos=select&(y!=0);neg=select&(y==0)
        rows[condition]={"supported":int(pos.sum()),"correct":int((pos&accepted&(best==y)).sum()),
                         "wrongAccepted":int((pos&accepted&(best!=y)).sum()),
                         "negative":int(neg.sum()),"falseAccept":int((neg&accepted).sum()),
                         "rejectedSupported":int((pos&~accepted).sum())}
    return rows

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--synthetic",action="store_true",required=True)
    p.add_argument("--out",required=True)
    p.add_argument("--epochs",type=int,default=70,choices=range(1,101))
    args=p.parse_args()
    output=Path(args.out)
    output.mkdir(parents=True,exist_ok=False)
    manifest={"synthetic":True,"architecture":"OA-v1 log-mel 128-hidden MLP","seed":20261209,
              "numpy":np.__version__,"epochs":args.epochs,"scoreFloor":MIN_SCORE,"marginFloor":MIN_MARGIN,
              "synthesizer":subprocess.check_output(["espeak-ng","--version"],text=True).strip(),
              "voiceSplit":VOICES,"languages":{}}
    for i,lang in enumerate(LANGS):
        t=time.perf_counter()
        x,y,train_meta=corpus(lang,"train",20261209+i)
        dx,dy,dev_meta=corpus(lang,"dev",20261309+i)
        weights=train(x,y,len(classes(lang)),20261409+i,args.epochs)
        path=output/(lang+".npz")
        save_model(path,lang,weights)
        row={"classes":classes(lang),"trainSamples":len(y),"devSamples":len(dy),
             "trainManifestSha256":hashlib.sha256(json.dumps(train_meta,sort_keys=True).encode()).hexdigest(),
             "devManifestSha256":hashlib.sha256(json.dumps(dev_meta,sort_keys=True).encode()).hexdigest(),
             "weightsSha256":hashlib.sha256(path.read_bytes()).hexdigest(),"bytes":path.stat().st_size,
             "parameters":sum(w.size for w in weights),"elapsedSeconds":round(time.perf_counter()-t,2),
             "development":evaluate(dx,dy,dev_meta,weights)}
        (output/(lang+"-corpus.json")).write_text(json.dumps({"train":train_meta,"dev":dev_meta},ensure_ascii=False),encoding="utf8")
        manifest["languages"][lang]=row
        print("CUSTOM_SPEECH_TRAIN "+json.dumps({"lang":lang,**row}),flush=True)
    (output/"manifest.json").write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding="utf8")
    print("CUSTOM_SPEECH_TOTAL "+json.dumps({"bytes":sum(x["bytes"] for x in manifest["languages"].values()),
          "trainSamples":sum(x["trainSamples"] for x in manifest["languages"].values()),
          "devSamples":sum(x["devSamples"] for x in manifest["languages"].values())}),flush=True)
if __name__=="__main__":
    main()
