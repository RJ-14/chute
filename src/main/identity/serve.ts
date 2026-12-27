import type { FocusIdentity } from '../os/driver';
import { MailboxView, Slot } from '../../shared/person';
import { AppRef, Attention, ExportFormat, hostFrom, ItemView, VaultAnswers, VaultRequest, VaultState } from '../../shared/identity';
import { codeAt, readCode } from './codes';
import { newPassword } from './generate';
import { losses } from './exchange';
import { Transfer } from './exchange/transfer';
import { health, leaked } from './health';
import { Say, sentence } from './say';
import { fromMail, fromTexts } from './confirm';
import { valueFor } from './form';
import { Mailbox, mailHost, recentMail, tryMailbox } from './mail';
import { matching } from './match';
import { recentTexts } from './texts';
import { Scrubber } from './scrub';
import { TypeInto } from './typer';
import { IdentityVault, Item, viewOf } from './vault';

/** What only the main process sends, never a page. */
export type OwnRequest =
  | { do: 'configure'; lockMinutes: number }
  | { do: 'check'; secret: string }
  | { do: 'readFile'; path: string }
  | { do: 'writeFile'; path: string; format: ExportFormat; password?: string }
  | FillRequest
  /** "Always here": this login, for exactly the site or app that is in front. */
  | { do: 'allow'; id: string; where: FocusIdentity }
  | { do: 'scrub'; texts: string[] }
  /** A login for a new account, with a new password, kept before anything is sent. */
  | { do: 'begin'; person: string; title: string; handle: boolean; host?: string; app?: AppRef }
  | { do: 'confirmed'; id: string }
  /** Looks once for what confirms the account. A code is kept here, as if the user had typed it. */
  | { do: 'confirmation'; id: string; host: string; since: number; from: 'mail' | 'phone'; want: 'code' | 'link' };
export type Confirmation = { got: 'code' } | { got: 'link'; url: string } | { got: 'nothing' | 'no way' };
export interface FillRequest {
  do: 'fill';
  id: string;
  /** `held`: what the user typed for this. `person`: a detail of the identity this login is being made for. */
  field: 'username' | 'password' | 'code' | 'held' | 'person';
  /** Which held text. */
  key?: string;
  person?: { id: string; slot: Slot; name: string };
  ref: string;
  /** The field hides what is typed in it. */
  hides: boolean;
  where: FocusIdentity;
  enter: boolean;
}
export type Envelope = { id: number; request: VaultRequest | OwnRequest };
export type FromVault = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string } | { state: VaultState };

export interface ServeDeps {
  now: () => number;
  every: (ms: number, fn: () => void) => void;
  clipboard: { copy(text: string): Promise<void>; clear(): Promise<void>; warmUp(): void };
  fetch: typeof globalThis.fetch;
  /** Types in the program in front, straight from this process. */
  typeInto?: TypeInto;
  sleep?: (ms: number) => Promise<void>;
  /** Milliseconds that nobody can set back; the clock of the computer can be. */
  ticks?: () => number;
  /** For tests. */
  transfer?: Transfer;
  mail?: { recent: typeof recentMail; check: typeof tryMailbox };
  texts?: (since: number) => ReturnType<typeof recentTexts>;
}

/** Looking is not using: a screen that is merely open does not keep the vault open. */
const LOOKING = new Set<string>(['people', 'mailboxes', 'state', 'list', 'health', 'configure', 'made', 'exportLosses']);
const LOOK_EVERY = 5000;
const HELD_FOR = 2 * 60_000;
/** A username is no secret, and can be wanted on more than one page. */
const HANDLE_FOR = 30 * 60_000;

