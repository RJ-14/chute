import { useEffect, useState } from 'react';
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
