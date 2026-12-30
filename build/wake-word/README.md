# The words Chute wakes up for

- `phrase.json`: the words as people read them, the spellings speech engines give the name (the real one first), and how sure the model has to be.
- `model.onnx`: the model that listens for them, made with [LiveKit WakeWord](https://github.com/livekit/livekit-wakeword) (Apache 2.0), standard type.

Without `model.onnx` Chute offers nothing of this in its settings. Another phrase is another model with its own `phrase.json`; no code changes.

## The model for "Hey Chute"

Trained on 2026-12-29 with livekit-wakeword 2.2.0, 5,000 steps, with `scripts/wake-word/train.py`.

- **Speech:** 1,650 generated clips and only of Rime and Cartesia, whose terms allow this kind of model. Close-sounding phrases that must not wake it: "hey shoe", "hey you", "hey jude", "hey suit", "a chute", "he should" and others.
- **Background sound:** MUSAN and DNS Challenge noise (CC BY 4.0), MIT room responses, LibriSpeech and FLEURS (CC BY 4.0), Common Voice (CC0).

Measured with `scripts/wake-word/measure.py`, on voices, rooms and noise that were not in the training:

| Threshold | Heard, of 150 clips | False alarms, in 7.8 hours of music, meetings and interviews |
|---|---|---|
| 0.5 | 88% | 6 |
| **0.55** | **86%** | **2** |
| 0.6 | 84% | 1 |
| 0.7 | 79% | 0 |

The threshold was chosen on this same test. Most clips have noise in them. With several people talking at once it hears 11 of 18 (at 0.5). Phrases such as "hey shoe" wake it 22 times in 110; then the text decides whether a task starts. All voices are made by a computer and speak English.
