import type { SpeechModelId } from '../../shared/listening';
import type { ModelFile } from './model';

const MOONSHINE = 'https://huggingface.co/csukuangfj2/sherpa-onnx-moonshine-base-en-quantized-2026-02-27/resolve/8f4d6c58c03d40bcea40043bb7120a878f2bbef6';
const PARAKEET = 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0';

/** As the makers of sherpa-onnx converted them. A file with another hash is thrown away. */
export const SPEECH_FILES: Record<SpeechModelId, ModelFile[]> = {
  // Moonshine v2 base, English, MIT
  moonshine: [
    { name: 'encoder.ort', url: `${MOONSHINE}/encoder_model.ort`, size: 31_326_816, sha256: '7c66495948d0d08ec1af454cd4b5514862ae6511e94712a60e6d83eaec8dc8cf' },
    { name: 'decoder.ort', url: `${MOONSHINE}/decoder_model_merged.ort`, size: 109_424_400, sha256: 'd9d7b333af34bc552580576ddcf248a1c6c839e0d3b43b09afb9376ed009899d' },
    { name: 'tokens.txt', url: `${MOONSHINE}/tokens.txt`, size: 549_350, sha256: '2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049' },
  ],
  // NVIDIA Parakeet TDT 0.6B v3, 8-bit, CC BY 4.0
  parakeet: [
    { name: 'encoder.onnx', url: `${PARAKEET}/encoder.int8.onnx`, size: 653_312_901, sha256: '75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f' },
    { name: 'decoder.onnx', url: `${PARAKEET}/decoder.int8.onnx`, size: 11_845_274, sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5' },
    { name: 'joiner.onnx', url: `${PARAKEET}/joiner.int8.onnx`, size: 6_355_277, sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98' },
    { name: 'tokens.txt', url: `${PARAKEET}/tokens.txt`, size: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
  ],
};
