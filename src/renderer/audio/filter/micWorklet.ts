import { FilterShape } from '../../../shared/micFilters';
import { MicDsp } from './micDsp';

// The types of an audio worklet are not in TypeScript's own list.
declare const sampleRate: number;
declare const registerProcessor: (name: string, made: new (options: { processorOptions: WorkletOptions }) => object) => void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

export interface WorkletOptions {
  shape: FilterShape;
  /** How loud the user was the last time. */
  voice?: number;
}

const TELL_EVERY = 100;

/** Runs a filter on the sound of the microphone, next to the page instead of in it. */
class MicFilterProcessor extends AudioWorkletProcessor {
  private readonly dsp: MicDsp;
  private turns = 0;

  constructor({ processorOptions: { shape, voice } }: { processorOptions: WorkletOptions }) {
    super();
    this.dsp = new MicDsp(sampleRate, shape, voice);
    this.port.onmessage = (e: MessageEvent<FilterShape>) => (this.dsp.shape = e.data);
  }

  process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
    if (input[0]) this.dsp.process(input[0], output[0]);
    for (const other of output.slice(1)) other.set(output[0]);
    if (++this.turns % TELL_EVERY === 0) this.port.postMessage(this.dsp.voice);
    return true;
  }
}

registerProcessor('mic-filter', MicFilterProcessor);
