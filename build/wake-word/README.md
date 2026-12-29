# The words Chute wakes up for

- `phrase.json`: the words as people read them, the spellings speech engines give the name (the real one first), and how sure the model has to be.
- `model.onnx`: the model that listens for them, made with [LiveKit WakeWord](https://github.com/livekit/livekit-wakeword) (Apache 2.0), standard type.

Without `model.onnx` Chute offers nothing of this in its settings. Another phrase is another model with its own `phrase.json`; no code changes.

To try it before there is a model for "Hey Chute", take `hey_livekit.onnx` from a [release of LiveKit WakeWord](https://github.com/livekit/livekit-wakeword/releases), name it `model.onnx`, and put "Hey LiveKit" with the names "livekit" and "live kit" in `phrase.json`.
