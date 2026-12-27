/** "How Chute hears you" in the settings. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { readIntent } from '../src/renderer/intent';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { BUILT_IN } from '../src/shared/micFilters';

const { mics } = vi.hoisted(() => ({ mics: [] as Array<{ id: string; open: boolean }> }));
vi.mock('../src/renderer/audio/microphone', () => ({
  microphoneName: async () => 'Headset',
  openMicrophone: async (_s: unknown, only: { id: string }) => {
    const mic = { id: only.id, open: true };
    mics.push(mic);
    return { raw: {}, stream: only.id, filter: only, failed: false, close: () => (mic.open = false) };
  },
}));
class FakeRecorder {
  static isTypeSupported = () => true;
  ondataavailable?: (e: { data: Blob }) => void;
  onstop?: () => void;
  start() {}
  stop() {
    this.ondataavailable?.({ data: new Blob(['x']) });
    this.onstop?.();
  }
}

const initial = useChuteStore.getState();
const saved = () => useChuteStore.getState().settings;
const update = vi.fn(async (patch: object) => useChuteStore.setState((s) => ({ settings: { ...s.settings, ...patch } })));
const open = async () => {
  render(<HudApp />);
  await act(async () => useChuteStore.setState((x) => ({ updateSettings: update as never, settings: { ...x.settings, setupDone: true, tour: 'done' } })));
  await act(async () => useChuteStore.getState().openAt('thinking', ['microphone']));
};
const click = (name: string | RegExp, role = 'button') => act(async () => void fireEvent.click(screen.getByRole(role, { name })));
const live: string[] = [];

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  vi.clearAllMocks();
  mics.length = live.length = 0;
  useChuteStore.setState(initial, true);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  let n = 0;
  URL.createObjectURL = () => (live.push(`blob:${++n}`), `blob:${n}`);
  URL.revokeObjectURL = (u) => void live.splice(live.indexOf(u), 1);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('how Chute hears you', () => {
  it('has every filter, and remembers the choice for this microphone', async () => {
    await open();
    await click(/Microphone filter: Standard/);
    expect(screen.getAllByRole('radio').map((r) => r.querySelector('span')!.textContent)).toEqual(BUILT_IN.map((f) => f.name));
    await click(/^Close by/, 'radio');
    expect(saved()).toMatchObject({ micFilter: 'standard', micFilters: { Headset: 'close' } });
    expect(screen.getByText(/cannot tell those voices from yours.*This is for Headset/)).toBeTruthy();
  });

  it('makes one of your own, changes it, and removes it', async () => {
    await open();
    await act(async () => void update({ micFilters: { Headset: 'noisy', Laptop: 'soft' } }));
    await click('Make my own from this one');
    const [mine] = saved().ownFilters;
    expect(mine).toMatchObject({ name: 'My own', shape: BUILT_IN[4].shape });
    expect(saved().micFilters).toEqual({ Headset: mine.id, Laptop: 'soft' });
    await act(async () => void fireEvent.change(screen.getByRole('slider', { name: 'Noise removal' }), { target: { value: '0.5' } }));
    await act(async () => void fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Attic' } }));
    await click('Take out what the loudspeaker plays', 'checkbox');
    expect(saved().ownFilters[0]).toMatchObject({ name: 'Attic', shape: { noise: 0.5, echo: false, rumble: 140 } });
    expect((BUILT_IN[4].shape as { noise: number }).noise).toBe(1);
    await click('Remove this filter');
    expect(saved()).toMatchObject({ ownFilters: [], micFilters: { Laptop: 'soft' } });
    expect(screen.getByRole('button', { name: /Microphone filter: Standard/ })).toBeTruthy();
  });

  it('plays the same words with and without it, and keeps nothing', async () => {
    vi.useFakeTimers();
    await open();
    await act(async () => void update({ micFilters: { Headset: 'close' } }));
    await click('Hear the difference');
    expect(mics).toEqual([{ id: 'none', open: true }, { id: 'close', open: true }]);
    expect(screen.getByRole('button', { name: /Say something, 5 s/ })).toHaveProperty('disabled', true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5100)));
    expect(screen.getByLabelText('Bare microphone').getAttribute('src')).toBe('blob:1');
    expect(screen.getByLabelText('Close by').getAttribute('src')).toBe('blob:2');
    expect(mics.every((m) => !m.open)).toBe(true);
    cleanup();
    expect(live).toEqual([]);
  });

  it('lets go of the microphone when the page is closed while it records', async () => {
    vi.useFakeTimers();
    await open();
    await click('Hear the difference');
    await act(async () => void (await vi.advanceTimersByTimeAsync(1500)));
    cleanup();
    await vi.advanceTimersByTimeAsync(6000);
    expect(mics.every((m) => !m.open)).toBe(true);
    expect(live).toEqual([]);
  });

  it('opens with a right click on the microphone, from the settings page, and by name', async () => {
    await open();
    await act(async () => useChuteStore.setState({ expandedPanel: 'none' }));
    await act(async () => void fireEvent.contextMenu(screen.getByRole('button', { name: 'Start voice input' })));
    expect(screen.getByRole('button', { name: 'Hear the difference' })).toBeTruthy();
    await act(async () => useChuteStore.setState({ expandedPanel: 'home' }));
    await click(/Microphone filter: Standard/);
    await click(/^Soft voice/, 'radio');
    expect(saved().micFilters).toEqual({ Headset: 'soft' });
    for (const said of ['open microphone', 'open microfoon', 'open mic filters']) expect(readIntent(said, saved())).toMatchObject({ kind: 'open', panel: 'thinking', path: ['microphone'] });
  });
});
