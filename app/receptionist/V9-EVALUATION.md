# V9 additional synthetic speaker evaluation (not executed yet)

Use only after reviewing the v8 Parakeet evidence. This set is frozen before
the first Parakeet v8 evaluation result. It is new task combinations, known
approved vocabulary and new synthesized voices, not representative human
caller validation. Never fit confidence thresholds on v9 and then report v9
as an independent result.

24 tasks (12 per language), 20 negatives, 60 utterances. Clean and seeded
12 dB G.711 mu-law narrowband conditions. Actual controller, explicit keypad
confirmation, negative rejection and fallback measurements are unchanged.
The fixture generator records model/config and PCM hashes; v9 requires
the two distinct model hashes before evaluating.

Speaker assets for disposable CI or explicit local installation only:
- Norman US English, public-domain training data per model card:
  https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/norman/medium/MODEL_CARD
- Claude Mexican Spanish, Apache-2.0 training data per model card:
  https://huggingface.co/rhasspy/piper-voices/blob/main/es/es_MX/claude/high/MODEL_CARD

Use the exact revisions, folders, filenames and SHA256 in
guided-task-v9-cases.mjs. Fetch the corresponding .onnx.json and MODEL_CARD
from the same revision, not an unpinned main path; verify ONNX SHA256.
No distribution or production voice approval is granted. No model download
from the receptionist runtime.

With the existing explicit pinned Python/Piper/Vosk/Parakeet test dependencies
and model directories, run from repository root (example POSIX shell):

```sh
node app/receptionist/guided-task-benchmark.mjs --cases --v9 > /tmp/oa-v9.json
python app/receptionist/piper_fixtures.py --synthetic --mode recognition --cases /tmp/oa-v9.json --out /tmp/oa-v9-pcm --en-voice "$NORMAN_ONNX" --es-voice "$CLAUDE_ONNX"
node app/receptionist/guided-task-benchmark.mjs "$EN_VOSK" "$ES_VOSK" /tmp/oa-v9-pcm --v9
node app/receptionist/guided-task-benchmark.mjs "$EN_VOSK" "$ES_VOSK" /tmp/oa-v9-pcm --v9 --parakeet-model "$PARAKEET"
```

The same PCM must be used for both candidates. If v8 shows unsuitable
confidence, do not execute a second unmodified Parakeet sweep merely to
obtain a different number. If v8 is promising, compare the fixed v9 set
once, measuring false accepts, wrong proposed treatments, fallback,
task completion and latency separately. No live transport or real data.
