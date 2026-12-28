/** The only place that opens a microphone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { microphoneName, openMicrophone } from '../../src/renderer/audio/microphone';
import { VoiceBargeInMonitor } from '../../src/renderer/audio/voicePipeline';
import { OwnVoice } from '../../src/renderer/audio/ownVoice';
import { BUILT_IN, MIC_DEFAULTS, MicSettings } from '../../src/shared/micFilters';

vi.mock('../../src/renderer/audio/filter/micWorklet.ts?worker&url', () => ({ default: 'mic-worklet.js' }));

interface Track { live: boolean; wishes: MediaTrackConstraints }
const opened: Track[] = [];
const contexts: FakeContext[] = [];
const nodes: Array<{ options: AudioWorkletNodeOptions; port: { onmessage?: (e: { data: number }) => void } }> = [];
const heard: unknown[] = [];
let broken = false;
let level = 0;
let devices: Array<Partial<MediaDeviceInfo>> = [];

class FakeContext {
  state = 'running';
  closed = false;
  audioWorklet = { addModule: async () => { if (broken) throw new Error('no worklet'); } };
  constructor() { contexts.push(this); }
  createMediaStreamDestination = () => ({ stream: { filtered: true, getTracks: () => [] } });
  createMediaStreamSource = (stream: unknown) => (heard.push(stream), { connect: (n: unknown) => n ?? {} });
  createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: (b: Float32Array) => b.fill(level) });
  close = async () => void (this.closed = true);
}
const recorded: unknown[] = [];
class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  constructor(stream: unknown) { recorded.push(stream); }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; }
}

beforeEach(() => {
  [broken, level] = [false, 0];
  for (const list of [opened, contexts, nodes, heard, recorded]) list.length = 0;
  devices = [
    { kind: 'audioinput', deviceId: 'default', groupId: 'a', label: 'Standaard - Headset' },
    { kind: 'audioinput', deviceId: '1', groupId: 'a', label: 'Headset' },
    { kind: 'audioinput', deviceId: '2', groupId: 'b', label: 'Laptop' },
    { kind: 'audiooutput', deviceId: '3', groupId: 'a', label: 'Headset out' },
  ];
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('AudioWorkletNode', class {
    port = {};
    constructor(_ctx: unknown, _name: string, public options: AudioWorkletNodeOptions) { nodes.push(this as never); }
    connect = (n: unknown) => n;
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    enumerateDevices: async () => devices,
    getUserMedia: async ({ audio }: { audio: MediaTrackConstraints }) => {
      const track = { live: true, wishes: audio };
      opened.push(track);
      return { track, getTracks: () => [{ stop: () => (track.live = false) }] };
    },
  } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const choose = (id: string): MicSettings => ({ ...MIC_DEFAULTS, micFilters: { Headset: id } });

describe('opening the microphone', () => {
  it('Standard is as it always was', async () => {
    const mic = await openMicrophone(MIC_DEFAULTS);
    expect(opened).toEqual([{ live: true, wishes: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }]);
    expect(contexts).toEqual([]);
    expect(mic.stream).toBe(mic.raw);
    mic.close();
    expect(opened[0].live).toBe(false);
  });

  it('No processing asks for nothing at all', async () => {
    const mic = await openMicrophone(choose('none'));
    expect(opened[0].wishes).toEqual({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(contexts).toEqual([]);
    expect(mic.stream).toBe(mic.raw);
  });

  it('a filter gives its own sound, and everything closes with it', async () => {
    const mic = await openMicrophone(choose('close'));
    expect(opened[0].wishes).toEqual({ echoCancellation: true, noiseSuppression: false, autoGainControl: false });
    expect(mic.stream).toMatchObject({ filtered: true });
    expect(nodes[0].options.processorOptions).toEqual({ shape: BUILT_IN[3].shape, voice: undefined });
    mic.close();
    expect(opened[0].live).toBe(false);
    expect(contexts[0].closed).toBe(true);
    // The next time it knows how loud this user is.
    nodes[0].port.onmessage!({ data: -31 });
    await openMicrophone(choose('close'));
    expect(nodes[1].options.processorOptions).toMatchObject({ voice: -31 });
  });

  it('never has noise taken out twice', async () => {
    for (const [id, browser] of [['clear', true], ['noisy', false], ['room', false]] as const) {
      opened.length = 0;
      await openMicrophone(choose(id));
      expect([id, opened[0].wishes.noiseSuppression]).toEqual([id, browser]);
    }
  });

  it('follows the microphone in use', async () => {
    expect(await microphoneName()).toBe('Headset');
    devices = [{ kind: 'audioinput', deviceId: 'default', groupId: 'b', label: 'Standaard - Laptop' }, { kind: 'audioinput', deviceId: '2', groupId: 'b', label: 'Laptop' }];
    expect((await openMicrophone(choose('close'))).filter.id).toBe('standard');
    devices = [];
    expect(await microphoneName()).toBeUndefined();
    expect((await openMicrophone(choose('close'))).filter.id).toBe('standard');
  });

  it('a filter that does not start: Chute still hears the user, as with Standard', async () => {
    broken = true;
    const mic = await openMicrophone(choose('noisy'));
    expect(mic).toMatchObject({ failed: true, filter: { id: 'standard' } });
    expect(mic.stream).toBe(mic.raw);
    expect(opened.map((t) => [t.live, t.wishes.autoGainControl])).toEqual([[false, false], [true, true]]);
    expect(contexts[0].closed).toBe(true);
  });

  it('interrupting goes by the sound before the filter, and records the one after it', async () => {
    vi.useFakeTimers();
    const monitor = new VoiceBargeInMonitor();
    let got: unknown;
    await monitor.start({ mic: choose('close'), floor: 0.02, own: new OwnVoice(), playing: () => 0, onBargeIn: (h) => (got = h) });
    level = 0.001;
    await vi.advanceTimersByTimeAsync(600);
    level = 0.2;
    await vi.advanceTimersByTimeAsync(400);
    expect(heard.at(-1)).toHaveProperty('track');
    expect(recorded).toEqual([expect.objectContaining({ filtered: true })]);
    expect(got).toBeDefined();
    // Handed over, so still open.
    expect(opened[0].live).toBe(true);
    (got as { mic: { close(): void } }).mic.close();
    expect(opened[0].live).toBe(false);
  });

  it('stopped while it was opening: nothing stays open', async () => {
    const monitor = new VoiceBargeInMonitor();
    const starting = monitor.start({ mic: choose('close'), floor: 0.02, own: new OwnVoice(), playing: () => 0, onBargeIn: () => {} });
    monitor.stop();
    expect(await starting).toBe(false);
    expect(opened.map((t) => t.live)).toEqual([false]);
    expect(contexts.every((c) => c.closed)).toBe(true);
  });
});
