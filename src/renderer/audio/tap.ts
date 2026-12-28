import tapUrl from './tapWorklet.ts?worker&url';

export const TAP_RATE = 16_000;

/** Gives the sound of one or two streams, at the same moments, at 16 kHz. Whoever calls it stops it; the streams stay open. */
export async function tap(first: MediaStream, second: MediaStream, hear: (first: Float32Array, second: Float32Array) => void): Promise<() => void> {
  // The browser brings the sound of the microphone to this rate by itself.
  const ctx = new AudioContext({ sampleRate: TAP_RATE });
  try {
    await ctx.audioWorklet.addModule(tapUrl);
    const node = new AudioWorkletNode(ctx, 'mic-tap', { numberOfInputs: 2, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = ({ data: [a, b] }: MessageEvent<Float32Array[]>) => hear(a, b);
    ctx.createMediaStreamSource(first).connect(node, 0, 0);
    ctx.createMediaStreamSource(second).connect(node, 0, 1);
    // Without a way out some versions do not run it. It puts out silence.
    node.connect(ctx.destination);
    if (ctx.state === 'suspended') await ctx.resume();
    return () => {
      node.port.onmessage = null;
      void ctx.close().catch(() => {});
    };
  } catch (err) {
    void ctx.close().catch(() => {});
    throw err;
  }
}