/** Answers for the vault, and locks it after a while. Knows nothing about Electron, so it can be tested as it is. */
export function serve(vault: IdentityVault, port: { on: (fn: (m: Envelope) => void) => void; send: (m: FromVault) => void }, deps: ServeDeps): void {
  const transfer = deps.transfer ?? new Transfer(vault, deps.now);
  let lockAfter = 10 * 60_000;
  const ticks = deps.ticks ?? deps.now;
  let used = { at: deps.now(), ticks: ticks() };
  /** What a leak check found, for as long as the password stays the same. */
  const leaks = new Map<string, { password: string; count: number }>();
  let said = '';
  const scrubber = new Scrubber();
  const held = new Map<string, { text: string; at: number }>();
  const mail = deps.mail ?? { recent: recentMail, check: tryMailbox };

  const tell = () => {
    const state = vault.state();
    const now = JSON.stringify(state);
    if (now !== said) port.send({ state });
    said = now;
  };
  /** Locked at once; ready when a copied password is off the clipboard too. */
  const lock = (): Promise<void> => {
    vault.lock();
    transfer.forget();
    leaks.clear();
    scrubber.forget();
    held.clear();
    return deps.clipboard.clear().catch(() => undefined);
  };

  const attention = (): Record<string, Attention> => {
    const all = vault.all();
    const found: Record<string, Attention> = health(all);
    for (const { id, password } of all) {
      const leak = leaks.get(id);
      if (leak && leak.password === password) found[id] = { ...(found[id] ?? { weak: false, sameAs: [] }), leaks: leak.count };
    }
    return found;
  };

  async function fill(r: FillRequest): Promise<'all' | 'stopped'> {
    const item = vault.item(r.id);
    // Asked again here: this process does not take anybody's word for where its passwords may go.
    if (!deps.typeInto || matching([viewOf(item)], r.where).matches.length === 0) throw new Say('This login does not belong here.');
    if (r.field === 'password' && !r.hides) throw new Say('A password only goes into a password field.');
    let text = r.field === 'username' ? item.username : r.field === 'password' ? item.password : undefined;
    if (r.field === 'held') {
      const kept = held.get(r.key ?? '');
      text = kept && deps.now() - kept.at < (r.key === 'handle' ? HANDLE_FOR : HELD_FOR) ? kept.text : undefined;
      if (r.key !== 'handle') held.delete(r.key ?? '');
      else if (text) noteHandle(item, text);
    }
    if (r.field === 'person') {
      const person = vault.people().find((p) => p.id === r.person?.id);
      text = person && r.person && valueFor(r.person.slot, person, r.person.name);
    }
    if (r.field === 'code' && item.code) {
      const settings = readCode(item.code);
      const { secondsLeft } = codeAt(settings, deps.now());
      // It would be old by the time it arrives.
      if (secondsLeft < 4) await (deps.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms))))(secondsLeft * 1000 + 200);
      text = codeAt(settings, deps.now()).code;
    }
    if (!text) throw new Say('There is nothing to fill in.');
    const secret = r.field === 'password' || r.field === 'code' || (r.field === 'held' && !r.key);
    if (secret) scrubber.remember(text);
    return deps.typeInto({ text, ref: r.ref, where: r.where, password: r.hides, enter: r.enter, moves: r.field === 'code' || (r.field === 'held' && !r.key) });
  }

  /** Chosen on a later page, the login does not have it yet. */
  function noteHandle({ id, username, notes }: Item, handle: string): void {
    const line = `Username: ${handle}`;
    if (username !== handle && !notes?.split('\n').includes(line)) vault.change(id, { notes: [notes, line].filter(Boolean).join('\n') });
  }

  async function confirmation(r: Extract<OwnRequest, { do: 'confirmation' }>): Promise<Confirmation> {
    if (r.from === 'phone') {
      const texts = await (deps.texts ?? recentTexts)(r.since);
      if (!texts) return { got: 'no way' };
      const code = fromTexts(texts, r.host, r.since);
      stillOpen();
      if (!code) return { got: 'nothing' };
      held.set('', { text: code, at: deps.now() });
      return { got: 'code' };
    }
    const { username = '' } = vault.item(r.id);
    const box = vault.mailboxes().find((b) => b.address.toLowerCase() === username.toLowerCase());
    if (!box) return { got: 'no way' };
    const found = fromMail(await mail.recent(box, r.since, r.host), r.host, r.since, r.want);
    stillOpen();
    if (!found) return { got: 'nothing' };
    if ('link' in found) {
      // What makes the link work is as good as a code.
      const { searchParams, pathname, hash } = new URL(found.link);
      const parts = [...pathname.split('/'), ...hash.split(/[/#=&]/)].filter((p) => p.length >= 16 && /\d/.test(p));
      for (const value of [...searchParams.values()].filter((v) => v.length >= 12).concat(parts)) scrubber.remember(value);
      return { got: 'link', url: found.link };
    }
    held.set('', { text: found.code, at: deps.now() });
    return { got: 'code' };
  }

  /** It may have been locked while waiting for the answer of a server. */
  const stillOpen = () => {
    if (!vault.isOpen) throw new Say('The vault is locked.');
  };

  function begin(r: Extract<OwnRequest, { do: 'begin' }>): ItemView {
    const person = vault.people().find((p) => p.id === r.person);
    if (!person) throw new Say('This identity no longer exists.');
    // One that was typed for another site is not for this one.
    if (!r.handle) held.delete('handle');
    const handle = held.get('handle')?.text;
    return vault.add({
      kind: 'login', title: r.title, username: person.email ?? handle, password: newPassword('characters'), unconfirmed: true,
      ...(handle && person.email && { notes: `Username: ${handle}` }), ...(r.host && { sites: [{ host: r.host }] }), ...(r.app && { apps: [r.app] }),
    });
  }

  const boxView = ({ id, address, host }: Mailbox): MailboxView => ({ id, address, host });

  function allow(id: string, where: FocusIdentity): ItemView {
    const item = vault.item(id);
    if (matching([viewOf(item)], where).matches.length === 0) throw new Say('This login does not belong here.');
    if (where.app.browser) {
      const host = hostFrom(where.page!.frame)!;
      return vault.change(id, { sites: [...item.sites.filter((s) => s.host !== host), { host, always: true }] });
    }
    const { publisher, id: app, name } = where.app;
    return vault.change(id, { apps: [...(item.apps ?? []).filter((a) => a.publisher !== publisher || a.id !== app), { publisher: publisher!, id: app, name, always: true }] });
  }

  async function answer(r: VaultRequest | OwnRequest): Promise<VaultAnswers[keyof VaultAnswers] | string[] | Confirmation> {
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
        await lock();
        vault.setAside();
        return null;
      case 'list':
        return vault.list();
      case 'add':
        return vault.add(r.item);
      case 'change':
        if (r.patch.password) scrubber.remember(r.patch.password);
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
      case 'check':
        vault.check(r.secret);
        return null;
      case 'readFile':
        return transfer.read(r.path);
      case 'importPassword':
        return transfer.withPassword(r.password);
      case 'importApply':
        return transfer.apply(r.answers ?? {}, Boolean(r.archived));
      case 'importCancel':
        transfer.forget();
        return null;
      case 'importDelete':
        transfer.deleteFile();
        return null;
      case 'writeFile':
        return transfer.write(r.path, r.format, r.password);
      case 'touch':
        return null;
      case 'hold':
        held.set(r.key ?? '', { text: String(r.text).trim().slice(0, 200), at: deps.now() });
        return null;
      case 'people':
        return vault.people();
      case 'savePerson':
        return vault.savePerson(r.person, r.id);
      case 'removePerson':
        vault.removePerson(r.id);
        return null;
      case 'mailboxes':
        return vault.mailboxes().map(boxView);
      case 'addMailbox': {
        const address = String(r.address).trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Say('That is not an email address.');
        const host = r.host?.trim().toLowerCase() || mailHost(address);
        if (!host) throw new Say('Chute does not know the mail server of this address. Look it up at your provider under “IMAP” and fill it in.');
        // Providers show app passwords in groups.
        const box = { address, host, password: /^([a-z]{4}[ -]){3}[a-z]{4}$/i.test(r.password.trim()) ? r.password.trim().replace(/ /g, '') : r.password };
        await mail.check(box);
        return boxView(vault.addMailbox(box));
      }
      case 'removeMailbox':
        vault.removeMailbox(r.id);
        return null;
      case 'begin':
        return begin(r);
      case 'confirmed':
        return vault.change(r.id, { unconfirmed: undefined });
      case 'confirmation':
        return confirmation(r);
      case 'fill':
        return fill(r);
      case 'allow':
        return allow(r.id, r.where);
      case 'generate': {
        const password = newPassword(r.kind, r.length);
        // It may be on a website before it is in a login.
        if (vault.isOpen) vault.remember(password);
        return password;
      }
      case 'made':
        return vault.lately().map(({ id, at }) => ({ id, at }));
      case 'copyMade': {
        const made = vault.lately().find((m) => m.id === r.id);
        if (!made) throw new Say('This password is no longer here.');
        await deps.clipboard.copy(made.password);
        return null;
      }
      case 'exportLosses':
        return [...losses(r.format, vault.all()), ...(vault.people().length ? ['your identities'] : []), ...(vault.mailboxes().length ? ['your mailboxes'] : [])];
      case 'health':
        return attention();
      case 'leaks': {
        const queue = vault.all().filter((i) => i.password);
        const work = async () => {
          for (let i = queue.pop(); i; i = queue.pop()) {
            const count = await leaked(i.password!, deps.fetch);
            if (count) leaks.set(i.id, { password: i.password!, count });
            else leaks.delete(i.id);
          }
        };
        await Promise.all(Array.from({ length: 8 }, work));
        return attention();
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
      const clean = lock();
      tell();
      void clean.then(() => port.send({ id, ok: true, data: null }));
      return;
    }
    if (request.do === 'scrub') {
      // Something is waiting to be sent; and looking through text is not using the vault.
      port.send({ id, ok: true, data: request.texts.map((t) => scrubber.clean(t)) });
      return;
    }
    line = line.then(async () => {
      expire();
      let reply: FromVault;
      try {
        reply = { id, ok: true, data: (await answer(request)) ?? null };
        if (!LOOKING.has(request.do)) used = { at: deps.now(), ticks: ticks() };
      } catch (err) {
        reply = { id, ok: false, error: sentence(err) };
      }
      // First what changed, then the answer: whoever waited for it already sees the new state.
      tell();
      port.send(reply);
    });
  });

  function expire(): void {
    // Sleep may stop the one, setting the clock back the other.
    if (vault.isOpen && Math.max(deps.now() - used.at, ticks() - used.ticks) >= lockAfter) void lock();
  }
  deps.every(LOOK_EVERY, () => {
    if (!vault.isOpen) return;
    expire();
    tell();
  });
  tell();
}
