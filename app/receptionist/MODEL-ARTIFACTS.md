# Model and training artifact register — 2026-12-10 UTC

Purpose: retain exact independently trained model/data lineage and avoid recreating successful work. Current baseline evidence: [SYSTEM-AUDIT.md](SYSTEM-AUDIT.md), detailed internal hashes in [DEVELOPMENT-LOG.md](DEVELOPMENT-LOG.md). All are synthetic-only training/development artifacts. No release-ready bundle, actual patient data, or approval to redistribute source voices. All listed current artifacts confirmed available and unexpired in GitHub Actions at audit. **They expire on 2026-12-24 UTC (14-day CI retention); Git commits retain code and recorded hashes, NOT these large files.** No permanent external archive or paid storage was verified/created. Copy critical archives before expiry to an already authorized local backup or other existing approved no-paid storage. Do not commit large binaries, publish a release or create paid infrastructure just for retention.

| Run | Artifact name | ID | Role |
|---|---|---:|---|
| [48498497554](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48498497554) | oa-custom-repaired-synthetic-features | 16380442267 | V3–V6 immutable fixed-grid base train/dev |
| 48498497554 | oa-custom-speech-v3-repaired-diagnostic | 16380841555 | V3 comparison |
| 48498497554 | oa-custom-speech-v4-diagnostic | 16380012261 | V4 initialization/comparison |
| [48499131190](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48499131190) | oa-spoken-number-synthetic-pcm | 16380600878 | Fixed number audio |
| 48499131190 | oa-spoken-number-diagnostics | 16380146221 | V2 original number evidence |
| [48501230386](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48501230386) | oa-custom-v8-paired-controller-pcm | 16380608197 | Fixed familiar/separate controller/development audio |
| 48501230386 | oa-custom-speech-v5-diagnostic | 16379334148 | V5 comparator |
| 48501230386 | oa-custom-v5-spoken-number-comparison | 16380314646 | Number baseline |
| [48504126880](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48504126880) | oa-custom-v6-synthetic-extension | 16384372908 | 13 independently resumable shards, 16,665 extra rows |
| 48504126880 | oa-custom-speech-v6-diagnostic | 16383729230 | V6 trained models |
| 48504126880 | oa-custom-v6-spoken-number-comparison | 16384944123 | V6 paired results |
| [48508647415](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48508647415) | oa-sequence-training-shards | 16385263488 | 8 full-resolution profiles, native PCM, phone plan |
| 48508647415 | oa-sequence-training-checkpoint | 16385264099 | Exact model + optimizer, 192 steps (607,044,642 inner bytes) |
| 48508647415 | oa-sequence-trained-weights | 16384474552 | FP32 original trained weights |
| 48508647415 | oa-sequence-int8-diagnostic | 16384249585 | INT8 inference artifact |
| 48508647415 | oa-sequence-precision-comparison | 16387575009 | Fixed PCM paired format results |
| [48509159475](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48509159475) | oa-own-dialogue-diagnostic | 16384748402 | V1 text, model, original dev |
| [48511275912](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48511275912) | oa-own-voice-spectral-targets | 16387680090 | Own TTS immutable target corpus |
| 48511275912 | oa-own-voice-training | 16386855586 | Own acoustic/vocoder weights and checkpoint |
| 48511275912 | oa-own-voice-export | 16386570970 | Own numeric runtime acoustic/vocoder |
| 48511275912 | oa-own-voice-samples | 16385736519 | 32 generated heldout WAVs and metrics |
| [48511730022](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48511730022) | oa-language-v2-data | 16386800811 | 7,408 train and two heldout sets |
| 48511730022 | oa-language-v2-model | 16385751704 | Own V2 text model + exact comparison rows |
| [48512113341](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48512113341) | oa-own-combined-resource-windows-latest | 16387466413 | Windows model-only runtime evidence |
| 48512113341 | oa-own-combined-resource-ubuntu-latest | 16386656396 | Linux model-only runtime evidence |
| [48512113230](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48512113230) | receptionist-portable-172bc73f75af5db222fed92ae83b2e78b3ba520b | 16385941868 | Legacy typed/voice source ZIP and checksum |
| [48511275792](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48511275792) | oa-sequence-more-shards | 16386914501 | Verified 10 new profiles, 4,996 examples; extension manifest 761163d0e7dba11e996bf54451df2e007a486a0603626c19cb6074dd17d6c162, expires Dec24 |
| 48511275792 | pending | — | Continued model/optimizer/export/eval active, register after verified |
| [48515227755](https://github.com/lotuseater97-droid/orangeaesthetics.com/actions/runs/48515227755) | oa-language-v3-data | 16387214681 | 8,777 training rows and three disjoint dev sets |
| 48515227755 | oa-language-v3-model | 16387519378 | V3 own trained weights/comparison; SHA a52e698accdc8a57b9e5314a212530d073e90af4d293cbb39e65612ad6dcc76c |

## Preserve and restore procedure (manual / existing authorized storage)

- Prioritize sequence native feature shards and exact model/optimizer checkpoint, current TTS corpus/checkpoint/export, V2 dialogue data/model and original fixed audio; older V4–V6 base/features and evidence for comparisons. Use the authenticated GitHub run page to download the named artifact or already installed/authenticated GitHub CLI, e.g. `gh run download 48508647415 --repo lotuseater97-droid/orangeaesthetics.com --name oa-sequence-training-checkpoint --dir <approved-backup>/48508647415/oa-sequence-training-checkpoint`. Separate directory per artifact; avoid overwriting an earlier copy. GitHub CLI may extract the outer archive; retain inner manifest/source files. No API credentials in logs or source. Keep raw native synthetic data, cards and weights private to authorized development; review redistribution rights before any sharing.
- Record retrieval date, exact run/name/artifact ID, stored location (no credentials), file sizes and SHA256; verify the inner manifest/hash contracts on actual restored files, not just a file name or ZIP size. Test one actual restore/resume with existing validators before treating the backup as durable. Current known inner SHA256: original sequence corpus manifest `41fbca08b48c1b2d33fa556e1c5572e8aec45611e9b8c79baaf1758df3c70a78`; checkpoint `93035c5123003b8886fd7c3085dc4b0db611e44f936fa29479a255cc879ce021`; FP32 weights `854c1e29055b83ec9b5f5bacbe97ce1e1ce6caa76e883d2e397b0d6d85df146c`; INT8 ONNX `bedd53b150d6f49838121d188c73646d54ccab82fbfc6c9e60a1292279c93984`; own voice checkpoint `2dea0b4fadb0928352c465e5dc3d1b2e727ae821716173b0da91dacbf1545dd3`; own language V2 raw weights `c9aaab5f52c1294b57645bf7811ba6c1cef46e5867115c52a4acb23e6f8152c5`. Remaining exact manifests and component hashes in development log.
- If an artifact is expired/missing, do not silently substitute, or call a regeneration identical without comparing hashes. Use authorized preserved bytes, validate and explicitly document any unavoidable regeneration. Existing workflows have exact run/artifact inputs and bounded resume; if source changes invalidate a shard, preserve the old evidence and make a versioned replacement. Add new artifacts and expiry dates when verified. Retention is a real open operational risk; do not mark closed until actual durable copies have been verified.
