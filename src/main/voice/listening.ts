import fs from 'node:fs';
import path from 'node:path';
import { ListeningState, SPEECH_MODEL, SPEECH_MODELS, SpeechModelId } from '../../shared/listening';
import type { FromListen, ToListen } from './listenProcess';
import { getModels, hasModels, ModelFile } from './model';
import { SPEECH_FILES } from './speechModels';

export interface ListenProcess {
  postMessage(m: ToListen): void;
  on(event: 'message', fn: (m: FromListen) => void): unknown;
  on(event: 'exit', fn: () => void): unknown;
  kill(): unknown;
}

/** Unused for this long, the memory goes back to the computer. */
const IDLE_MS = 10 * 60_000;
const ANSWER_MS = 30_000;
/** More in one message is not from our page. */
const MOST = 4800;
const TRIES = 3;

/** Listening on this computer: whether somebody speaks, and what they say. */
export class Listening {
  private process?: ListenProcess;
  private idle?: NodeJS.Timeout;
  private readonly asked = new Map<number, { done: (text: string) => void; failed: (err: Error) => void; timer: NodeJS.Timeout }>();
  private readonly turns = new Set<string>();
  private count = 0;
  private falls = 0;
  private getting?: { id: SpeechModelId; percent: number; abort: AbortController };
  private problem?: string;

  constructor(private host: {
    /** Where models are kept. */
    dir: string;
    /** The file of Silero, which comes with Chute. */
    vad: string;
    fork: () => ListenProcess;
    fetch: typeof fetch;
    changed: (state: ListeningState) => void;
    /** Undefined: whether somebody speaks cannot be heard now, so go by how loud it is. */
    sensed: (turn: string, speaking: boolean | undefined) => void;
    files?: Record<SpeechModelId, ModelFile[]>;
  }) {}

  private dir = (id: SpeechModelId) => path.join(this.host.dir, id);
  private files = (id: SpeechModelId) => (this.host.files ?? SPEECH_FILES)[id];

  has(id: SpeechModelId): boolean {
    return hasModels(this.dir(id), this.files(id));
  }

  state(): ListeningState {
    const models = Object.fromEntries(SPEECH_MODELS.map((id) => [id, this.getting?.id === id ? 'getting' : this.has(id) ? 'ready' : 'none'])) as ListeningState['models'];
    return { models, ...(this.getting && { percent: this.getting.percent }), ...(this.problem && { problem: this.problem }) };
  }

  async get(id: SpeechModelId): Promise<void> {
    if (this.getting || this.has(id)) return;
    const getting = (this.getting = { id, percent: 0, abort: new AbortController() });
    this.problem = undefined;
    this.host.changed(this.state());
    try {
      await getModels(this.dir(id), this.host.fetch, (percent) => {
        if (percent === getting.percent) return;
        getting.percent = percent;
        this.host.changed(this.state());
      }, getting.abort.signal, this.files(id));
    } catch (err) {
      if (!getting.abort.signal.aborted) this.problem = `Chute could not download ${SPEECH_MODEL[id].name}. ${err instanceof Error ? err.message : ''}`.trim();
    } finally {
      this.getting = undefined;
      this.host.changed(this.state());
    }
  }

  /** Stops the download, or takes the model off this computer. */
  remove(id: SpeechModelId): void {
    if (this.getting?.id === id) return this.getting.abort.abort();
    this.stop();
    for (const f of this.files(id)) for (const name of [f.name, `${f.name}.new`]) fs.rmSync(path.join(this.dir(id), name), { force: true });
    this.host.changed(this.state());
  }

  /** Somebody is about to talk: loading takes up to two seconds. */
  warm(id: SpeechModelId): void {
    if (this.has(id)) this.ready()?.postMessage({ do: 'load', model: id, dir: this.dir(id) });
  }

  write(id: SpeechModelId, samples: Float32Array): Promise<string> {
    const process = this.ready();
    if (!process) return Promise.reject(new Error('Listening on this computer does not start.'));
    return new Promise((done, failed) => {
      const n = ++this.count;
      // It hangs, so what it was doing is lost anyway.
      const timer = setTimeout(() => this.fell(), ANSWER_MS);
      this.asked.set(n, { done, failed, timer });
      process.postMessage({ do: 'write', id: n, model: id, dir: this.dir(id), samples });
    });
  }

  sense(turn: string): boolean {
    const process = fs.existsSync(this.host.vad) ? this.ready() : undefined;
    if (!process) return false;
    this.turns.add(turn);
    process.postMessage({ do: 'sense', turn, vad: this.host.vad });
    return true;
  }
  hear(turn: unknown, samples: unknown): void {
    if (typeof turn === 'string' && this.turns.has(turn) && samples instanceof Float32Array && samples.length <= MOST) this.process?.postMessage({ do: 'hear', turn, samples });
  }
  close(turn: string): void {
    if (this.turns.delete(turn)) this.process?.postMessage({ do: 'close', turn });
    this.rest();
  }

  stop(): void {
    clearTimeout(this.idle);
    const { process } = this;
    this.process = undefined;
    process?.kill();
    for (const [, a] of this.asked) {
      clearTimeout(a.timer);
      a.failed(new Error('Listening on this computer stopped.'));
    }
    this.asked.clear();
    for (const turn of this.turns) this.host.sensed(turn, undefined);
    this.turns.clear();
  }

  private ready(): ListenProcess | undefined {
    this.rest();
    if (this.process || this.falls >= TRIES) return this.process;
    const process = this.host.fork();
    this.process = process;
    process.on('message', (m) => this.process === process && this.take(m));
    process.on('exit', () => this.process === process && this.fell());
    return process;
  }

  private take(m: FromListen): void {
    if (m.is === 'sensed') return this.host.sensed(m.turn, m.speaking);
    if (m.is === 'deaf') {
      this.turns.delete(m.turn);
      return this.host.sensed(m.turn, undefined);
    }
    const a = this.asked.get(m.id);
    if (!a) return;
    this.asked.delete(m.id);
    clearTimeout(a.timer);
    this.rest();
    if (m.is === 'failed') return a.failed(new Error(m.error));
    this.falls = 0;
    a.done(m.text);
  }

  private fell(): void {
    this.falls++;
    if (this.falls >= TRIES) this.problem = 'Listening on this computer keeps stopping. Start Chute again to try once more.';
    this.stop();
    this.host.changed(this.state());
  }

  private rest(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => (this.asked.size || this.turns.size ? this.rest() : this.stop()), IDLE_MS);
    this.idle.unref?.();
  }
}

/** The samples in a file as our page makes it: 16-bit, one channel, 16 kHz. Undefined for anything else. */
export function samplesOf(file: Buffer): Float32Array | undefined {
  if (file.length < 46 || file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 36, 40) !== 'data') return undefined;
  if (file.readUInt16LE(22) !== 1 || file.readUInt32LE(24) !== 16_000 || file.readUInt16LE(34) !== 16) return undefined;
  const n = Math.min(file.readUInt32LE(40), file.length - 44) >> 1;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = file.readInt16LE(44 + i * 2) / 32768;
  return samples;
}
