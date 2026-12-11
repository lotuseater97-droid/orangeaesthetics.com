"""English-only residual adaptation of exact retained bilingual voice.
Spanish takes the unchanged backbone output. No runtime teacher."""
from oa_voice_sentence_train import SentenceAcoustic,torch,nn,WIDTH,MELS
class EnglishResidualVoice(SentenceAcoustic):
    def __init__(self,tokens):
        super().__init__(tokens)
        self.en_duration=nn.Sequential(nn.Linear(WIDTH+2,64),nn.GELU(),nn.Linear(64,1))
        self.en_project=nn.Linear(MELS+WIDTH+1,96)
        self.en_context=nn.ModuleList([nn.Conv1d(96,96,5,padding=2*d,dilation=d) for d in (1,2,4)])
        self.en_mel=nn.Linear(96,MELS)
        for layer in (self.en_duration[-1],self.en_mel):
            nn.init.zeros_(layer.weight);nn.init.zeros_(layer.bias)
    def detailed(self,phones,lengths,lang,positions):
        mel,dur,weights,valid=super().detailed(phones,lengths,lang,positions)
        x,_=self.encoded(phones,lengths,lang)
        pooled=x.sum(1)/lengths[:,None].to(x.dtype)
        delta=.35*torch.tanh(self.en_duration(torch.cat((pooled,lengths.float().log()[:,None]/5,dur[:,None]),-1)).squeeze(-1))
        h=self.en_project(torch.cat((mel,weights@x,positions[:,:,None]),-1))
        for layer in self.en_context:h=h+nn.functional.gelu(layer(h.transpose(1,2)).transpose(1,2))
        corrected=(mel+.25*torch.tanh(self.en_mel(h))).clamp(0,1)
        en=lang==0
        return torch.where(en[:,None,None],corrected,mel),torch.where(en,dur+delta,dur),weights,valid
def english_timing(errors,groups):
    means=torch.stack([errors[groups==j].mean() for j in range(4)])
    if not bool(torch.isfinite(means).all()):raise ValueError("Incomplete English timing replay")
    weight=.5/4+.5*(4*means.detach()).softmax(0)
    return (weight*means).sum(),means.detach()
