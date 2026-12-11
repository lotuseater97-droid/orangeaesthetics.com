"""Recover the exact completed 768-step speaking model after a manifest
filename error. Export and evaluate saved weights only; no retraining."""
import argparse,json
from pathlib import Path
from shutil import copyfile
from oa_voice_sentence_train import SentenceAcoustic,torch,sha,count,MELS
from oa_own_voice_train import SpectralVocoder
HASHES={"acoustic.pt":"77995bdb0acbc38be9b18ec34f062b27ef778b46dddeda137b92cefed5eb12ad","vocoder.pt":"ffb1e9b70aba8736d186f199f410dcb551aa6004cf7b0be2a0c5a17f443b2cc5","phase.pt":"b48d158813a01f150f2b0a07fed7bbca4da341d31cdb68850dedc2b5d28b9720","sentence-checkpoint.pt":"bff49c7da0268f41be9808b946080ca5d44869610dfa3cf1deb88637f8dc245c","sentence-training-plan.json":"a5d8250e48a3463ab40ba734284d028826fcea80f1e013be28def8fdbd4854e4"}
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--synthetic",action="store_true",required=True)
    for n in ("saved","detail","detail_export","out","exportout"):p.add_argument("--"+n,type=Path,required=True)
    a=p.parse_args();torch.set_num_threads(2)
    for n,want in HASHES.items():
        if sha(a.saved/n)!=want:raise ValueError("Changed recovered artifact "+n)
    prior=json.loads((a.detail/"manifest.json").read_text(encoding="utf8"))
    if prior["acousticSha256"]!="e7d475218bf682049422129a8a5464db68d6723abb808f3f4e74f8cbd0f3d383" or prior["detailCheckpointSha256"]!="507792ea6708adf4f3761ef80d95d0bdc84ee3de84fdfc96dcb0015b6a0a7f20" or sha(a.detail/"detail-checkpoint.pt")!=prior["detailCheckpointSha256"] or sha(a.detail_export/"phase.onnx")!=prior["phaseOnnxSha256"]:raise ValueError("Changed previous voice lineage")
    saved=torch.load(a.saved/"sentence-checkpoint.pt",map_location="cpu",weights_only=True)
    if saved["step"]!=768 or saved["initialAcousticSha256"]!=prior["acousticSha256"] or "optimizer" not in saved:raise ValueError("Incomplete saved training state")
    ac=SentenceAcoustic(len(prior["tokens"]));v=SpectralVocoder()
    for name,model,key in (("acoustic",ac,"model"),("vocoder",v,"vocoder")):
        w=torch.load(a.saved/(name+".pt"),map_location="cpu",weights_only=True)
        if set(w)!=set(saved[key]) or any(not torch.equal(x,saved[key][k]) for k,x in w.items()):raise ValueError("Weights/checkpoint mismatch")
        model.load_state_dict(w,strict=True);model.eval()
    plan=json.loads((a.saved/"sentence-training-plan.json").read_text(encoding="utf8"))
    if {k:len(v) for k,v in plan.items()}!={"en":155,"es":162}:raise ValueError("Changed completed training plan")
    a.out.mkdir(parents=True,exist_ok=False);a.exportout.mkdir(parents=True,exist_ok=False)
    for n in HASHES:copyfile(a.saved/n,a.out/n)
    copyfile(a.detail_export/"phase.onnx",a.exportout/"phase.onnx")
    phones=torch.tensor([[2,3,4,5],[3,4,5,0]]);n=torch.tensor([4,3]);lang=torch.tensor([0,1]);pos=torch.linspace(0,1,60)[None].repeat(2,1)
    torch.onnx.export(ac,(phones,n,lang,pos),str(a.exportout/"acoustic.onnx"),input_names=["phones","lengths","language","positions"],output_names=["mel","log_frames"],dynamic_axes={"phones":{0:"batch",1:"tokens"},"lengths":{0:"batch"},"language":{0:"batch"},"positions":{0:"batch",1:"frames"},"mel":{0:"batch",1:"frames"},"log_frames":{0:"batch"}},opset_version=17,dynamo=False)
    torch.onnx.export(v,(torch.zeros(1,60,MELS),),str(a.exportout/"vocoder.onnx"),input_names=["mel"],output_names=["linear"],dynamic_axes={"mel":{0:"batch",1:"frames"},"linear":{0:"batch",1:"frames"}},opset_version=17,dynamo=False)
    m={**prior,"durationArchitecture":"sentence-alignment-shared-bilingual-v1","sentenceSteps":768,"newNativeTrainingRows":{"en":155,"es":162},"sentenceTrainingPlanSha256":HASHES["sentence-training-plan.json"],"initialAcousticSha256":prior["acousticSha256"],"sentenceCheckpointSha256":HASHES["sentence-checkpoint.pt"],"acousticParameters":count(ac),"vocoderParameters":count(v),"recoveredFromRun":48688827122,"recoveredTrainingArtifact":16476471225,"retrained":False,"limitation":"Exact completed 768-step saved sentence voice recovered after manifest filename error. No human intelligibility acceptance."}
    for name in ("acoustic","vocoder","phase"):
        m[name+"Sha256"]=sha(a.out/(name+".pt"))
        m[name+"OnnxSha256"]=sha(a.exportout/(name+".onnx"))
        m[name+"OnnxBytes"]=(a.exportout/(name+".onnx")).stat().st_size
    for root in (a.out,a.exportout):(root/"manifest.json").write_text(json.dumps(m,ensure_ascii=False,indent=2),encoding="utf8")
    print("OA_SENTENCE_VOICE_RECOVERED "+json.dumps({k:v for k,v in m.items() if k!="tokens"}),flush=True)
if __name__=="__main__":main()
