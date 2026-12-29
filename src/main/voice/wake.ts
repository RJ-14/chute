import fs from 'node:fs';
import path from 'node:path';
import { WakePhrase, wakePhrase, WakeState } from '../../shared/wake';
import type { FromWake, ToWake } from './wakeProcess';

export interface WakeProcess {
  postMessage(m: ToWake): void;
  on(event: 'message', fn: (m: FromWake) => void): unknown;
  on(event: 'exit', fn: () => void): unknown;
  kill(): unknown;
}

/** 100 ms of sound at 16 kHz is plenty for one message; more is not from our page. */
const MOST = 4800;
/** Falling over this often in a row is no accident. */
const TRIES = 3;

/** Waking up by voice. There is only a process while the page listens, so off means that nothing of it runs. */
export class WakeService {
  private readonly phrase?: WakePhrase;
  private process?: WakeProcess;
  private falls = 0;
  private locked: boolean;
  private asleep = false;
  private problem?: string;

  constructor(private host: { dir: string; fork: () => WakeProcess; locked: boolean; woke: () => void; changed: (state: WakeState) => void }) {
    this.locked = host.locked;
    this.phrase = this.read();
  }

  private get file(): string {
    return path.join(this.host.dir, 'model.onnx');
  }
  private read(): WakePhrase | undefined {
    try {
      return fs.existsSync(this.file) ? wakePhrase(JSON.parse(fs.readFileSync(path.join(this.host.dir, 'phrase.json'), 'utf8'))) : undefined;
    } catch {
      return undefined;
    }
  }

  state(): WakeState {
    return { ...(this.phrase && { phrase: this.phrase }), away: this.locked || this.asleep, ...(this.problem && { problem: this.problem }) };
  }

  /** The computer was locked, or goes to sleep. */
  away(change: { locked?: boolean; asleep?: boolean }): void {
    const before = this.state().away;
    this.locked = change.locked ?? this.locked;
    this.asleep = change.asleep ?? this.asleep;
    if (this.state().away) this.stop();
    if (this.state().away !== before) this.host.changed(this.state());
  }

  /** The page opened the microphone for it. */
  start(): boolean {
    if (!this.phrase || this.state().away) return false;
    if (this.process) {
      this.process.postMessage({ do: 'fresh' });
      return true;
    }
    this.problem = undefined;
    const process = this.host.fork();
    this.process = process;
    process.on('message', (m) => this.process === process && this.take(m));
    process.on('exit', () => this.process === process && this.fell());
    process.postMessage({ do: 'load', file: this.file, threshold: this.phrase.threshold });
    return true;
  }

  hear(samples: unknown): void {
    if (samples instanceof Float32Array && samples.length > 0 && samples.length <= MOST) this.process?.postMessage({ do: 'hear', samples });
  }

  stop(): void {
    const { process } = this;
    this.process = undefined;
    process?.kill();
  }

  private take(m: FromWake): void {
    if (m.is === 'woke') {
      this.falls = 0;
      this.host.woke();
    }
    if (m.is === 'failed') {
      this.falls = TRIES;
      this.fell();
    }
  }

  private fell(): void {
    this.stop();
    if (++this.falls >= TRIES) this.problem = 'The part that waits for you does not start. Turn it off and on to try again.';
    // The page opens it again, or says what is wrong.
    this.host.changed(this.state());
  }

  /** The switch was used, so it may try again. */
  again(): void {
    this.falls = 0;
    this.problem = undefined;
    this.host.changed(this.state());
  }
}
