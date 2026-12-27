/** Permissions in the settings: choosing a level, God mode, and rules for folders, features and devices. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { PermissionRule } from '../src/shared/permissions';

const initial = useChuteStore.getState();
const own: PermissionRule = { id: 'own-documents', kind: 'file', target: '/me/Documents/Chute', answer: 'yes', name: 'its own folder', createdAt: 0 };
const tax: PermissionRule = { id: 't', kind: 'file', target: '/me/Tax', answer: 'never', createdAt: 0 };
let rules: PermissionRule[];
const api = {
  permissions: vi.fn(async () => ({ rules, god: null })),
  savePermission: vi.fn(async (r) => (rules = [{ id: 'new', createdAt: 1, ...r }, ...rules])),
  removePermission: vi.fn(async (id: string) => (rules = rules.filter((r) => r.id !== id))),
  pickPath: vi.fn(async () => '/me/Photos'),
  pathOf: vi.fn(() => '/me/Dropped'),
  setGodMode: vi.fn(async (on: string) => (on === 'off' ? null : { until: on === 'hour' ? new Date(2026, 0, 1, 15, 40).getTime() : null })),
  updateSettings: vi.fn(async (patch) => ({ ...useChuteStore.getState().settings, ...patch })),
  resizeHud: vi.fn(),
};
const open = async () => {
  render(<HudApp />);
  // Only what this is about; the rest of the bridge is not needed after the start.
  (window as unknown as { chute: unknown }).chute = api;
  await act(async () => useChuteStore.setState((s) => ({ expandedPanel: 'home', settings: { ...s.settings, setupDone: true, tour: 'done', dryRun: false } })));
};
const click = (name: string | RegExp, role = 'button') => act(async () => void fireEvent.click(screen.getByRole(role, { name })));

beforeEach(() => {
  useChuteStore.setState(initial, true);
  rules = [tax, own];
  vi.clearAllMocks();
  delete (window as unknown as { chute?: unknown }).chute;
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('levels', () => {
  it('chooses one, and the choices close', async () => {
    await open();
    await click('Level: Sensible');
    expect(screen.getAllByRole('radio').map((r) => r.firstChild!.textContent)).toEqual(['Safe', 'Sensible', 'On a leash', 'Permissive', 'God mode']);
    await click(/^Safe/, 'radio');
    expect(api.updateSettings).toHaveBeenCalledWith({ level: 'safe' });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole('button', { name: 'Level: Safe' })).toBeInTheDocument();
  });

  it('God mode says what it means first, shows itself, and goes off in one click', async () => {
    await open();
    await click('Level: Sensible');
    await click(/^God mode/, 'radio');
    expect(api.setGodMode).not.toHaveBeenCalled();
    expect(screen.getByText(/A web page or a mail can try to give Chute orders/)).toBeInTheDocument();
    await click('Turn on for an hour');
    expect(api.setGodMode).toHaveBeenCalledWith('hour');
    expect(screen.getByRole('button', { name: /^Level: God mode, until .*40/ })).toBeInTheDocument();
    // Also when it only shows what it would do.
    await act(async () => useChuteStore.setState((s) => ({ expandedPanel: 'none', settings: { ...s.settings, dryRun: true } })));
    await click('God mode');
    expect(api.setGodMode).toHaveBeenLastCalledWith('off');
    expect(screen.queryByRole('button', { name: 'God mode' })).toBeNull();
  });

  it('says so when God mode ends by itself', async () => {
    await open();
    await act(async () => useChuteStore.setState({ god: { until: 1 }, expandedPanel: 'none' }));
    await act(async () => useChuteStore.getState().applyGod(null));
    expect(screen.getByText('God mode is off. Chute works at “Sensible” again.')).toBeInTheDocument();
  });
});

describe('rules', () => {
  it('reads them as sentences; its own folder cannot be removed', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Tax: never touches' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'its own folder: may open and change' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove the permission for its own folder/ })).toBeNull();
    await click('Tax: never touches');
    await click(/^may only open/, 'radio');
    expect(api.savePermission).toHaveBeenCalledWith({ kind: 'file', target: '/me/Tax', name: undefined, answer: 'read' });
  });

  it('adds one for a folder that is chosen, and one for a device', async () => {
    await open();
    await click('Add a rule');
    await act(async () => void fireEvent.change(screen.getByLabelText('Rule about'), { target: { value: 'folder' } }));
    await click('Choose a folder');
    await click(/^It asks before using Photos/, 'radio');
    expect(api.savePermission).toHaveBeenCalledWith({ kind: 'file', target: '/me/Photos', answer: 'ask' });
    await click('Add a rule');
    await act(async () => void fireEvent.change(screen.getByLabelText('Rule about'), { target: { value: 'device' } }));
    await act(async () => void fireEvent.change(screen.getByLabelText('Device'), { target: { value: 'usb' } }));
    await click(/^It never uses USB drives/, 'radio');
    expect(api.savePermission).toHaveBeenLastCalledWith({ kind: 'device', target: 'usb', answer: 'never' });
  });

  it('takes a folder that is dropped on it', async () => {
    await open();
    await act(async () => void fireEvent.drop(screen.getByRole('button', { name: 'Add a rule' }), { dataTransfer: { files: [new File([], 'x')] } }));
    await click(/^It never touches Dropped/, 'radio');
    expect(api.savePermission).toHaveBeenCalledWith({ kind: 'file', target: '/me/Dropped', answer: 'never' });
  });

  it('still adds one for an app', async () => {
    const saveRule = vi.fn(async () => {});
    await open();
    await act(async () => useChuteStore.setState({ saveRule }));
    await click('Add a rule');
    await act(async () => void fireEvent.change(screen.getByLabelText('App or website'), { target: { value: 'Slack' } }));
    await click('never looks', 'radio');
    expect(saveRule).toHaveBeenCalledWith({ target: 'Slack', ability: 'look', answer: 'never' });
  });
});
