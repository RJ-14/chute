import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MODEL_FILES } from './engine';

interface ModelFile {
  name: string;
  url: string;
  size: number;
  sha256: string;
}

/** Straight from their makers. What counts is the hash: anything else than exactly these files is thrown away. */
export const MODELS: ModelFile[] = [
  {
    // Silero VAD 6.3, MIT
    name: MODEL_FILES.speech,
    url: 'https://raw.githubusercontent.com/snakers4/silero-vad/57053ec6ef95ab4704d380e3ff5b98c2f093586c/src/silero_vad/data/silero_vad.onnx',
    size: 2_204_103,
    sha256: 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31',
  },
  {
    // CAM++ of 3D-Speaker, Chinese and English, Apache 2.0
    name: MODEL_FILES.voice,
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx',
    size: 28_281_165,
    sha256: '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b',
  },
];
/** Prints of one model say nothing to another. */
export const modelId = (models = MODELS): string => models.find((m) => m.name === MODEL_FILES.voice)!.sha256.slice(0, 12);

/** The files as they were made by `getModels`; a size that is wrong means a download that broke off. */
export const hasModels = (dir: string, models = MODELS): boolean =>
  models.every((m) => {
    try {
      return fs.statSync(path.join(dir, m.name)).size === m.size;
    } catch {
      return false;
    }
  });

export async function getModels(dir: string, fetchFn: typeof fetch, progress: (percent: number) => void, signal: AbortSignal, models = MODELS): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  const total = models.reduce((sum, m) => sum + m.size, 0);
  let before = 0;
  for (const m of models) {
    const file = path.join(dir, m.name);
    if (!hasModels(dir, [m])) {
      const res = await fetchFn(m.url, { signal });
      if (!res.ok || !res.body) throw new Error(`The download did not start (${res.status}).`);
      const hash = crypto.createHash('sha256');
      const out = fs.openSync(`${file}.new`, 'w', 0o600);
      let got = 0;
      try {
        for await (const piece of res.body as unknown as AsyncIterable<Uint8Array>) {
          signal.throwIfAborted();
          got += piece.length;
          if (got > m.size) break;
          hash.update(piece);
          fs.writeSync(out, piece);
          progress(Math.floor(((before + got) / total) * 100));
        }
      } finally {
        fs.closeSync(out);
      }
      if (got !== m.size || hash.digest('hex') !== m.sha256) {
        fs.rmSync(`${file}.new`, { force: true });
        throw new Error('What was downloaded is not the file Chute knows, so it was thrown away.');
      }
      fs.renameSync(`${file}.new`, file);
    }
    before += m.size;
  }
}
