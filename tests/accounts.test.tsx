/** The accounts as the user meets them, on top of the real vault. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Envelope, FromVault, serve } from '../src/main/identity/serve';
import { IdentityVault } from '../src/main/identity/vault';
import { HudApp } from '../src/renderer/hud/HudApp';
import { findSetting } from '../src/renderer/panels/HomePanel';
import { readIntent } from '../src/renderer/intent';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { ItemInput, VaultRequest, VaultState } from '../src/shared/identity';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const MASTER = 'seven purple tea kettles';
const initial = useChuteStore.getState();
const state = () => useChuteStore.getState();
const click = (name: string | RegExp, within_: HTMLElement = document.body) => fireEvent.click(within(within_).getByRole('button', { name }));
const fill = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = (label: string | RegExp) => fireEvent.submit(screen.getByLabelText(label).closest('form')!);
const typeLine = (value: string) => {
  fill('What should Chute do?', value);
  send('What should Chute do?');
};

let dir: string, copied: string[], asked: VaultRequest[], shown: boolean[], vault: IdentityVault;
let changed: (s: VaultState) => void;
let settingsChanged: (s: ReturnType<typeof useChuteStore.getState>['settings']) => void;
let ask: (r: VaultRequest) => Promise<any>;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-accounts-'));
  copied = [];
  asked = [];
  shown = [];
  changed = () => {};
  vault = new IdentityVault(dir, Date.now, { N: 2 ** 10, r: 8, p: 1 });
  let toVault: (m: Envelope) => void = () => {};
  const waiting = new Map<number, (r: unknown) => void>();
  let id = 0;
  serve(
    vault,
    {
      on: (fn) => (toVault = fn),
      send: (m: FromVault) => {
        if ('state' in m) act(() => changed(m.state));
        else waiting.get(m.id)!(m);
      },
    },
    { now: Date.now, every: () => {}, clipboard: { copy: async (t) => void copied.push(t), clear: async () => {}, warmUp: () => {} }, fetch: (async () => new Response('')) as never },
  );
  ask = (request) => {
    asked.push(request);
    return new Promise((r) => {
      waiting.set(++id, r);
      toVault({ id, request });
    });
  };
  delete (window as unknown as { chute?: unknown }).chute;
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, tour: 'done', dryRun: false, voiceFeedback: false, voiceChimesEnabled: false } }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  fs.rmSync(dir, { recursive: true, force: true });
});

const show = async () => {
  // Only what the page needs from the start; reading everything at the start has its own tests.
  useChuteStore.setState({ hydrate: async () => undefined });
  (window as unknown as { chute: unknown }).chute = {
    vault: (r: VaultRequest) => ask(r), vaultOnScreen: (on: boolean) => shown.push(on),
    updateSettings: async (p: object) => ({ ...state().settings, ...p }), setHudLevel: async () => state().settings, resizeHud: async () => undefined,
    getPermissions: async () => ({ required: false, accessibility: true, screen: true }), onSessionEvent: () => () => {}, onLocalModelProgress: () => () => {},
    onSettingsUpdated: (fn: typeof settingsChanged) => ((settingsChanged = fn), () => {}),
  };
  render(<HudApp />);
  changed = state().applyVault;
  await act(async () => state().applyVault((await ask({ do: 'state' })).data));
};
const filled = async (...items: ItemInput[]) => {
  vault.create(MASTER);
  vault.addAll(items);
  await show();
  await waitFor(() => expect(state().accounts).toHaveLength(items.length));
};
const everywhere = () => `${document.documentElement.outerHTML}${[...document.querySelectorAll('input, textarea')].map((e) => (e as HTMLInputElement).value)}${JSON.stringify(state())}`;
const mail: ItemInput = { kind: 'login', title: 'Webmail', username: 'noor@example.com', password: 'planted-Pass-77', notes: 'planted-note', sites: [{ host: 'mail.example.com' }] };

describe('making a vault', () => {
  it('goes from nothing to a vault, and shows the logins only after the code is kept', async () => {
    await show();
    typeLine('passwords');
    click('Make a vault');
    fill('New master password', 'too short');
    fill('Once more', 'too short');
    expect(screen.getByText(/Use at least 15 characters/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Make the vault' })).toBeDisabled();
    fill('New master password', MASTER);
    expect(screen.getByText('These are not the same yet.')).toBeInTheDocument();
    fill('Once more', MASTER);
    send('Once more');
    const groups = within(await screen.findByLabelText('Recovery code')).getAllByRole('listitem').map((e) => e.textContent!);
    expect(groups).toHaveLength(8);
    expect(state().vault.status).toBe('open');
    expect(state().settings.vaultCodeKept).toBe(false);
    expect(screen.queryByText('Add a login')).toBeNull();
    click('I kept it');
    const field = screen.getByLabelText(/^Group \d$/);
    fireEvent.change(field, { target: { value: 'AAAA' } });
    fireEvent.submit(field.closest('form')!);
    expect(screen.getByRole('alert')).toHaveTextContent('not this group');
    fireEvent.change(field, { target: { value: groups[Number(field.getAttribute('aria-label')!.slice(6)) - 1].toLowerCase() } });
    fireEvent.submit(field.closest('form')!);
    expect(await screen.findByText('Add a login')).toBeInTheDocument();
    expect(state().settings.vaultCodeKept).toBe(true);
    expect(everywhere()).not.toContain(MASTER);
    vault.lock();
    vault.unlock(groups.join('-'));
  });

  it('says so afterwards when the code was never kept', async () => {
    await filled(mail);
    act(() => useChuteStore.setState((s) => ({ settings: { ...s.settings, vaultCodeKept: false } })));
    typeLine('accounts');
    fireEvent.click(screen.getByText('The vault'));
    expect(screen.getByText(/did not finish keeping your recovery code/)).toBeInTheDocument();
  });
});

describe('using it', () => {
  it('opens with the master password, which stays nowhere', async () => {
    await filled(mail);
    await act(async () => void (await ask({ do: 'lock' })));
    expect(state().accounts).toEqual([]);
    typeLine('my logins');
    expect(screen.getByLabelText('Master password')).toHaveFocus();
    fill('Master password', 'not the right one');
    send('Master password');
    expect(await screen.findByRole('alert')).toHaveTextContent('That is not the right password.');
    fill('Master password', MASTER);
    send('Master password');
    expect(await screen.findByText('Logins')).toBeInTheDocument();
    expect(everywhere()).not.toContain(MASTER);
  });

  it('copies without showing, shows after the master password, and hides again by itself', async () => {
    await filled(mail);
    typeLine('accounts');
    fireEvent.change(screen.getByLabelText('What should Chute do?'), { target: { value: 'noor' } });
    await screen.findByText('noor@example.com', { selector: 'dd' });
    click('Copy password');
    await waitFor(() => expect(copied).toEqual(['planted-Pass-77']));
    expect(everywhere()).not.toContain('planted');
    click('Show');
    fill('Master password', MASTER);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    send('Master password');
    expect(await screen.findByText('planted-Pass-77')).toBeInTheDocument();
    expect(JSON.stringify(state())).not.toContain('planted');
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(everywhere()).not.toContain('planted');
  });

  it('keeps nothing on the page once the panel is closed or the vault locks', async () => {
    await filled(mail);
    for (const end of [() => click('Close panel'), () => ask({ do: 'lock' })]) {
      act(() => state().openAt('accounts', ['logins', state().accounts[0].id]));
      click('Show');
      fill('Master password', MASTER);
      send('Master password');
      await screen.findByText('planted-Pass-77');
      await act(async () => void (await end()));
      expect(everywhere()).not.toContain('planted');
    }
  });

  it('adds, changes, removes and puts back', async () => {
    await filled(mail);
    typeLine('accounts');
    fireEvent.click(screen.getByText('Add a login'));
    fill(/^Website/, 'not a site');
    click('Save');
    expect(screen.getByRole('alert')).toHaveTextContent('is not a website');
    fill(/^Website/, 'https://shop.example.org/login');
    fill('Username or email', 'noor');
    click('Make a strong one');
    await waitFor(() => expect((screen.getByLabelText('Password') as HTMLInputElement).value).toHaveLength(20));
    click('Save');
    expect(await screen.findByText('shop.example.org', { selector: 'dd' })).toBeInTheDocument();

    click('Change');
    fill('Name', 'Shop');
    click('Save');
    await waitFor(() => expect(state().accounts.map((a) => a.title).sort()).toEqual(['Shop', 'Webmail']));
    expect(vault.all().find((i) => i.title === 'Shop')).toMatchObject({ password: expect.stringMatching(/^.{20}$/), history: [] });

    click('Remove');
    await waitFor(() => expect(state().accounts).toHaveLength(1));
    expect(await screen.findByText('Removed Shop.')).toBeInTheDocument();
    click('Undo');
    await waitFor(() => expect(state().accounts).toHaveLength(2));
  });

  it('never empties a note it did not show', async () => {
    await filled(mail);
    act(() => state().openAt('accounts', ['logins', state().accounts[0].id]));
    click('Change');
    expect(screen.queryByLabelText('Note')).toBeNull();
    fill('Name', 'Post');
    click('Save');
    await waitFor(() => expect(state().accounts[0].title).toBe('Post'));
    expect(vault.all()[0]).toMatchObject({ notes: 'planted-note', password: 'planted-Pass-77' });
  });

  it('lets you take your time over a note, and also empty it', async () => {
    await filled(mail);
    act(() => state().openAt('accounts', ['logins', state().accounts[0].id]));
    click('Show');
    fill('Master password', MASTER);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    send('Master password');
    await screen.findByText('planted-note');
    click('Change');
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByLabelText('Note')).toHaveValue('planted-note');
    fill('Note', '');
    click('Save');
    await waitFor(() => expect(state().accounts[0].hasNotes).toBe(false));
    expect(vault.all()[0].password).toBe('planted-Pass-77');
  });

  it('never moves typing or focus from the master password to the bar', async () => {
    await filled(mail);
    await act(async () => void (await ask({ do: 'lock' })));
    typeLine('accounts');
    const bar = screen.getByLabelText('What should Chute do?');
    fill('Master password', 'not the right one');
    send('Master password');
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Master password')).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 's' });
    expect(bar).not.toHaveFocus();
    screen.getByLabelText('Master password').focus();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    act(() => settingsChanged(state().settings));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByLabelText('Master password')).toHaveFocus();
  });

  it('starts no task from the bar while the vault is waiting for its password', async () => {
    await filled(mail);
    await act(async () => void (await ask({ do: 'lock' })));
    typeLine('accounts');
    const sendCommand = vi.fn(async () => undefined);
    act(() => useChuteStore.setState({ sendCommand }));
    typeLine(MASTER);
    fill('What should Chute do?', MASTER);
    fireEvent.keyDown(screen.getByLabelText('What should Chute do?'), { key: 'Enter', shiftKey: true });
    expect(sendCommand).not.toHaveBeenCalled();
    expect(await screen.findByText(/Close Accounts first/)).toBeInTheDocument();
    expect(everywhere()).not.toContain(MASTER);
  });

  it('asks a second Escape before it drops a login you are writing', async () => {
    await filled(mail);
    act(() => state().openAt('accounts', ['add']));
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(screen.queryByLabelText('Name')).toBeNull();
    act(() => state().openAt('accounts', ['add']));
    fill('Name', 'Shop');
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(screen.getByLabelText('Name')).toHaveValue('Shop');
    expect(screen.getByRole('alert')).toHaveTextContent('not saved');
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('gives back a password it made for a form that is gone', async () => {
    await filled(mail);
    act(() => state().openAt('accounts', ['add']));
    click('Make a strong one');
    await waitFor(() => expect((screen.getByLabelText('Password') as HTMLInputElement).value).toHaveLength(20));
    const made = (screen.getByLabelText('Password') as HTMLInputElement).value;
    await act(async () => void (await ask({ do: 'lock' })));
    await act(async () => void (await ask({ do: 'unlock', secret: MASTER })));
    act(() => state().openAt('accounts', ['made']));
    fireEvent.click(await screen.findByRole('button', { name: /^Copy/ }));
    await waitFor(() => expect(copied).toEqual([made]));
  });

  it('keeps saying that an older copy was opened until you have looked', async () => {
    await filled(mail);
    act(() => state().applyVault({ status: 'open', count: 1, restoredFrom: 1_800_000_000_000 }));
    act(() => state().applyVault({ status: 'open', count: 2 }));
    typeLine('accounts');
    fireEvent.click(await screen.findByText('An older copy was opened'));
    click('I have checked');
    await waitFor(() => expect(screen.queryByText('An older copy was opened')).toBeNull());
  });

  it('names weak and reused passwords, and asks about leaks only on request', async () => {
    await filled({ ...mail, password: 'Summer2024!' }, { ...mail, title: 'Shop', password: 'Summer2024!' }, { ...mail, title: 'Fine', password: 'k7RwQz#pTn4+Yb2=VcXa' });
    typeLine('accounts');
    fireEvent.click(screen.getByText('Needs attention'));
    expect(screen.getAllByText('Easy to guess, used more than once')).toHaveLength(2);
    expect(screen.queryByText('Fine')).toBeNull();
    expect(asked.some((r) => r.do === 'leaks')).toBe(false);
    click('Check for leaks');
    await waitFor(() => expect(asked.some((r) => r.do === 'leaks')).toBe(true));
  });

  it('gives a new code with a new master password', async () => {
    await filled(mail);
    act(() => state().openAt('accounts', ['vault']));
    click('Change the master password');
    fill('Master password or recovery code you have now', MASTER);
    fill('New master password', 'nine quiet orange boats');
    fill('Once more', 'nine quiet orange boats');
    send('Once more');
    expect(await screen.findByLabelText('Recovery code')).toBeInTheDocument();
    vault.lock();
    expect(() => vault.unlock(MASTER)).toThrow();
    vault.unlock('nine quiet orange boats');
  });

  it('starts again after a damaged file only after a second yes, and keeps that file', async () => {
    fs.writeFileSync(path.join(dir, 'identities.vault'), 'nonsense');
    await show();
    typeLine('accounts');
    expect(screen.getByText('The vault on this computer cannot be read.')).toBeInTheDocument();
    click('Start again with an empty vault');
    click('Yes, start again');
    expect(await screen.findByRole('button', { name: 'Make a vault' })).toBeInTheDocument();
    expect(fs.readdirSync(dir)).toHaveLength(1);
  });

  it('keeps Chute out of screenshots exactly while the accounts are open', async () => {
    await filled(mail);
    typeLine('accounts');
    expect(shown).toEqual([true]);
    click('Close panel');
    expect(shown).toEqual([true, false]);
  });
});

describe('moving logins', () => {
  const pick = (name: string, text: string) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    const pass = ask;
    // What the main process does with the file dialog.
    ask = (r) => pass((r.do === 'importFile' ? { do: 'readFile', path: file } : r) as VaultRequest);
    return file;
  };

  it('shows what it found, waits for every answer, and offers to delete the file', async () => {
    await filled(mail);
    const file = pick('a.csv', 'name,url,username,password\nMail,https://mail.example.com,noor@example.com,planted-other\nShop,https://shop.example.org,noor,planted-new\n');
    act(() => state().openAt('accounts', ['move']));
    click('Choose a file');
    expect(await screen.findByText('1 new item, 0 you already have, 1 different.')).toBeInTheDocument();
    expect(everywhere()).not.toContain('planted');
    expect(screen.getByRole('button', { name: 'Bring them in' })).toBeDisabled();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Mail' })).getByRole('radio', { name: 'Take the one from the file' }));
    click('Bring them in');
    expect(await screen.findByText('Done: 1 added, 1 changed.')).toBeInTheDocument();
    expect(vault.all().find((i) => i.title === 'Webmail')).toMatchObject({ password: 'planted-other', notes: 'planted-note', history: [{ password: 'planted-Pass-77' }] });
    click('Delete the file');
    expect(await screen.findByText('The file is deleted.')).toBeInTheDocument();
    expect(fs.existsSync(file)).toBe(false);
  });

  it('forgets what was read when the panel closes', async () => {
    await filled(mail);
    pick('a.csv', 'name,url,username,password\nShop,https://shop.example.org,noor,planted-new\n');
    act(() => state().openAt('accounts', ['move']));
    click('Choose a file');
    await screen.findByText(/1 new item/);
    click('Close panel');
    expect(await ask({ do: 'importApply', answers: {}, archived: false })).toMatchObject({ ok: false });
  });

  it('warns before writing a file that anyone can read, and not for a backup', async () => {
    await filled(mail);
    act(() => state().openAt('accounts', ['move']));
    click('Take my logins out');
    fireEvent.change(screen.getByLabelText('For'), { target: { value: 'firefox-csv' } });
    expect(await screen.findByText(/no place for 1 note with a login, the names of 1 login\./)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('For'), { target: { value: 'chute' } });
    expect(screen.queryByText(/can read all your passwords/)).toBeNull();
    expect(screen.getByLabelText('Password for this backup')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('For'), { target: { value: 'chrome-csv' } });
    expect(screen.getByText(/can read all your passwords/)).toBeInTheDocument();
  });
});

describe('in the bar', () => {
  const settings = initial.settings;
  it.each(['accounts', 'passwords', 'my logins', 'wachtwoorden', 'inloggegevens', 'open the vault', 'open mijn kluis'])('"%s" opens Accounts', (t) =>
    expect(readIntent(t, settings)).toMatchObject({ kind: 'open', panel: 'accounts' }));
  it.each(['lock the vault', 'Vergrendel de kluis.'])('"%s" locks', async (t) => {
    await filled(mail);
    typeLine(t);
    await waitFor(() => expect(state().vault.status).toBe('locked'));
    expect(await screen.findByText('The vault is locked.')).toBeInTheDocument();
  });
  it.each(['change my passwords on github', 'open passwords', 'lock the screen'])('"%s" stays a task', (t) => expect(readIntent(t, settings).kind).toBe('task'));
  it('is found from the settings', () => expect(findSetting('recovery')[0].to).toEqual(['accounts', 'vault']));
});
