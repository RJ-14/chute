import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { DryRunDriver } from '../src/main/os/dryrun';
import { ChuteOrb, ORB_STYLES, resolveOrbState } from '../src/renderer/components/ChuteOrb';
import { QuestionCard } from '../src/renderer/components/QuestionCard';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import { AgentQuestion, SessionStreamEvent } from '../src/shared/types';

describe('New Providers, Nerd Stats, Animated Orb & Interactive Questions', () => {
  it('registers all 6 new providers with valid https Get Key URLs', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    const registry = new AIProviderRegistry(vault, store);
    const providers = registry.listProviders();

    const expected = ['cerebras', 'sambanova', 'fireworks', 'hyperbolic', 'novita', 'deepinfra'];
    for (const id of expected) {
      const p = providers.find((x) => x.id === id);
      expect(p, `missing provider ${id}`).toBeDefined();
      expect(p?.apiKeyUrl).toMatch(/^https:\/\//);
    }
  });

  it('records token usage, latency, and reasoning trace into Nerd Stats', async () => {
    const store = new LocalStore(null);
    await store.init();

    store.recordRunTelemetry({
      sessionId: 'sess-1',
      prompt: 'Check analytics for omnisyncfi.nl',
      mode: 'hybrid',
      providerId: 'cerebras',
      model: 'llama-3.3-70b',
      ttfaMs: 140,
      totalMs: 620,
      promptTokens: 420,
      completionTokens: 180,
      totalTokens: 600,
      tokensEstimated: false,
      tokensPerSec: 290.3,
      stepsCount: 2,
      actionsCount: 3,
      verified: true,
      failoverUsed: false,
      reasoningTrace: [
        {
          step: 1,
          summary: 'Focusing Chrome window',
          modelLabel: 'Cerebras Llama 3.3 70B',
          latencyMs: 140,
          promptTokens: 210,
          completionTokens: 90,
          actions: [{ type: 'focus_window', status: 'executed', durationMs: 35 }],
        },
      ],
    });

    const stats = store.getNerdStats(10);
    expect(stats.totalRuns).toBe(1);
    expect(stats.totalPromptTokens).toBe(420);
    expect(stats.totalCompletionTokens).toBe(180);
    expect(stats.totalTokens).toBe(600);
    expect(stats.avgTtfaMs).toBe(140);
    expect(stats.verifiedRate).toBe(100);
    expect(stats.byProvider[0].providerId).toBe('cerebras');
    expect(stats.recentRuns[0].reasoningTrace[0].summary).toBe('Focusing Chrome window');
  });

  it('pauses orchestrator on ask_user and resumes when user answers', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const vault = new SecretVault(null);
    const providers = new AIProviderRegistry(vault, store);

    let callNum = 0;
    vi.spyOn(providers, 'planWithFailover').mockImplementation(async () => {
      callNum++;
      if (callNum === 1) {
        return {
          summary: 'Need confirmation before deleting draft',
          actions: [
            {
              type: 'ask_user',
              question: 'Delete the draft email?',
              kind: 'confirm',
              suggestions: ['Yes, delete it', 'No, keep it'],
            },
          ],
          done: false,
          tokensEst: 40,
          promptTokens: 100,
          completionTokens: 40,
          usedProviderId: 'cerebras',
          usedModel: 'llama-3.3-70b',
          usedModelLabel: 'Cerebras',
          failoverUsed: false,
          attempts: [],
        };
      }
      return {
        summary: 'Draft deleted per user confirmation',
        answer: 'Done — draft deleted.',
        actions: [],
        done: true,
        tokensEst: 25,
        promptTokens: 120,
        completionTokens: 25,
        usedProviderId: 'cerebras',
        usedModel: 'llama-3.3-70b',
        usedModelLabel: 'Cerebras',
        failoverUsed: false,
        attempts: [],
      };
    });

    const events: SessionStreamEvent[] = [];
    const orch = new SessionOrchestrator(store, new DryRunDriver(), providers, {
      onSessionEvent: (ev) => {
        events.push(ev);
        if (ev.pendingQuestion) {
          setTimeout(() => {
            orch.answerQuestion(ev.pendingQuestion!.id, 'Yes, delete it');
          }, 15);
        }
      },
    });

    const res = await orch.runCommand({ prompt: 'Clean up draft', dryRun: false });
    expect(res.status).toBe('completed');
    expect(res.answerText).toContain('draft deleted');
    expect(events.some((e) => e.status === 'question' && e.pendingQuestion?.question === 'Delete the draft email?')).toBe(true);
    expect(callNum).toBe(2);
  });

  it('renders ChuteOrb in distinct visual states and QuestionCard supports Y/N hotkeys', async () => {
    expect(resolveOrbState('idle', false, false)).toBe('idle');
    expect(resolveOrbState('idle', true, false)).toBe('listening');
    expect(resolveOrbState('thinking', false, false)).toBe('thinking');
    expect(resolveOrbState('acting', false, false)).toBe('acting');
    expect(resolveOrbState('thinking', false, true)).toBe('question');

    const { rerender } = render(<ChuteOrb status="thinking" style="chute-pilot" />);
    expect(screen.getByRole('button', { name: /Thinking/i })).toBeInTheDocument();

    // At rest nothing keeps moving; while it works it does.
    expect(screen.getByRole('button')).not.toHaveAttribute('data-rest');
    rerender(<ChuteOrb status="idle" style="chute-pilot" />);
    expect(screen.getByRole('button')).toHaveAttribute('data-rest');

    expect(ORB_STYLES.length).toBe(8);
    for (const style of ORB_STYLES) {
      rerender(<ChuteOrb status="acting" style={style.id} />);
      expect(screen.getByRole('button', { name: /Working/i })).toBeInTheDocument();
    }

    rerender(<ChuteOrb status="question" style="cyber-cat" hasQuestion />);
    expect(screen.getByRole('button', { name: /Needs Input/i })).toBeInTheDocument();

    const onAnswer = vi.fn(async () => {});
    const q: AgentQuestion = {
      id: 'q-1',
      sessionId: 's-1',
      question: 'Proceed with sending?',
      kind: 'confirm',
      suggestions: ['Yes, proceed', 'No, cancel'],
      createdAt: Date.now(),
    };
    render(<QuestionCard question={q} onAnswer={onAnswer} />);
    expect(screen.getByText('Proceed with sending?')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'y' });
    expect(onAnswer).toHaveBeenCalledWith('q-1', 'Yes, proceed');
  });

  it('auto-morphs to Orb mode on command and expands back to Full HUD on error', () => {
    useChuteStore.setState((s) => ({
      settings: { ...s.settings, hudLevel: 'edge-pill', autoOrbMode: true },
    }));

    // Normal completion stays in Orb mode
    useChuteStore.getState().applyStreamEvent({
      sessionId: 's-1',
      mode: 'hybrid',
      status: 'idle',
      message: 'Done',
      timestamp: Date.now(),
    });
    expect(useChuteStore.getState().settings.hudLevel).toBe('edge-pill');

    // Error event automatically expands back to Full HUD
    useChuteStore.getState().applyStreamEvent({
      sessionId: 's-1',
      mode: 'hybrid',
      status: 'error',
      message: 'Upstream provider failed',
      timestamp: Date.now(),
    });
    expect(useChuteStore.getState().settings.hudLevel).toBe('full');
  });
});
