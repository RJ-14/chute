/** Three heights with one parachute: by mouse, by keyboard, by typing. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudApp } from '../src/renderer/hud/HudApp';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { ChuteSkill, SessionRecord } from '../src/shared/types';

const initial = useChuteStore.getState();
const set = (patch: Partial<ReturnType<typeof useChuteStore.getState>>) => act(() => useChuteStore.setState(patch));
const skill = (name: string, category: string, instructions = 'Short.'): ChuteSkill =>
  ({ id: name, slug: name, name, appName: name, platform: 'all', category, description: `Works in ${name}`, instructions, shortcuts: [], author: 'x', version: '1', enabled: true, source: 'learned', createdAt: 0, updatedAt: 0 }) as ChuteSkill;
const LONG = `Start with the brush.\n\n## Layers\n${'Layer text. '.repeat(80)}\n\n## Export\nThe very last words.`;

const bar = () => screen.getByLabelText('What should Chute do?');
const type = (value: string) => fireEvent.change(bar(), { target: { value } });
const key = (k: string, on: Element = document.activeElement ?? document.body) => fireEvent.keyDown(on, { key: k });
const rail = () => screen.getByRole('slider', { name: 'Height' });
const stops = () => [...document.querySelectorAll('[data-stop]')].map((e) => e.querySelector('.stop-title')!.textContent);

beforeEach(() => {
  delete (window as unknown as { chute?: unknown }).chute;
  useChuteStore.setState(initial, true);
  useChuteStore.setState((s) => ({
    settings: { ...s.settings, setupDone: true, tour: 'done' },
    skills: [skill('Photoshop', 'creative', LONG), skill('Blender', 'creative'), skill('Excel', 'productivity')],
  }));
});
afterEach(cleanup);
const open = (panel: Parameters<typeof initial.setExpandedPanel>[0]) => {
  render(<HudApp />);
  set({ expandedPanel: panel });
};

describe('by keyboard', () => {
  it('goes down and up through every height', () => {
    open('skills');
    expect(rail()).toHaveAttribute('aria-valuetext', 'Overview');
    bar().focus();
    key('ArrowDown');
    expect(document.activeElement).toHaveTextContent('Creative');
    key('ArrowRight');
    expect(rail()).toHaveAttribute('aria-valuetext', 'List');
    expect(stops()).toEqual(['Photoshop', 'Blender']);
    expect(document.activeElement).toHaveTextContent('Photoshop');
    key('ArrowDown');
    expect(document.activeElement).toHaveTextContent('Blender');
    key('ArrowDown');
    expect(document.activeElement).toHaveTextContent('Blender');
    fireEvent.click(document.activeElement!); // what Enter does on a button
    expect(rail()).toHaveAttribute('aria-valuetext', 'Detail');
    expect(screen.getByText('Works in Blender')).toBeInTheDocument();
    key('ArrowLeft');
    expect(document.activeElement).toHaveTextContent('Blender');
    key('Escape');
    expect(rail()).toHaveAttribute('aria-valuetext', 'Overview');
    key('Escape');
    expect(useChuteStore.getState().expandedPanel).toBe('none');
  });

  it('left from the top goes back to the sentences', () => {
    open('skills');
    bar().focus();
    key('ArrowLeft');
    expect(useChuteStore.getState().expandedPanel).toBe('home');
  });

  it('leaves the keys alone in a field and while the bar has text', () => {
    open('known');
    fireEvent.click(screen.getByRole('button', { name: /Add something/ }));
    const field = screen.getByLabelText('Something to remember');
    field.focus();
    key('ArrowLeft');
    expect(field).toBeInTheDocument();
    set({ expandedPanel: 'skills' });
    type('x');
    bar().focus();
    key('ArrowLeft');
    expect(useChuteStore.getState().expandedPanel).toBe('skills');
  });

  it('stops a running task first', () => {
    const interrupt = vi.fn(async () => undefined);
    open('skills');
    set({ status: 'thinking', interrupt });
    key('Escape', document.body);
    expect(interrupt).toHaveBeenCalled();
    expect(useChuteStore.getState().expandedPanel).toBe('skills');
  });
});

describe('a message about a change', () => {
  it('goes away as soon as you go on', () => {
    open('home');
    type('captions off');
    fireEvent.submit(bar().closest('form')!);
    return screen.findByText('Captions are off.').then(() => {
      fireEvent.click(screen.getByRole('button', { name: /^Skills/ }));
      expect(screen.queryByText('Captions are off.')).toBeNull();
    });
  });

  it('opening the panel leaves the cursor in the bar, so the arrows work at once', () => {
    render(<HudApp />);
    const menu = screen.getByRole('button', { name: /Open what Chute can do/ });
    menu.focus();
    fireEvent.click(menu);
    expect(document.activeElement).toBe(bar());
  });
});

describe('with the parachute', () => {
  it('drags to any height and stays where it was next time', () => {
    open('skills');
    fireEvent.change(rail(), { target: { value: '0' } });
    expect(rail()).toHaveAttribute('aria-valuetext', 'Detail');
    fireEvent.change(rail(), { target: { value: '1' } });
    expect(rail()).toHaveAttribute('aria-valuetext', 'List');
    set({ expandedPanel: 'known' });
    set({ expandedPanel: 'skills' });
    expect(rail()).toHaveAttribute('aria-valuetext', 'List');
  });
});

describe('by typing', () => {
  it('filters, jumps on one match, stays there while typing on, and comes back', () => {
    open('skills');
    type('e');
    expect(rail()).toHaveAttribute('aria-valuetext', 'Overview');
    type('exc');
    expect(screen.getByText('Works in Excel')).toBeInTheDocument();
    type('excel');
    expect(screen.getByText('Works in Excel')).toBeInTheDocument();
    type('');
    expect(rail()).toHaveAttribute('aria-valuetext', 'Overview');
  });

  it('Enter opens the match, and a task stays a task', () => {
    const sendCommand = vi.fn(async () => undefined);
    open('skills');
    set({ sendCommand });
    type('blen');
    fireEvent.submit(bar().closest('form')!);
    expect(bar()).toHaveValue('');
    expect(screen.getByText('Works in Blender')).toBeInTheDocument();
    expect(sendCommand).not.toHaveBeenCalled();
    type('open skills folder in Explorer');
    expect(screen.getByText('Enter: start this task')).toBeInTheDocument();
    fireEvent.submit(bar().closest('form')!);
    expect(sendCommand).toHaveBeenCalledWith('open skills folder in Explorer');
  });

  it('Shift+Enter always starts a task', () => {
    const sendCommand = vi.fn(async () => undefined);
    open('skills');
    set({ sendCommand });
    type('excel');
    fireEvent.keyDown(bar(), { key: 'Enter', shiftKey: true });
    expect(sendCommand).toHaveBeenCalledWith('excel');
  });
});

describe('long text', () => {
  it('opens short with its headings; everything is one step down', () => {
    open('skills');
    set({ heights: { skills: ['creative', 'Photoshop'] } });
    expect(screen.getByText('Start with the brush.')).toBeInTheDocument();
    expect(screen.getByText('Export')).toBeInTheDocument();
    expect(screen.queryByText(/The very last words/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /All of the text/ }));
    expect(screen.getByText(/The very last words/)).toHaveTextContent(LONG.replace(/\s+/g, ' '));
  });
});

describe('what Chute did', () => {
  const session = (id: string, title: string): SessionRecord => ({ id, title, mode: 'hybrid', provider: 'gemini-live', createdAt: 0, updatedAt: 0 });
  const action = (id: string, status: string, error?: string) => ({ id, interactionId: 'i', type: 'click', payload: { type: 'click', x: 1, y: 1, label: `Button ${id}` }, status, durationMs: 40, error, createdAt: 0 });
  const details = { s1: { interactions: [{ id: 'i', sessionId: 's1', role: 'assistant', content: 'It is sent.', modeUsed: 'hybrid', latencyMs: 1, createdAt: 0 }], actions: [action('a', 'executed'), action('b', 'failed', 'Not found')] } };

  it('shows result, steps and evidence, and can run it again', () => {
    const sendCommand = vi.fn(async () => undefined);
    open('did');
    set({ sendCommand, sessions: [session('s1', 'Reply to Noor'), session('s2', 'Other')], sessionDetails: details as never });
    fireEvent.click(screen.getByRole('button', { name: /Reply to Noor/ }));
    expect(screen.getByText('It is sent.')).toBeInTheDocument();
    expect(stops()).toEqual(['Click “Button a”', 'Click “Button b”']);
    fireEvent.click(screen.getByRole('button', { name: /Button b/ }));
    expect(within(document.querySelector('.descent-body') as HTMLElement).getByText(/Not found/)).toBeInTheDocument();
    key('ArrowLeft');
    fireEvent.click(screen.getByRole('button', { name: 'Run again' }));
    expect(sendCommand).toHaveBeenCalledWith('Reply to Noor', expect.anything());
  });

  it('opens at the failed step after a failure', async () => {
    (window as unknown as { chute: unknown }).chute = {
      sendCommand: async () => ({ sessionId: 's1', status: 'error', summary: 'Failed', actionsCount: 2, ttfaMs: 1, totalMs: 1 }),
      getMetricsSummary: async () => [], listSessions: async () => [session('s1', 'Reply')], listInteractions: async () => details.s1.interactions, listActionsForSession: async () => details.s1.actions,
    };
    await act(() => useChuteStore.getState().sendCommand('Reply'));
    expect(useChuteStore.getState().heights.did).toEqual(['s1', 'b']);
  });
});
