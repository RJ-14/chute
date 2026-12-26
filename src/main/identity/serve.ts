import { Attention, VaultAnswers, VaultRequest, VaultState } from '../../shared/identity';
import { codeAt, readCode } from './codes';
import { newPassword } from './generate';
import { health, leaked } from './health';
import { Say, sentence } from './say';
import { IdentityVault } from './vault';

/** What only the main process sends, never a page. */
export type OwnRequest = { do: 'configure'; lockMinutes: number };
export type Envelope = { id: number; request: VaultRequest | OwnRequest };
export type FromVault = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string } | { state: VaultState };

export interface ServeDeps {
  now: () => number;
  every: (ms: number, fn: () => void) => void;
  clipboard: { copy(text: string): Promise<void>; clear(): Promise<void>; warmUp(): void };
  fetch: typeof globalThis.fetch;
}

/** Looking is not using: a screen that is merely open does not keep the vault open. */
const LOOKING = new Set<string>(['state', 'list', 'health', 'configure', 'generate']);
const LOOK_EVERY = 5000;

/** Answers for the vault, and locks it after a while. Knows nothing about Electron, so it can be tested as it is. */
export function serve(vault: IdentityVault, port: { on: (fn: (m: Envelope) => void) => void; send: (m: FromVault) => void }, deps: ServeDeps): void {
  let lockAfter = 10 * 60_000;
  let used = deps.now();
  let said = '';

  const tell = () => {
    const state = vault.state();
    const now = JSON.stringify(state);
    if (now !== said) port.send({ state });
    said = now;
  };
  const lock = () => {
    vault.lock();
    void deps.clipboard.clear();
  };

  const attention = (): Record<string, Attention> => health(vault.all());

  async function answer(r: VaultRequest | OwnRequest): Promise<VaultAnswers[keyof VaultAnswers]> {
    switch (r.do) {
      case 'state':
        return vault.state();
      case 'configure':
        lockAfter = Math.max(1, r.lockMinutes) * 60_000;
        return null;
      case 'create':
        return vault.create(r.secret);
      case 'unlock':
        vault.unlock(r.secret);
        deps.clipboard.warmUp();
        return null;
      case 'setMaster':
        return vault.setMaster(r.secret, r.next);
      case 'setAside':
        lock();
        vault.setAside();
        return null;
      case 'list':
        return vault.list();
      case 'add':
        return vault.add(r.item);
      case 'change':
        return vault.change(r.id, r.patch);
      case 'remove':
        vault.remove(r.id);
        return null;
      case 'putBack':
        return vault.putBack(r.id);
      case 'reveal':
        return vault.reveal(r.id, r.secret);
      case 'copy': {
        const item = vault.item(r.id);
        const text = r.field === 'code' ? item.code && codeAt(readCode(item.code), deps.now()).code : r.field === 'password' ? item.password : item.username;
        if (!text) throw new Say('There is nothing to copy.');
        await deps.clipboard.copy(text);
        return null;
      }
      case 'copyText':
        await deps.clipboard.copy(String(r.text).slice(0, 1000));
        return null;
      case 'generate':
        return newPassword(r.kind, r.length);
      case 'health':
        return attention();
      case 'leaks': {
        const found = attention();
        const queue = vault.all().filter((i) => i.password);
        const work = async () => {
          for (let i = queue.pop(); i; i = queue.pop()) {
            const leaks = await leaked(i.password!, deps.fetch);
            if (leaks) found[i.id] = { ...(found[i.id] ?? { weak: false, sameAs: [] }), leaks };
          }
        };
        await Promise.all(Array.from({ length: 8 }, work));
        return found;
      }
      default:
        throw new Say('The vault does not know this question.');
    }
  }

  // One at a time, in the order they came.
  let line: Promise<unknown> = Promise.resolve();
  port.on(({ id, request }) => {
    if (request.do === 'lock') {
      // Never behind something slow.
      lock();
      tell();
      port.send({ id, ok: true, data: null });
      return;
    }
    line = line.then(async () => {
      expire();
      let reply: FromVault;
      try {
        reply = { id, ok: true, data: (await answer(request)) ?? null };
        if (!LOOKING.has(request.do)) used = deps.now();
      } catch (err) {
        reply = { id, ok: false, error: sentence(err) };
      }
      // First what changed, then the answer: whoever waited for it already sees the new state.
      tell();
      port.send(reply);
    });
  });

  function expire(): void {
    if (vault.isOpen && deps.now() - used >= lockAfter) lock();
  }
  deps.every(LOOK_EVERY, () => {
    expire();
    tell();
  });
  tell();
}
