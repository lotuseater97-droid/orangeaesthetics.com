# Receptionist development log

Historical detailed audit and checkpoints: [Issue #8](https://github.com/lotuseater97-droid/orangeaesthetics.com/issues/8).

## 2026-12-08 — verified baseline before branch-local plan
- `ebac12a26d1f3a07336748f0ea26b01bf1b36c14` (main baseline 6e9bdd31aae2d460e70e7d786dd464aba0e8b9f8).
- CI 48188706275: Linux 47 JS + 10 Python, Windows 47 JS + 10 Python, zero fail/skip per OS. Windows preview prerequisite check passed. Actual Windows Vosk and TTS not tested.
- CI 48188706323: real Linux Vosk, eSpeak/FFmpeg and model-file doctor passed. English callback and Spanish service request stored with automatic boundaries; actual PCM over localhost fixture bridge passed. General 8/24, restricted 22/24 (16/18 supported, 0/6 unknown false accepts, 2/4 exact brands); same small synthetic benchmark, no customer-call accuracy claim.
- CI 48188706234 static audit success, dry run only.
- User requested full development plan in branch first, then implementation and a continuation prompt. MASTER-PLAN.md preserves original issue requirements and explicitly resolves prior deferment; WORK-ORDER.md sequences unfinished work. No root plan change, merge or deployment.
