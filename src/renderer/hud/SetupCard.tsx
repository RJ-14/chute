import React, { useEffect, useRef, useState } from 'react';
import { ProviderTestResult } from '../../shared/types';
import { openMicrophone } from '../audio/microphone';
import { usePermissions } from '../components/usePermissions';
import { usableModels, useChuteStore } from '../store/useChuteStore';

const Item: React.FC<{ title: string; note: string; ok?: boolean; children?: React.ReactNode }> = ({ title, note, ok, children }) => (
  <li className="flex items-center justify-between gap-6 border-t border-slate-800 py-3">
    <div className="min-w-0">
      <p className="text-[15px]">{title}</p>
      <p className={`text-[13px] leading-snug ${ok === false ? 'text-amber-300' : 'text-slate-400'}`}>{note}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </li>
);

/** Listens for a moment and reports how loud it got, so a muted or wrong microphone shows up now. */
async function listenBriefly(onLevel: (level: number) => void, signal: AbortSignal): Promise<number> {
  const mic = await openMicrophone(useChuteStore.getState().settings);
  const ctx = new AudioContext();
  try {
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(mic.stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let peak = 0;
    const end = Date.now() + 4000;
    while (Date.now() < end && !signal.aborted) {
      await new Promise((r) => setTimeout(r, 60));
      analyser.getFloatTimeDomainData(data);
      const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
      peak = Math.max(peak, rms);
      onLevel(Math.min(1, rms * 8));
    }
    return peak;
  } finally {
    mic.close();
    void ctx.close();
  }
}

/** The things that decide whether Chute works on this computer. */
export const SetupCard: React.FC = () => {
  const { settings, providers, failoverChain, testProvider, openAt } = useChuteStore();
  const permissions = usePermissions();
  const [mic, setMic] = useState<{ state: 'untested' | 'listening' | 'ok' | 'quiet' | 'failed'; level: number }>({ state: 'untested', level: 0 });
  const [model, setModel] = useState<{ testing?: boolean; result?: ProviderTestResult }>({});
  const abort = useRef(new AbortController());
  useEffect(() => {
    abort.current = new AbortController();
    return () => abort.current.abort();
  }, []);

  const [first] = usableModels({ providers, failoverChain, settings });

  const testMic = async () => {
    setMic({ state: 'listening', level: 0 });
    try {
      const peak = await listenBriefly((level) => setMic({ state: 'listening', level }), abort.current.signal);
      if (!abort.current.signal.aborted) setMic({ state: peak > 0.01 ? 'ok' : 'quiet', level: 0 });
    } catch {
      setMic({ state: 'failed', level: 0 });
    }
  };
  const testModel = async () => {
    if (!first) return;
    setModel({ testing: true });
    setModel({ result: await testProvider(first.providerId, first.model) });
  };

  const speed = model.result?.ok ? `Answers in ${(model.result.latencyMs / 1000).toFixed(1)} s.` : undefined;
  const slow = (model.result?.latencyMs ?? 0) > 4000;

  return (
    <section aria-label="Checks">
      <ul>
        {(permissions?.required ?? false) && (
          <>
            <Item title="Click and type" ok={permissions!.accessibility} note={permissions!.accessibility ? 'Allowed.' : 'Turn on Chute under Accessibility.'}>
              {!permissions!.accessibility && (
                <button type="button" className="btn" onClick={() => void window.chute?.openPermissionSettings('accessibility')}>
                  Open Settings
                </button>
              )}
            </Item>
            <Item title="See the screen" ok={permissions!.screen} note={permissions!.screen ? 'Allowed.' : 'Turn on Chute under Screen Recording, then restart Chute.'}>
              {!permissions!.screen && (
                <button type="button" className="btn" onClick={() => void window.chute?.openPermissionSettings('screen')}>
                  Open Settings
                </button>
              )}
            </Item>
          </>
        )}
        <Item
          title="Microphone"
          ok={mic.state !== 'quiet' && mic.state !== 'failed'}
          note={
            {
              untested: 'Only needed if you want to talk to Chute.',
              listening: 'Say something.',
              ok: 'Chute can hear you.',
              quiet: 'Nothing was heard. Is the right microphone selected?',
              failed: 'No access to a microphone.',
            }[mic.state]
          }
        >
          {mic.state === 'listening' ? (
            <meter aria-label="Microphone level" className="w-28" min={0} max={1} value={mic.level} />
          ) : (
            <button type="button" className="btn" onClick={() => void testMic()}>
              Test
            </button>
          )}
        </Item>
        <Item
          title="Model"
          ok={first && (!model.result || (model.result.ok && !slow))}
          note={
            !first
              ? 'Chute needs a model to understand you. Several are free.'
              : model.testing
                ? `Asking ${first.label}.`
                : model.result && !model.result.ok
                  ? model.result.message
                  : speed
                    ? `${speed}${slow ? ' That is slow: each step waits for it. A faster model helps most.' : ''}`
                    : (first.label ?? first.model)
          }
        >
          <span className="flex gap-1">
            {(!first || slow || model.result?.ok === false) && (
              <button type="button" className="btn-quiet" onClick={() => openAt('thinking', ['keys'])}>
                Choose a model
              </button>
            )}
            {first && (
              <button type="button" className="btn" disabled={model.testing} onClick={() => void testModel()}>
                Test
              </button>
            )}
          </span>
        </Item>
      </ul>
    </section>
  );
};
