import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readApproval } from '../src/shared/approval';
import { MIC_DEFAULTS } from '../src/shared/micFilters';
import { openMicrophone } from '../src/renderer/audio/microphone';
import { VoiceBargeInMonitor } from '../src/renderer/audio/voicePipeline';
import { OwnVoice } from '../src/renderer/audio/ownVoice';
import { QuestionCard } from '../src/renderer/components/QuestionCard';
import { CommandRow } from '../src/renderer/hud/CommandRow';
import { EventCard } from '../src/renderer/hud/EventCard';
import { useVoiceInput } from '../src/renderer/hud/useVoiceInput';
import { useChuteStore } from '../src/renderer/store/useChuteStore';
import * as player from '../src/renderer/audio/ttsPlayer';
import type { AgentQuestion } from '../src/shared/types';
import type { Card } from '../src/shared/automation';

const initial = useChuteStore.getState();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useChuteStore.setState(initial, true);
  delete (window as unknown as { chute?: unknown }).chute;
});

describe('Voice answering on questions, notes, and approvals', () => {
  it('shows voice answer button on QuestionCard, ApprovalCard, and EventCard questions', () => {
    const onVoice = vi.fn();
    const onAnswer = vi.fn(async () => {});

    const q: AgentQuestion = {
      id: 'q1',
      sessionId: 's1',
      createdAt: 1,
      question: 'What should I do with the file?',
      kind: 'choice',
      suggestions: ['Archive it', 'Keep it'],
    };
    const { rerender } = render(
      <QuestionCard question={q} onAnswer={onAnswer} onVoice={onVoice} listening={false} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    expect(onVoice).toHaveBeenCalledTimes(1);

    const approvalQ: AgentQuestion = {
      id: 'q2',
      sessionId: 's1',
      createdAt: 1,
      question: 'Send this email?',
      kind: 'approval',
      suggestions: [],
      approval: { risk: 'send', draft: 'Hello team', app: 'Mail' },
    };
    rerender(<QuestionCard question={approvalQ} onAnswer={onAnswer} onVoice={onVoice} listening={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    expect(onVoice).toHaveBeenCalledTimes(2);

    const eventCard: Card = {
      id: 'c1',
      kind: 'question',
      question: 'How did the meeting go?',
      dueAt: Date.now(),
      late: false,
    };
    rerender(<EventCard card={eventCard} more={0} onVoice={onVoice} listening={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Answer by voice' }));
    expect(onVoice).toHaveBeenCalledTimes(3);
  });

  it('keeps the mic button visible in CommandRow for regular questions but hides it for sign-in prompts', () => {
    const toggleVoice = vi.fn();
    const baseProps = {
      input: '',
      setInput: vi.fn(),
      inputRef: { current: null },
      toggleVoice,
      showSteps: false,
      onToggleSteps: vi.fn(),
      panelKeys: { current: {} },
      enterLabel: null,
    };

    useChuteStore.setState({
      pendingQuestion: { id: 'q1', sessionId: 's1', createdAt: 1, question: 'Which option?', kind: 'choice', suggestions: [] },
    });
    const { rerender } = render(<CommandRow {...baseProps} />);
    expect(screen.getByRole('button', { name: 'Start voice input' })).toBeInTheDocument();

    useChuteStore.setState({
      pendingQuestion: {
        id: 'q2',
        sessionId: 's1',
        createdAt: 1,
        question: 'Sign in?',
        kind: 'signin',
        suggestions: [],
        signIn: { site: 'example.com', accounts: [] } as never,
      },
    });
    rerender(<CommandRow {...baseProps} />);
    expect(screen.queryByRole('button', { name: 'Start voice input' })).not.toBeInTheDocument();
  });

  it('recognizes spoken approval and rejection button labels', () => {
    expect(readApproval('Send')).toEqual({ kind: 'approve' });
    expect(readApproval('Pay please')).toEqual({ kind: 'approve' });
    expect(readApproval('Delete')).toEqual({ kind: 'approve' });
    expect(readApproval("Don't send")).toEqual({ kind: 'cancel' });
    expect(readApproval('Keep it')).toEqual({ kind: 'cancel' });
    expect(readApproval('Not now')).toEqual({ kind: 'cancel' });
  });
});

describe('Windows barge-in resilience and hands-free question replies', () => {
  let level = 0;
  let resumed = false;
  let failOnce = false;

  class SuspendedAudioContext {
    state: AudioContextState = 'suspended';
    resume = async () => {
      resumed = true;
      this.state = 'running';
    };
    createAnalyser = () => ({
      fftSize: 0,
      getFloatTimeDomainData: (b: Float32Array) => b.fill(this.state === 'running' ? level : 0),
    });
    createMediaStreamSource = () => ({ connect: () => {} });
    close = async () => {};
  }

  class FakeRecorder {
    static isTypeSupported = () => true;
    state = 'inactive';
    ondataavailable?: (e: { data: Blob }) => void;
    onstop?: () => void;
    private timer?: ReturnType<typeof setInterval>;
    start(ms: number) {
      this.state = 'recording';
      this.timer = setInterval(() => this.ondataavailable?.({ data: new Blob(['speech']) }), ms);
    }
    stop() {
      clearInterval(this.timer);
      this.state = 'inactive';
      this.onstop?.();
    }
  }

  beforeEach(() => {
    level = 0;
    resumed = false;
    failOnce = false;
    vi.stubGlobal('AudioContext', SuspendedAudioContext);
    vi.stubGlobal('MediaRecorder', FakeRecorder);
  });

  it('falls back cleanly when getUserMedia rejects constraints and retries busy Windows devices', async () => {
    vi.useFakeTimers();
    const calls: MediaStreamConstraints[] = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: async () => [],
        getUserMedia: async (c: MediaStreamConstraints) => {
          calls.push(c);
          if (calls.length === 1) throw new DOMException('Overconstrained', 'OverconstrainedError');
          return { getTracks: () => [{ stop: () => {} }] };
        },
      },
    });

    const mic = await openMicrophone(MIC_DEFAULTS);
    expect(calls.length).toBe(2);
    expect((calls[0].audio as MediaTrackConstraints).echoCancellation).toBe(true);
    mic.close();

    // Now test VoiceBargeInMonitor resuming a suspended AudioContext after a transient NotReadableError
    failOnce = true;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: async () => [],
        getUserMedia: async () => {
          if (failOnce) {
            failOnce = false;
            throw new DOMException('Device busy', 'NotReadableError');
          }
          return { getTracks: () => [{ stop: () => {} }] };
        },
      },
    });

    const monitor = new VoiceBargeInMonitor();
    let got: unknown;
    const starting = monitor.start({
      mic: MIC_DEFAULTS,
      floor: 0.02,
      own: new OwnVoice(),
      playing: () => 0,
      onBargeIn: (h) => (got = h),
    });
    await vi.advanceTimersByTimeAsync(300);
    expect(await starting).toBe(true);
    expect(resumed).toBe(true);

    level = 0.001;
    await vi.advanceTimersByTimeAsync(500);
    level = 0.15;
    await vi.advanceTimersByTimeAsync(350);
    expect(got).toBeDefined();
    (got as { mic: { close(): void } }).mic.close();
  });

  it('auto-listens after speaking a question in conversation mode and answers EventCard questions by voice', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: async () => [],
        getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }),
      },
    });
    (window as unknown as { chute: unknown }).chute = {
      setCaption: async () => ({ ok: true }),
      transcribeAudio: async () => ({ ok: true, text: 'Archive it', providerUsed: 'x', latencyMs: 1 }),
    };
    vi.spyOn(player, 'stopSpeechPlayback').mockImplementation(() => {});
    vi.spyOn(player, 'holdSpeech').mockImplementation(() => {});
    vi.spyOn(player, 'releaseSpeech').mockImplementation(() => {});
    vi.spyOn(player, 'playingLevel').mockReturnValue(0);

    const answerQuestion = vi.fn(async () => {});
    useChuteStore.setState((s) => ({
      settings: { ...s.settings, voiceConversationMode: true, voiceBargeIn: false, voiceChimesEnabled: false },
      status: 'question',
      isSpeaking: true,
      pendingQuestion: { id: 'q-voice', sessionId: 's1', createdAt: 1, question: 'What should I do?', kind: 'choice', suggestions: ['Archive it'] },
      answerQuestion: answerQuestion as never,
    }));

    const Voice = () => (useVoiceInput(), null);
    render(<Voice />);
    // Chute finishes reading the question aloud -> auto-listens
    await act(async () => {
      useChuteStore.setState({ isSpeaking: false });
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(useChuteStore.getState().isListeningVoice).toBe(true);
    level = 0.15;
    await act(() => vi.advanceTimersByTimeAsync(500));
    level = 0;
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(answerQuestion).toHaveBeenCalledWith('q-voice', 'Archive it', { who: undefined });
  });
});
