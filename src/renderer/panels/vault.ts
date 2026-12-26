import { useEffect, useState } from 'react';
import type { VaultAnswers, VaultRequest } from '../../shared/identity';

/** Asks the vault; what goes wrong comes back as an error with a sentence for the user. */
export async function ask<R extends VaultRequest>(request: R): Promise<VaultAnswers[R['do'] & keyof VaultAnswers]> {
  const reply = await window.chute!.vault(request);
  if (!reply.ok) throw new Error(reply.error);
  return reply.data;
}

/** Back to the secret field after a wrong password, so what is typed next goes there and nowhere else. */
export const backTo = (form: HTMLElement) => (ok: boolean): void => {
  if (!ok) form.querySelector<HTMLElement>('[data-secret]')?.focus();
};

const HIDE_AFTER = 30_000;

/** Something secret on the screen: gone after half a minute, and with whatever shows it. Never in the store. */
export function useSecret<T>(): [T | undefined, (value: T | undefined) => void] {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    if (value === undefined) return undefined;
    const timer = setTimeout(() => setValue(undefined), HIDE_AFTER);
    return () => clearTimeout(timer);
  }, [value]);
  return [value, setValue];
}

let showing = 0;
/** Keeps Chute's window out of every picture of the screen while something of the vault is in it. */
export function useOnScreen(on = true): void {
  useEffect(() => {
    if (!on) return undefined;
    if (++showing === 1) window.chute?.vaultOnScreen?.(true);
    return () => {
      if (--showing === 0) window.chute?.vaultOnScreen?.(false);
    };
  }, [on]);
}

/** One thing at a time, with what went wrong. */
export function useWork(): { busy: boolean; problem?: string; run: (work: () => Promise<unknown>) => Promise<boolean>; setProblem: (text?: string) => void } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
      return true;
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not work.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, run, setProblem };
}
