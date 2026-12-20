import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { TTSService } from '../src/main/ai/tts';
import { DryRunDriver } from '../src/main/os/dryrun';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { OverlayApp } from '../src/renderer/overlay/OverlayApp';
import { HudApp } from '../src/renderer/hud/HudApp';
import { OverlayState } from '../src/shared/types';

describe('TTSService (Free Cloud, Free Local, System Fallback)', () => {
  it('lists free cloud, free local, offline natural, and BYOK voices and synthesizes via local Kokoro', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);

    const mockFetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
    const tts = new TTSService(store, vault, mockFetch as unknown as typeof fetch);

    const voices = tts.listVoices();
    expect(voices.some((v) => v.provider === 'edge-neural' && v.isFree)).toBe(true);
    expect(voices.some((v) => v.provider === 'local-kokoro' && v.isFree)).toBe(true);
    expect(voices.some((v) => v.provider === 'system-natural' && v.isFree)).toBe(true);

    const localRes = await tts.synthesize({
      text: 'Your page had 1,420 visits this week.',
      provider: 'local-kokoro',
      voice: 'af_heart',
    });
    expect(localRes.ok).toBe(true);
    expect(localRes.providerUsed).toBe('local-kokoro');
    expect(localRes.audioBase64).toBeTruthy();

    // Graceful fallback to system-natural when local server fails
    const offlineTts = new TTSService(
      store,
      vault,
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }) as unknown as typeof fetch,
    );
    const fb = await offlineTts.synthesize({ text: 'Hello', provider: 'local-kokoro', voice: 'af_heart' });
    expect(fb.ok).toBe(true);
    expect(fb.fallbackToSystem).toBe(true);
    expect(fb.providerUsed).toBe('system-natural');
  });
});

describe('Textual Answers & Live Captions', () => {
  it('pushes model textual answer into Live Captions overlay state', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'fake-key');
    store.updateSettings({
      activeMode: 'fast-path',
      activeProvider: 'groq-free',
      autoFailover: false,
      liveCaptionsEnabled: true,
    });

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Checked omnisyncfi.nl analytics.',
                  answer: 'omnisyncfi.nl had 1,420 visits over the last 7 days (+18%).',
                  done: true,
                  actions: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const overlayUpdates: OverlayState[] = [];
    const orchestrator = new SessionOrchestrator(
      store,
      new DryRunDriver(),
      new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch),
      { onOverlayUpdate: (s) => overlayUpdates.push(s) },
    );

    const res = await orchestrator.runCommand({
      prompt: 'How many visits did omnisyncfi.nl get this week?',
      mode: 'fast-path',
    });

    expect(res.answerText).toBe('omnisyncfi.nl had 1,420 visits over the last 7 days (+18%).');
    const lastOverlay = overlayUpdates.at(-1)!;
    expect(lastOverlay.caption?.visible).toBe(true);
    expect(lastOverlay.caption?.text).toContain('1,420 visits');
  });

  it('renders Live Captions in OverlayApp', () => {
    let pushOverlay: ((s: OverlayState) => void) | undefined;
    (window as unknown as { freefall?: Partial<Window['freefall']> }).freefall = {
      onOverlayUpdate: (cb) => {
        pushOverlay = cb;
        return () => {};
      },
    };

    render(<OverlayApp />);
    act(() => {
      pushOverlay?.({
        active: false,
        mode: 'hybrid',
        status: 'idle',
        cursor: { visible: false, x: 0, y: 0, clicking: false },
        annotations: [],
        caption: {
          id: 'cap-1',
          text: 'omnisyncfi.nl had 1,420 visits in the last 7 days.',
          subtitle: 'Gemini 2.5 Flash · 140ms',
          mode: 'hybrid',
          visible: true,
          updatedAt: Date.now(),
        },
      });
    });

    expect(screen.getByText(/1,420 visits in the last 7 days/i)).toBeInTheDocument();
    expect(screen.getByText(/Freefall Live Caption/i)).toBeInTheDocument();
    delete (window as unknown as { freefall?: unknown }).freefall;
  });
});

describe('3-Level Collapsible HUD', () => {
  it('cycles Full HUD -> Compact Bar -> Side Edge Pill -> Full HUD on click', () => {
    delete (window as unknown as { freefall?: unknown }).freefall;
    render(<HudApp />);

    // Starts in Full HUD
    expect(screen.getByText('FREEFALL')).toBeInTheDocument();

    // Collapse to Compact Bar
    fireEvent.click(screen.getByTitle('Collapse to Compact Bar'));
    expect(screen.queryByText('FREEFALL')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('Ask Freefall anything...')).toBeInTheDocument();

    // Dock to Side Screen Indicator
    fireEvent.click(screen.getByTitle('Dock to Side Indicator'));
    const pill = screen.getByRole('button', { name: 'Expand Freefall HUD' });
    expect(pill).toBeInTheDocument();

    // Click side indicator to uncollapse back to Full HUD
    fireEvent.click(pill);
    expect(screen.getByText('FREEFALL')).toBeInTheDocument();
  });
});
