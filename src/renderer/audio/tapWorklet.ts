// The types of an audio worklet are not in TypeScript's own list.
declare const registerProcessor: (name: string, made: new () => object) => void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

/** A twentieth of a second at 16 kHz. */
const LUMP = 800;

/** Hands over the sound itself: the first input is the microphone, the second what comes out of the filter. */
class MicTapProcessor extends AudioWorkletProcessor {
  private lumps = [new Float32Array(LUMP), new Float32Array(LUMP)];
  private n = 0;

  process(inputs: Float32Array[][]): boolean {
    const length = inputs[0]?.[0]?.length ?? inputs[1]?.[0]?.length ?? 0;
    for (let i = 0; i < length; i++) {
      this.lumps.forEach((lump, k) => (lump[this.n] = inputs[k]?.[0]?.[i] ?? 0));
      if (++this.n < LUMP) continue;
      this.port.postMessage(this.lumps, this.lumps.map((l) => l.buffer));
      this.lumps = [new Float32Array(LUMP), new Float32Array(LUMP)];
      this.n = 0;
    }
    return true;
  }
}

registerProcessor('mic-tap', MicTapProcessor);
