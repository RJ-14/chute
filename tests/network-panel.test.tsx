/** "My network" in the settings. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { NetworkState } from '../src/shared/network';

const initial = useChuteStore.getState();
let state: NetworkState;
const api = {
  network: vi.fn(async (_r: unknown) => state), openService: vi.fn(async () => {}), resizeHud: vi.fn(),
  permissions: vi.fn(async () => ({ rules: [], god: null })), savePermission: vi.fn(async (r: object) => [{ id: '1', createdAt: 1, ...r }]),
};
const nas = { id: 'n', name: 'DS220', given: 'Family storage', kind: 'files' as const, address: '192.168.1.5', firstSeen: 1, lastSeen: Date.now(), services: [{ kind: 'files' as const, name: 'Shared folders', port: 445, path: '\\\\192.168.1.5' }, { kind: 'database' as const, name: 'PostgreSQL', port: 5432 }] };
const open = async (s: Partial<NetworkState>) => {
  state = { on: true, news: false, earlier: [], ...s };
  render(<HudApp />);
  (window as unknown as { chute: unknown }).chute = api;
  await act(async () => useChuteStore.setState((x) => ({ network: state, expandedPanel: 'network', settings: { ...x.settings, setupDone: true, tour: 'done' } })));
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

it('is off until it is turned on', async () => {
  await open({ on: false });
  await click(/Find devices on your network/);
  await click('Turn it on');
  expect(api.network).toHaveBeenCalledWith({ do: 'on', on: true });
});

it('asks about this network first, and warns about a public one', async () => {
  await open({ here: { id: 'h', label: 'Cafe', isPublic: true, devices: [] } });
  await click(/May Chute look around on “Cafe”/);
  expect(screen.getByText(/calls this a public network/)).toBeInTheDocument();
  await click('Yes, here');
  expect(api.network).toHaveBeenCalledWith({ do: 'allow', id: 'h', yes: true });
});

it('shows a device with what it offers, opens it, and sets its permission', async () => {
  await open({ here: { id: 'h', label: 'Home', allowed: true, isPublic: false, devices: [nas] } });
  await click(/Family storage/);
  expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
  expect(screen.getByText('port 5432')).toBeInTheDocument();
  await click('Open Shared folders');
  expect(api.openService).toHaveBeenCalledWith('n', 0);
  await click('Permission: asks before using');
  await click(/^never uses/, 'radio');
  expect(api.savePermission).toHaveBeenCalledWith({ kind: 'device', target: 'net:n', name: 'Family storage', answer: 'never' });
  expect(screen.getByRole('button', { name: 'Permission: never uses' })).toBeInTheDocument();
});

it('looks further only on request', async () => {
  await open({ here: { id: 'h', label: 'Home', allowed: true, isPublic: false, devices: [] } });
  await act(async () => {});
  expect(api.network.mock.calls.map((c) => (c[0] as { do: string }).do)).not.toContain('look');
  await click(/^Look further/);
  await click('Start looking');
  expect(api.network).toHaveBeenLastCalledWith({ do: 'look' });
});
