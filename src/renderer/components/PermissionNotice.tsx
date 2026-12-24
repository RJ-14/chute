import React, { useEffect, useState } from 'react';
import { PermissionState } from '../../shared/types';

/** Watches the macOS switches until both are on. Undefined until known. */
export function usePermissions(): PermissionState | null {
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

  return state;
}

/** macOS only: without these two switches Chute can neither see nor click, and it used to fail silently. */
export const PermissionNotice: React.FC = () => {
  const state = usePermissions();
  if (!state?.required) return null;
  const missing = [
    { kind: 'accessibility' as const, ok: state.accessibility, label: 'Accessibility', why: 'to click and type' },
    { kind: 'screen' as const, ok: state.screen, label: 'Screen Recording', why: 'to see your screen (restart Chute afterwards)' },
  ].filter((p) => !p.ok);
  if (missing.length === 0) return null;

  return (
    <div role="alert" className="chute-card no-drag space-y-2 text-sm">
      {missing.map((p) => (
        <div key={p.kind} className="flex items-center justify-between gap-3">
          <span>
            Chute needs {p.label} {p.why}.
          </span>
          <button type="button" onClick={() => void window.chute?.openPermissionSettings(p.kind)} className="btn">
            Open Settings
          </button>
        </div>
      ))}
    </div>
  );
};
