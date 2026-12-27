/** Quitting from the settings: at once when nothing is lost, otherwise after saying what stops. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import type { AutomationView } from '../src/shared/automation';

const initial = useChuteStore.getState();
const quitChute = vi.fn(async () => ({ ok: true }));
const quit = () => screen.getByRole('button', { name: 'Quit Chute' });
const open = (patch: Partial<typeof initial> = {}) => {
  render(<HudApp />);
  act(() => {
    // Only what this needs: the rest of the window works without the app behind it.
    (window as unknown as { chute: unknown }).chute = { quitChute };
    useChuteStore.setState({ expandedPanel: 'home', ...patch });
  });
};
const automation = (state: 'on' | 'paused') => [{ id: 'a', state, sentence: 'Every day at 20:00, ask how I feel.', trigger: {}, steps: [] } as unknown as AutomationView];

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  quitChute.mockClear();
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({ settings: { ...s.settings, setupDone: true, tour: 'done' } }));
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('Quit Chute in the settings', () => {
  it('quits at once when nothing is going on', () => {
    open({ automations: automation('paused') });
    fireEvent.click(quit());
    expect(quitChute).toHaveBeenCalledTimes(1);
  });

  it('says first that automations wait until Chute is opened again', () => {
    open({ automations: automation('on') });
    fireEvent.click(quit());
    expect(quitChute).not.toHaveBeenCalled();
    expect(screen.getByText(/automations and reminders wait until you open Chute again/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    expect(screen.queryByRole('button', { name: 'Stay' })).toBeNull();
    fireEvent.click(quit());
    fireEvent.click(quit());
    expect(quitChute).toHaveBeenCalledTimes(1);
  });

  it('says first that the running task stops', () => {
    open({ status: 'acting' });
    fireEvent.click(quit());
    expect(quitChute).not.toHaveBeenCalled();
    expect(screen.getByText(/The task stops/)).toBeInTheDocument();
  });

  it('is found by typing, and only quits when it is pressed', () => {
    open();
    fireEvent.change(screen.getByLabelText('What should Chute do?'), { target: { value: 'close' } });
    fireEvent.click(document.querySelector('[data-stop="Quit Chute"]')!);
    expect(quitChute).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(quit());
  });
});
