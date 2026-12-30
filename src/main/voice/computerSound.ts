import type { ChildProcess } from 'node:child_process';

/** The part of the Mac that gives the sound of this computer; see native/macos/sound.swift. */
export interface SoundHost {
  spawn: (own: string) => ChildProcess;
  /** The processes of Chute itself: its own voice does not count as the sound of the computer. */
  own: () => number[];
  heard: (sound: Float32Array) => void;
  /** It stopped by itself. */
  ended: (problem: string) => void;
}

const OWN_MS = 1000;
/** 50 ms at 16 kHz in 16 bits. */
const LUMP = 1600;

/** The Mac can do this from version 14.2, which is Darwin 23.2. */
export function canHearComputer(platform: string, release: string): boolean {
  const [major, minor] = release.split('.').map(Number);
  return platform === 'darwin' && (major > 23 || (major === 23 && minor >= 2));
}

/** The program that does it, or undefined where there is none. `find` throws when it is missing, and Chute has to start without it too. */
export function soundPart(platform: string, release: string, find: (file: string) => string): string | undefined {
  if (!canHearComputer(platform, release)) return undefined;
  try {
    return find('bin/chute-mac-sound');
  } catch {
    return undefined;
  }
}

/** While this runs, Chute has the sound of the computer, and the speakers get it at the volume the user chose. */
export class ComputerSound {
  private child?: ChildProcess;
  private rest = Buffer.alloc(0);
  private timer?: NodeJS.Timeout;
  private told = '';

  constructor(private host: SoundHost) {}

  start(volume: number): void {
    this.stop();
    this.told = this.host.own().join(',');
    const child = this.host.spawn(this.told);
    this.child = child;
    let why = '';
    child.stdout?.on('data', (data: Buffer) => this.child === child && this.take(data));
    child.stderr?.on('data', (data: Buffer) => (why = /failed (.*)/.exec(String(data))?.[1] ?? why));
    child.stdin?.on('error', () => undefined);
    const over = () => {
      if (this.child !== child) return;
      this.stop();
      this.host.ended(why ? `The sound of this computer cannot be heard (${why}).` : 'The sound of this computer cannot be heard.');
    };
    child.on('exit', over);
    child.on('error', over);
    this.volume(volume);
    // The part of Chute that plays sound only starts with its first word.
    this.timer = setInterval(() => {
      const own = this.host.own().join(',');
      if (own !== this.told) this.write(`own ${(this.told = own)}`);
    }, OWN_MS);
    this.timer.unref?.();
  }

  volume(to: number): void {
    if (Number.isFinite(to)) this.write(`volume ${Math.max(0, Math.min(1, to)).toFixed(3)}`);
  }

  /** The original comes back at once: macOS only keeps it down for as long as this process lives. */
  stop(): void {
    clearInterval(this.timer);
    const { child } = this;
    this.child = undefined;
    this.rest = Buffer.alloc(0);
    child?.stdin?.end();
    child?.kill();
  }

  private write(line: string): void {
    this.child?.stdin?.write(`${line}\n`);
  }

  private take(data: Buffer): void {
    let all = Buffer.concat([this.rest, data]);
    for (; all.length >= LUMP; all = all.subarray(LUMP)) this.host.heard(Float32Array.from({ length: LUMP / 2 }, (_, i) => all.readInt16LE(i * 2) / 32768));
    this.rest = Buffer.from(all);
  }
}
