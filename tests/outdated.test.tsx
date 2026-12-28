/** The last ready-made free version says so, and points to the new one. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { UpdateState } from '../src/shared/types';

const initial = useChuteStore.getState();
const set = (patch: Partial<ReturnType<typeof useChuteStore.getState>>) => act(() => useChuteStore.setState(patch));
const card = () => screen.queryByRole('region', { name: 'Outdated version' });
const updateState = (status: UpdateState['status']) => set({ updateState: { status, currentVersion: '0.7.0' } });

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, setupDone: true, tour: 'done' } }));
});
afterEach(cleanup);

describe('the outdated version', () => {
  it('says so, leads to both ways to get the new one, and is quiet until the next start when closed', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<HudApp />);
    updateState('ended');
    expect(card()).toHaveTextContent('You are running an outdated version of Chute');
    fireEvent.click(screen.getByRole('button', { name: 'Donate and get it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Build it yourself' }));
    expect(open.mock.calls.map(([url]) => url)).toEqual(['https://chute.omnisyncfi.nl/download', 'https://github.com/RJ-14/chute/blob/main/docs/building.md']);
    fireEvent.click(screen.getByRole('button', { name: 'Close until the next start' }));
    expect(card()).toBeNull();
  });

  it('stays out of the way of a task, and of versions that still get updates', () => {
    render(<HudApp />);
    updateState('up-to-date');
    expect(card()).toBeNull();
    updateState('ended');
    set({ status: 'acting' });
    expect(card()).toBeNull();
  });
});
