/** "Extensions" in the settings, which is only there when there is one. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StayAwake } from '../src/main/system/stayAwake';
import { HudApp } from '../src/renderer/hud/HudApp';
import { findSetting } from '../src/renderer/panels/HomePanel';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { ExtensionInfo } from '../src/shared/extensions';

const initial = useChuteStore.getState();
const INFO: ExtensionInfo = { name: 'Sample', version: '1.2.0', on: false, settingsPage: true, session: null, devices: [{ id: 'tablet-01', name: 'Tablet', addedAt: 1, lastUsedAt: Date.now() }] };
let state: ExtensionInfo | null;
const api = { extension: vi.fn(async (_r: unknown) => state), resizeHud: vi.fn() };
const open = async (s: ExtensionInfo | null, panel: 'home' | 'extensions' | 'computer' = 'extensions') => {
  state = s;
  delete (window as unknown as { chute?: unknown }).chute;
  render(<HudApp />);
  (window as unknown as { chute: unknown }).chute = api;
  await act(async () => useChuteStore.setState((x) => ({ extension: s, expandedPanel: panel, settings: { ...x.settings, setupDone: true, tour: 'done' } })));
  if (panel === 'extensions') await click(/^Sample/);
};
const click = (name: string | RegExp, role = 'button') => act(async () => void fireEvent.click(screen.getByRole(role, { name })));

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  vi.clearAllMocks();
  useChuteStore.setState(initial, true);
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('without an extension', () => {
  it('nothing in the menu or the search tells about them', async () => {
    await open(null, 'home');
    expect(screen.queryByText('Extensions')).toBeNull();
    expect(findSetting('extension', false)).toEqual([]);
  });
});

describe('with one', () => {
  it('it is in the menu and the search', async () => {
    await open(INFO, 'home');
    expect(screen.getByText('Extensions')).toBeInTheDocument();
    expect(findSetting('extension', true).map((h) => h.title)).toEqual(['Extensions']);
  });
  it('is turned on by hand', async () => {
    await open(INFO);
    await click('Sample: is off');
    await click(/^is on/, 'radio');
    expect(api.extension).toHaveBeenCalledWith({ do: 'on', on: true });
  });
  it('has nothing to open while it is off', async () => {
    await open(INFO);
    expect(screen.queryByRole('button', { name: 'Open Sample' })).toBeNull();
  });
  it('opens its own page while it is on', async () => {
    await open({ ...INFO, on: true });
    await click('Open Sample');
    expect(api.extension).toHaveBeenCalledWith({ do: 'open' });
  });
  it('shows the devices, and removes one after asking again', async () => {
    await open({ ...INFO, on: true });
    expect(screen.getByText('Tablet')).toBeInTheDocument();
    expect(screen.getByText(/last used today/i)).toBeInTheDocument();
    await click('Remove Tablet');
    expect(api.extension).not.toHaveBeenCalledWith(expect.objectContaining({ do: 'remove' }));
    await click('Remove Tablet');
    expect(api.extension).toHaveBeenCalledWith({ do: 'remove', id: 'tablet-01' });
  });
  it('says which device is connected now, and disconnects it', async () => {
    await open({ ...INFO, on: true, session: 'tablet-01' });
    expect(screen.getByText('Connected now')).toBeInTheDocument();
    await click('Disconnect');
    expect(api.extension).toHaveBeenCalledWith({ do: 'disconnect' });
  });
  it('says why it is not running', async () => {
    await open({ ...INFO, version: '', settingsPage: false, devices: [], problem: 'This extension was changed.' });
    expect(screen.getByRole('alert')).toHaveTextContent('This extension was changed.');
  });
});

describe('keeping the screen on', () => {
  it('is off, and is explained before it is turned on', async () => {
    await open(null, 'computer');
    await click(/^Keep the screen on/);
    expect(screen.getByText(/Anyone near it can use it/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'While plugged in: may switch the screen off' })).toBeInTheDocument();
  });
  it('happens only while plugged in, and once at a time', () => {
    const held = new Set<number>();
    let n = 0;
    let plugged = true;
    const awake = new StayAwake({ start: () => (held.add(++n), n), stop: (id) => void held.delete(id) }, () => plugged);
    awake.update(false);
    expect(held.size).toBe(0);
    awake.update(true);
    awake.update(true);
    expect(held.size).toBe(1);
    plugged = false;
    awake.update();
    expect(held.size).toBe(0);
    plugged = true;
    awake.update();
    expect(held.size).toBe(1);
    awake.update(false);
    expect(held.size).toBe(0);
  });
});
