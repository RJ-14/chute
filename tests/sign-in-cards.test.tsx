/** The questions of a sign-in, on top of the real vault. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Envelope, FromVault, serve } from '../src/main/identity/serve';
import { IdentityVault } from '../src/main/identity/vault';
import { HudApp } from '../src/renderer/hud/HudApp';
import { holdsPassword } from '../src/renderer/intent';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { VaultRequest } from '../src/shared/identity';
import { SessionStreamEvent, SignInAsk } from '../src/shared/types';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const MASTER = 'seven purple tea kettles';
const initial = useChuteStore.getState();
const state = () => useChuteStore.getState();
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const enter = (label: string) => fireEvent.submit(screen.getByLabelText(label).closest('form')!);

let dir: string, vault: IdentityVault, answers: string[], sent: string[], steered: string[], shown: boolean[], asked: VaultRequest[];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-cards-'));
  [answers, sent, steered, shown, asked] = [[], [], [], [], []];
  vault = new IdentityVault(dir, Date.now, { N: 2 ** 10, r: 8, p: 1 });
  let toVault: (m: Envelope) => void = () => {};
  const waiting = new Map<number, (r: unknown) => void>();
  let id = 0;
  serve(vault, { on: (fn) => (toVault = fn), send: (m: FromVault) => 'id' in m && waiting.get(m.id)!(m) }, { now: Date.now, every: () => {}, clipboard: { copy: async () => {}, clear: async () => {}, warmUp: () => {} }, fetch: (async () => new Response('')) as never, mail: { recent: async () => [], check: async () => {} } });
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ hydrate: async () => undefined, settings: { ...s.settings, tour: 'done', dryRun: false, voiceFeedback: false, voiceChimesEnabled: false } }));
  const own: Record<string, unknown> = {
    vault: (request: VaultRequest) => (asked.push(request), new Promise((r) => (waiting.set(++id, r), toVault({ id, request })))),
    vaultOnScreen: (on: boolean) => shown.push(on), answerQuestion: async (_id: string, a: string) => (answers.push(a), true),
    sendCommand: async ({ prompt }: { prompt: string }) => (sent.push(prompt), { status: 'completed', sessionId: 's', summary: 'ok', actionsCount: 0 }), steerSession: async (t: string) => void steered.push(t),
    updateSettings: async (p: object) => ({ ...state().settings, ...p }), setHudLevel: async () => state().settings, resizeHud: async () => undefined,
    getPermissions: async () => ({ required: false, accessibility: true, screen: true }), onSessionEvent: () => () => {}, onLocalModelProgress: () => () => {},
  };
  const more = Object.fromEntries(['getMetricsSummary', 'listSessions', 'getNerdStats', 'listMemories', 'listSkills', 'listRecentSessions', 'listShortcuts'].map((k) => [k, async () => []]));
  (window as unknown as { chute: unknown }).chute = { ...more, ...own };
});
afterEach(() => (cleanup(), fs.rmSync(dir, { recursive: true, force: true })));

const show = (signIn: SignInAsk, question = 'Sign in to Xcode?') => {
  useChuteStore.setState({ status: 'question', pendingQuestion: { id: 'q', sessionId: 's', question, kind: 'signin', suggestions: [], createdAt: 0, signIn } } as Partial<SessionStreamEvent>);
  render(<HudApp />);
};
const everywhere = () => `${document.documentElement.outerHTML}${JSON.stringify(state())}${answers.join()}`;

describe('the question before a sign-in', () => {
  it.each([['Yes', 'yes'], ['Always here', 'always'], ['No', '__cancel__']])('%s', (name, answer) => {
    show({ step: 'allow', place: 'Xcode', as: 'ada@example.com' });
    expect(screen.getByText('As ada@example.com')).toBeInTheDocument();
    expect(answers).toEqual([]);
    const pressed = button(name);
    fireEvent.click(pressed);
    fireEvent.click(pressed);
    expect(answers).toEqual([answer]);
  });

  it('Escape means no, and nobody appears in a picture meanwhile', () => {
    show({ step: 'allow', place: 'Xcode', as: 'ada' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(answers).toEqual(['__cancel__']);
    cleanup();
    expect(shown).toEqual([true, false]);
  });

  it('names what is different, and offers no "always" for a form inside another page', () => {
    show({ step: 'allow', place: 'example.com', as: 'ada', note: 'The login form is from example.com, inside a page of shop.nl.' });
    expect(screen.getByText(/inside a page of shop\.nl/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Always here' })).toBeNull();
  });

  it('chooses between two', () => {
    show({ step: 'choose', place: 'example.com', options: [{ id: 'a', title: 'Work', username: 'w@example.com' }, { id: 'b', title: 'Home' }] });
    fireEvent.click(button('Work, w@example.com'));
    expect(answers).toEqual(['a']);
  });
});

describe('what is secret goes to the vault only', () => {
  it('opens the vault with the keyboard; a wrong password stays in the card', async () => {
    vault.create(MASTER);
    vault.lock();
    show({ step: 'unlock', place: 'example.com' });
    expect(screen.getByLabelText('Master password')).toHaveFocus();
    type('Master password', 'planted wrong password');
    enter('Master password');
    expect(await screen.findByRole('alert')).toHaveTextContent('not the right password');
    expect([answers, (screen.getByLabelText('Master password') as HTMLInputElement).value]).toEqual([[], '']);
    type('Master password', MASTER);
    enter('Master password');
    await waitFor(() => expect(answers).toEqual(['ready']));
    expect(everywhere()).not.toMatch(/planted|purple/);
  });

  it('a new login is saved for exactly this place', async () => {
    vault.create(MASTER);
    show({ step: 'add', place: 'example.com', host: 'example.com' });
    type('Username or email', 'ada');
    type('Password', 'planted-pass');
    enter('Password');
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(vault.item(answers[0])).toMatchObject({ username: 'ada', password: 'planted-pass', sites: [{ host: 'example.com' }] });
    expect(everywhere()).not.toContain('planted-pass');
  });

  it('a code is held by the vault', async () => {
    vault.create(MASTER);
    show({ step: 'code', place: 'example.com' });
    type('Code', '482913');
    enter('Code');
    await waitFor(() => expect(answers).toEqual(['ready']));
    expect(asked).toContainEqual({ do: 'hold', text: '482913' });
    expect(everywhere()).not.toContain('482913');
  });

  it('makes a vault on the spot; "Not now" is remembered', async () => {
    show({ step: 'vault', place: 'example.com' }, 'Keep your logins in Chute?');
    fireEvent.click(button('Not now'));
    await waitFor(() => expect(answers).toEqual(['myself']));
    expect(state().settings.askedLater).toContain('vault');
    cleanup();
    answers = [];
    show({ step: 'vault', place: 'example.com' });
    fireEvent.click(button('Make a vault'));
    type('New master password', MASTER);
    type('Once more', MASTER);
    enter('Once more');
    const code = (await screen.findByLabelText('Recovery code')).textContent!;
    expect(answers).toEqual([]);
    fireEvent.click(button('I kept it'));
    const field = screen.getByLabelText(/^Group/);
    const n = Number(field.getAttribute('aria-label')!.slice(6)) - 1;
    fireEvent.change(field, { target: { value: code.slice(n * 4, n * 4 + 4) } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(() => expect(answers).toEqual(['ready']));
  });

  it('what is typed in the bar during the question is not sent', async () => {
    show({ step: 'unlock', place: 'example.com' });
    const bar = screen.getByLabelText('What should Chute do?');
    fireEvent.change(bar, { target: { value: 'planted master' } });
    fireEvent.submit(bar.closest('form')!);
    expect([sent, steered]).toEqual([[], []]);
    expect(everywhere()).not.toContain('planted master');
  });
});

describe('the cards for a new account', () => {
  const about = { step: 'signup' as const, place: 'example.com', keys: ['given' as const, 'email' as const, 'phone' as const], handle: true };

  it('shows exactly what the site gets, asks what is missing, and keeps it for next time', async () => {
    vault.create(MASTER);
    const { id } = vault.savePerson({ label: 'Personal', given: 'Ada', email: 'ada@example.org', city: 'Amsterdam' });
    show(about, 'Make an account at example.com?');
    expect(await screen.findByLabelText('What the site gets')).toHaveTextContent('First nameAdaEmailada@example.org');
    expect(screen.queryByText('Amsterdam')).toBeNull();
    type('Phone number', '+31612345678');
    fireEvent.click(button('Accept and make it'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a username');
    type('Username', 'ada90');
    enter('Username');
    await waitFor(() => expect(answers).toEqual([id]));
    expect(vault.people()[0]).toMatchObject({ phone: '+31612345678', city: 'Amsterdam' });
    expect(asked).toContainEqual({ do: 'hold', key: 'handle', text: 'ada90' });
  });

  it('makes the first identity on the spot, and needs an address', async () => {
    vault.create(MASTER);
    show({ ...about, handle: false });
    await screen.findByLabelText('Email');
    fireEvent.click(button('Accept and make it'));
    expect(screen.getByRole('alert')).toHaveTextContent('email address');
    type('Email', 'ada@example.org');
    enter('Email');
    await waitFor(() => expect(answers).toEqual([vault.people()[0].id]));
  });

  it('asks again for more details, and other questions may stay empty', async () => {
    vault.create(MASTER);
    const person = vault.savePerson({ label: 'Work', birthday: '1990-02-05' });
    show({ step: 'share', place: 'example.com', keys: ['birthday'], person });
    expect(await screen.findByText('1990-02-05')).toBeInTheDocument();
    fireEvent.click(button('Give this too'));
    await waitFor(() => expect(answers).toEqual(['yes']));
    cleanup();
    show({ step: 'extra', place: 'example.com', fields: [{ key: 'extra-0', name: 'Colour' }, { key: 'extra-1', name: 'Pet' }] });
    type('Pet', 'Cat');
    enter('Pet');
    await waitFor(() => expect(answers.at(-1)).toBe('1'));
  });

  it('a username on a later page, and another password after a refusal: into the vault, never into the answer', async () => {
    vault.create(MASTER);
    const person = vault.savePerson({ label: 'Work' });
    show({ step: 'share', place: 'example.com', keys: [], person, handle: true });
    await screen.findByLabelText('Username');
    fireEvent.click(button('Give this too'));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a username');
    type('Username', 'ada90');
    enter('Username');
    await waitFor(() => expect(answers).toEqual(['yes']));
    expect(asked).toContainEqual({ do: 'hold', key: 'handle', text: 'ada90' });
    cleanup();
    const { id } = vault.add({ kind: 'login', title: 'example.com', password: 'made by Chute' });
    show({ step: 'correct', place: 'example.com', what: 'The page wants something changed', login: id });
    type('The other password', 'planted-other');
    enter('The other password');
    await waitFor(() => expect(answers.at(-1)).toBe('changed'));
    expect(vault.item(id)).toMatchObject({ password: 'planted-other', history: [{ password: 'made by Chute' }] });
    cleanup();
    show({ step: 'correct', place: 'example.com', what: 'The page wants something changed', login: id });
    fireEvent.click(button('Go on'));
    await waitFor(() => expect(answers.at(-1)).toBe('ready'));
    expect(vault.item(id).password).toBe('planted-other');
  });

  it('Accounts: an identity and a mailbox can be added; the password stays out of the page', async () => {
    vault.create(MASTER);
    useChuteStore.setState({ vault: { status: 'open' } });
    render(<HudApp />);
    act(() => state().openAt('accounts', ['people']));
    await screen.findByLabelText('Call it');
    type('Call it', 'Personal');
    type('Email', 'not an address');
    enter('Email');
    expect(await screen.findByRole('alert')).toHaveTextContent('not an email address');
    type('Email', 'ada@example.org');
    enter('Email');
    expect(await screen.findByRole('button', { name: 'Change Personal' })).toBeInTheDocument();
    act(() => state().openAt('accounts', ['mailboxes']));
    type('Email address', 'ada@unknown.example');
    type('App password', 'planted-app-pass');
    enter('App password');
    expect(await screen.findByLabelText('Mail server')).toBeInTheDocument();
    type('Mail server', 'imap.unknown.example');
    enter('App password');
    expect(await screen.findByRole('button', { name: 'Remove ada@unknown.example' })).toBeInTheDocument();
    expect(everywhere()).not.toContain('planted-app-pass');
  });
});

describe('a password in a task', () => {
  it.each([
    'log in with hunter2', 'Log in on example.com with password hunter2', 'my password is hunter2', 'the wachtwoord is geheim', 'log in met wachtwoord Geheim123', 'use ada and password: s3cret!',
    'sign in to my mail with user ada and password secretword', 'log in bij example.nl met Geheim123',
  ])('held back: %s', (t) => expect(holdsPassword(t)).toBe(true));
  it.each([
    'reset my password', 'my password is wrong', 'change my password on example.com', 'open my password manager', 'wijzig mijn wachtwoord voor mail', 'sign in with my work account', 'log in with google',
    'log in with ada@example.com', 'wachtwoord vergeten', 'find the page with password reset', 'make a document with password rules and tips'.replace('rules and tips', 'on it'), 'log in on example.com',
  ])('sent: %s', (t) => expect(holdsPassword(t)).toBe(false));

  it('waits for the user, who can still send it', async () => {
    render(<HudApp />);
    const bar = screen.getByLabelText('What should Chute do?');
    fireEvent.change(bar, { target: { value: 'log in with hunter2' } });
    fireEvent.submit(bar.closest('form')!);
    expect(await screen.findByText(/looks like a password/)).toBeInTheDocument();
    expect(sent).toEqual([]);
    await act(async () => void fireEvent.click(button('Send anyway')));
    expect(sent).toEqual(['log in with hunter2']);
  });
});
