import { BROWSER_NOISE, filterFor, MicFilter, MicSettings, STANDARD } from '../../shared/micFilters';
import type { WorkletOptions } from './filter/micWorklet';
import workletUrl from './filter/micWorklet.ts?worker&url';

/** An open microphone. Whoever opened it closes it. */
export interface Microphone {
  /** Before a filter of our own. */
  raw: MediaStream;
  /** What Chute listens to. The same as `raw` without such a filter. */
  stream: MediaStream;
  filter: MicFilter;
  /** The filter could not start, so this is the sound without it. */
  failed: boolean;
  close(): void;
}

/** Standard browser echo cancellation works across macOS, Linux, and Windows without WASAPI loopback conflicts. */
const ECHO = true;

function wishes({ shape }: MicFilter): MediaTrackConstraints {
  if (shape === 'none') return { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  if (shape === 'standard') return { echoCancellation: ECHO, noiseSuppression: true, autoGainControl: true };
  // The volume of the browser turns a television up between two sentences; ours waits for the user.
  return { echoCancellation: shape.echo && ECHO, noiseSuppression: shape.noise > 0 && shape.noise <= BROWSER_NOISE, autoGainControl: false };
}

/** How loud the user was, for each microphone, so a filter knows from the first word. */
const voices = new Map<string, number>();

/** What the system calls the microphone in use. Undefined when it does not say. */
export async function microphoneName(device = 'default'): Promise<string | undefined> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? [];
  const mics = all.filter((d) => d.kind === 'audioinput');
  const now = mics.find((d) => d.deviceId === device) ?? mics[0];
  // The name of "default" has an extra word in the language of the system.
  const same = now && mics.find((d) => d.groupId === now.groupId && d.deviceId !== 'default' && now.label.endsWith(d.label));
  return (same ?? now)?.label || undefined;
}

/** `only` instead of what was chosen for this microphone. `device`: another one than the system has in use. */
export async function openMicrophone(settings: MicSettings, only?: MicFilter, device?: string): Promise<Microphone> {
  const name = await microphoneName(device);
  const filter = only ?? filterFor(settings, name);
  const requested: MediaTrackConstraints = { ...wishes(filter), ...(device && { deviceId: { exact: device } }) };
  let raw: MediaStream;
  try {
    raw = await navigator.mediaDevices.getUserMedia({ audio: requested });
  } catch (err) {
    const constraintErr =
      err instanceof DOMException && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError');
    if (!constraintErr && !(err instanceof TypeError)) throw err;
    try {
      raw = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, ...(device && { deviceId: { ideal: device } }) },
      });
    } catch {
      raw = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }
  const stop = () => raw.getTracks().forEach((t) => t.stop());
  if (typeof filter.shape === 'string') return { raw, stream: raw, filter, failed: false, close: stop };

  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioContext();
    await ctx.audioWorklet.addModule(workletUrl);
    const processorOptions: WorkletOptions = { shape: filter.shape, voice: voices.get(name ?? '') };
    const node = new AudioWorkletNode(ctx, 'mic-filter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit', processorOptions });
    node.port.onmessage = (e: MessageEvent<number>) => {
      if (Number.isFinite(e.data)) voices.set(name ?? '', e.data);
    };
    const out = ctx.createMediaStreamDestination();
    ctx.createMediaStreamSource(raw).connect(node).connect(out);
    if (ctx.state === 'suspended') await ctx.resume();
    const open = ctx;
    return {
      raw,
      stream: out.stream,
      filter,
      failed: false,
      close: () => {
        stop();
        void open.close().catch(() => {});
      },
    };
  } catch {
    // Not hearing the user is worse than hearing them without the filter.
    void ctx?.close().catch(() => {});
    stop();
    return { ...(await openMicrophone(settings, STANDARD, device)), failed: true };
  }
}
