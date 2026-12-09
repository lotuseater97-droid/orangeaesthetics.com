"""Optional quiet-frame conditioning for synthetic guided ASR experiments only."""
import audioop

def condition_pcm(pcm, rate):
    if not isinstance(pcm,bytes) or rate not in (8000,16000) or not 0 < len(pcm) <= rate*16 or len(pcm)%2:
        raise ValueError("Invalid bounded PCM")
    size=rate//100*2
    frames=[pcm[i:i+size] for i in range(0,len(pcm),size)]
    energy=[audioop.rms(x,2) for x in frames]
    nonzero=sorted(x for x in energy if x>=40)
    if len(nonzero)<12:
        return pcm
    floor=nonzero[len(nonzero)//5]
    peak=nonzero[(len(nonzero)*9)//10]
    # Only suppress quiet regions when an estimated elevated floor and clear dynamics exist.
    if floor<100 or peak<floor*2.5:
        return pcm
    gain=1.0
    output=[]
    for i,frame in enumerate(frames):
        near=max(energy[max(0,i-2):i+3])
        target=1.0 if near>=floor*2.2 else max(.3,min(1.0,(near/floor-.7)/1.5))
        # Fast release protects onsets; gradual attenuation avoids sharp transitions.
        gain=target if target>gain else .65*gain+.35*target
        output.append(audioop.mul(frame,2,gain))
    return b"".join(output)
