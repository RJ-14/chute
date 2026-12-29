import { isWireless } from '../../shared/wake';
import { microphoneName } from './microphone';

export const AUTO = 'auto';

/** The microphones by name, without the extra entries that only point at one of them. */
export async function microphones(): Promise<Array<{ id: string; name: string }>> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? [];
  return all.filter((d) => d.kind === 'audioinput' && d.label && !['default', 'communications'].includes(d.deviceId)).map((d) => ({ id: d.deviceId, name: d.label }));
}

/** Which microphone to open while Chute waits. Undefined: the usual one. */
export async function sleepingMicrophone(chosen: string): Promise<string | undefined> {
  const all = await microphones();
  if (chosen !== AUTO) return all.find((m) => m.name === chosen)?.id;
  const usual = await microphoneName();
  // A wireless headset sounds worse for as long as its microphone is open, and that would be all day.
  return usual && isWireless(usual) ? all.find((m) => !isWireless(m.name))?.id : undefined;
}
