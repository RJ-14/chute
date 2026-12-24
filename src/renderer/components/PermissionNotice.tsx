import React, { useEffect, useState } from 'react';
import { PermissionState } from '../../shared/types';

/** macOS only: without these two switches Chute can neither see nor click, and it used to fail silently. */
export const PermissionNotice: React.FC = () => {
  const [state, setState] = useState<PermissionState | null>(null);
  const complete = state !== null && (!state.required || (state.accessibility && state.screen));

  useEffect(() => {
    if (complete || !window.chute?.getPermissions) return undefined;
    let alive = true;
    const check = () =>
      void window.chute?.getPermissions().then((next) => {
        if (alive) setState(next);
      });
    check();
    const timer = setInterval(check, 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [complete]);

  if (!state || complete) return null;
  const missing = [
    { kind: 'accessibility' as const, ok: state.accessibility, label: 'Accessibility', why: 'to click and type' },
    { kind: 'screen' as const, ok: state.screen, label: 'Screen Recording', why: 'to see your screen (restart Chute afterwards)' },
  ].filter((p) => !p.ok);

  return (
    <div role="alert" className="no-drag mt-2 space-y-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
      {missing.map((p) => (
        <div key={p.kind} className="flex items-center justify-between gap-3">
          <span>
            Chute needs {p.label} {p.why}.
          </span>
          <button
            type="button"
            onClick={() => void window.chute?.openPermissionSettings(p.kind)}
            className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 font-semibold text-slate-950 hover:bg-amber-300"
          >
            Open Settings
          </button>
        </div>
      ))}
    </div>
  );
};
