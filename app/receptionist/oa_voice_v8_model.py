"""Language-specific trainable residuals on exact v7 voice, diagnostic only."""
from oa_voice_v7_model import EnglishResidualVoice,torch,nn,WIDTH,MELS
class CorpusResidualVoice(EnglishResidualVoice):
    def __init__(self,tokens):
        super().__init__(tokens)
        self.v5_duration=nn.ModuleList([nn.Sequential(nn.Linear(WIDTH+2,64),nn.GELU(),nn.Linear(64,1)) for _ in range(2)])
        self.v5_project=nn.ModuleList([nn.Linear(MELS+WIDTH+1,96) for _ in range(2)])
        self.v5_context=nn.ModuleList([nn.ModuleList([nn.Conv1d(96,96,5,padding=2*d,dilation=d) for d in (1,2,4)]) for _ in range(2)])
        self.v5_mel=nn.ModuleList([nn.Linear(96,MELS) for _ in range(2)])
        for net in self.v5_duration:nn.init.zeros_(net[-1].weight);nn.init.zeros_(net[-1].bias)
        for net in self.v5_mel:nn.init.zeros_(net.weight);nn.init.zeros_(net.bias)
    def detailed(self,phones,lengths,lang,positions):
        mel,dur,weights,valid=super().detailed(phones,lengths,lang,positions)
        x,_=self.encoded(phones,lengths,lang)
        pool=x.sum(1)/lengths[:,None].to(x.dtype)
        dinput=torch.cat((pool,lengths.float().log()[:,None]/5,dur[:,None]),-1)
        minput=torch.cat((mel,weights@x,positions[:,:,None]),-1)
        out=[];ds=[]
        for i in (0,1):
            ds.append(.30*torch.tanh(self.v5_duration[i](dinput).squeeze(-1)))
            h=self.v5_project[i](minput)
            for layer in self.v5_context[i]:h=h+nn.functional.gelu(layer(h.transpose(1,2)).transpose(1,2))
            out.append(.30*torch.tanh(self.v5_mel[i](h)))
        return (mel+torch.where((lang==0)[:,None,None],out[0],out[1])).clamp(0,1),dur+torch.where(lang==0,ds[0],ds[1]),weights,valid
