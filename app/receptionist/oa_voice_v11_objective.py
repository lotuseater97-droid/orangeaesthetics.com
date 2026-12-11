"""Waveform-consistent Spanish residual training from the retained V9 branch.
Use the exact own frozen vocoder and phase estimator, no reference phase.
"""
from oa_voice_quality_train import NeuralPhase,waveform_from_phase,spectral_distance,torch,nn
from oa_voice_math import FFT,HOP,WIN,SCALE,LOG_RANGE
from oa_voice_v9_objective import objective,spanish_spectral_parameter

def wave_objective(mel,linear,phase,target):
    if mel.shape[0]!=1 or len(target.shape)!=2 or mel.shape[1]!=linear.shape[1] or target.shape!=(1,(mel.shape[1]-1)*HOP):
        raise ValueError("Unaligned bounded native waveform target")
    wav=waveform_from_phase(linear,phase(mel,linear))
    multi=sum(spectral_distance(wav,target,k) for k in (256,512,1024))/3
    window=torch.as_tensor(WIN,device=wav.device,dtype=wav.dtype)
    mag=torch.stft(wav,n_fft=FFT,hop_length=HOP,win_length=FFT,window=window,center=True,pad_mode="constant",return_complex=True).abs().transpose(1,2)
    expected=torch.exp((linear.clamp(0,1)-1)*LOG_RANGE)*SCALE
    if mag.shape!=expected.shape:raise ValueError("Changed waveform analysis length")
    consistent=(mag.clamp(min=1e-7).log()-expected.clamp(min=1e-7).log()).abs().mean()/LOG_RANGE
    # RMS energy envelope at 20ms, not sample-phase imitation.
    n=320
    usable=(wav.shape[-1]//n)*n
    if usable<n:raise ValueError("Insufficient bounded native waveform")
    pred_rms=(wav[:,:usable].reshape(1,-1,n).square().mean(-1)+1e-8).sqrt()
    target_rms=(target[:,:usable].reshape(1,-1,n).square().mean(-1)+1e-8).sqrt()
    envelope=(pred_rms.log()-target_rms.log()).abs().mean()/LOG_RANGE
    loss=.6*multi+.25*consistent+.15*envelope
    return loss,{"spectral":float(multi.detach()),"consistency":float(consistent.detach()),"envelope":float(envelope.detach())}
