import React, { useEffect, useRef, useState } from 'react';
import { ProviderTestResult } from '../../shared/types';
import { usePermissions } from '../components/PermissionNotice';
import { useChuteStore } from '../store/useChuteStore';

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
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ctx = new AudioContext();
  try {
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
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
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  }
}

/** Shown once: the three things that decide whether Chute works on this computer. */
export const SetupCard: React.FC = () => {
  const { settings, providers, failoverChain, updateSettings, testProvider, setExpandedPanel } = useChuteStore();
  const permissions = usePermissions();
  const [mic, setMic] = useState<{ state: 'untested' | 'listening' | 'ok' | 'quiet' | 'failed'; level: number }>({ state: 'untested', level: 0 });
  const [model, setModel] = useState<{ testing?: boolean; result?: ProviderTestResult }>({});
  const abort = useRef(new AbortController());
  useEffect(() => {
    abort.current = new AbortController();
    return () => abort.current.abort();
  }, []);

  const usable = (id: string) => {
    const p = providers.find((x) => x.id === id);
    return id !== 'demo-instant' && Boolean(p && (p.hasApiKey || !p.requiresApiKey));
  };
  const single = providers.find((p) => p.id === settings.activeProvider);
  const first = settings.autoFailover
    ? failoverChain.find((e) => e.enabled && usable(e.providerId))
    : single && usable(single.id)
      ? { providerId: single.id, model: single.model, label: single.name }
      : undefined;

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
    <section aria-label="Set up Chute" className="chute-card no-drag">
      <h2 className="pb-3 text-[17px]">Three checks before you start</h2>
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
                    : first.label
          }
        >
          <span className="flex gap-1">
            {(!first || slow || model.result?.ok === false) && (
              <button type="button" className="btn-quiet" onClick={() => setExpandedPanel('models')}>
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
      <div className="flex items-center justify-between gap-4 border-t border-slate-800 pt-3">
        <label className="flex cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" role="switch" className="switch" checked={!settings.dryRun} onChange={(e) => void updateSettings({ dryRun: !e.target.checked })} />
          Let Chute click and type
        </label>
        <button type="button" className="btn-primary" onClick={() => void updateSettings({ setupDone: true })}>
          Start using Chute
        </button>
      </div>
    </section>
  );
};
