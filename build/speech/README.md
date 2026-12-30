`silero.onnx` is Silero VAD 6.3 (https://github.com/snakers4/silero-vad), MIT licence, Copyright (c) 2020-present Silero Team.
It tells speech from other sound. SHA-256: f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31.

The models that write speech down are not in here: Chute gets them when you ask for them (`src/main/voice/speechModels.ts`).

- **Moonshine v2 base, English** by Moonshine AI (https://github.com/moonshine-ai/moonshine-v2), MIT licence.
- **Parakeet TDT 0.6B v3** by NVIDIA (https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), CC BY 4.0. Converted to 8-bit ONNX by the makers of sherpa-onnx.
- Both run with **sherpa-onnx** (https://github.com/k2-fsa/sherpa-onnx), Apache 2.0.
