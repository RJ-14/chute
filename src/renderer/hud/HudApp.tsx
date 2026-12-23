import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Square,
  Settings,
  History,
  ScanEye,
  Eraser,
  Gauge,
  Minimize2,
  Maximize2,
  PanelRightClose,
  ChevronDown,
  Play,
  CornerDownLeft,
  Navigation,
  Trash2,
  Activity,
  VolumeX,
} from 'lucide-react';
import { useChuteStore } from '../store/useChuteStore';
import { ModeSelector } from '../components/ModeSelector';
import { SettingsDrawer } from '../components/SettingsDrawer';
import { ChuteLogo } from '../components/ChuteLogo';
import { ChuteOrb } from '../components/ChuteOrb';
import { QuestionCard } from '../components/QuestionCard';
import { NerdStatsPanel } from '../components/NerdStatsPanel';
import {
  AudioClipRecorder,
  playVoiceChime,
  VoiceBargeInMonitor,
} from '../audio/voicePipeline';
import { stopSpeechPlayback } from '../audio/ttsPlayer';

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

export const HudApp: React.FC = () => {
  const {
    settings,
    metrics,
    nerdStats,
    capabilities,
    pendingQuestion,
    sessions,
    sessionDetails,
    status,
    statusMessage,
    lastUsedModelLabel,
    lastFailoverUsed,
    lastTtfaMs,
    recentActions,
    a11ySnapshot,
    expandedPanel,
    isListeningVoice,
    isSpeaking,
    updateState,
    stopSpeaking,
    hydrate,
    setMode,
    setHudLevel,
    updateSettings,
    sendCommand,
    steerSession,
    answerQuestion,
    refreshNerdStats,
    loadSessionDetails,
    deleteSession,
    interrupt,
    clearOverlay,
    inspectA11y,
    setExpandedPanel,
    setListeningVoice,
    applyStreamEvent,
    applyLocalModelProgress,
    applyUpdateStatus,
    applySettings,
    installUpdateNow,
  } = useChuteStore();

  const [input, setInput] = useState('');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<AudioClipRecorder | null>(null);
  const bargeInRef = useRef<VoiceBargeInMonitor | null>(null);
  const wasSpeakingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    hydrate();
    const unsubSession = window.chute?.onSessionEvent((ev) => applyStreamEvent(ev));
    const unsubProgress = window.chute?.onLocalModelProgress((p) => applyLocalModelProgress(p));
    const unsubUpdater = window.chute?.onUpdateStatus?.((u) => applyUpdateStatus(u));
    const unsubSettings = window.chute?.onSettingsUpdated?.((s) => applySettings(s));
    return () => {
      unsubSession?.();
      unsubProgress?.();
      unsubUpdater?.();
      unsubSettings?.();
    };
  }, [hydrate, applyStreamEvent, applyLocalModelProgress, applyUpdateStatus, applySettings]);

  // Dynamically size the Electron HUD window to fit exact rendered content height
  useEffect(() => {
    if (settings.hudLevel === 'edge-pill') {
      window.chute?.resizeHud(pendingQuestion ? 320 : 104);
      return;
    }
    const el = containerRef.current;
    if (!el || !window.chute) return;
    let lastHeight = 0;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const syncHeight = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const nextHeight = Math.ceil(el.getBoundingClientRect().height) + 8;
        if (nextHeight > 0 && Math.abs(nextHeight - lastHeight) > 6) {
          lastHeight = nextHeight;
          window.chute?.resizeHud(nextHeight);
        }
      }, 90);
    };
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }, [expandedPanel, settings.hudLevel, pendingQuestion]);

  // Local Escape key triggers instant barge-in interrupt
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (status === 'thinking' || status === 'acting' || isListeningVoice)) {
        interrupt();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [status, isListeningVoice, interrupt]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const prompt = input;
    setInput('');
    if (status === 'thinking' || status === 'acting') {
      await steerSession(prompt, false);
      return;
    }
    await sendCommand(prompt);
  };

  const startVoiceListening = () => {
    if (isListeningVoice) return;
    if (settings.voiceChimesEnabled) playVoiceChime('listen');

    const sttEngine = settings.voiceSttEngine ?? 'browser-webspeech';
    if (sttEngine !== 'browser-webspeech') {
      const recorder = new AudioClipRecorder();
      recorderRef.current = recorder;
      setListeningVoice(true);
      void recorder
        .recordAndTranscribe({
          engine: sttEngine,
          language: settings.voiceLanguage ?? 'en-US',
          silenceMs: settings.voiceSilenceMs ?? 1300,
          vadThreshold: Math.max(0.02, (settings.voiceVadSensitivity ?? 0.045) * 0.8),
          onStopped: () => setListeningVoice(false),
        })
        .then((res) => {
          recorderRef.current = null;
          setListeningVoice(false);
          if (res.ok && res.text.trim()) {
            setInput('');
            void sendCommand(res.text.trim());
          }
        })
        .catch(() => {
          recorderRef.current = null;
          setListeningVoice(false);
        });
      return;
    }

    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setInput('Click Search');
      inputRef.current?.focus();
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = settings.voiceLanguage || 'en-US';
    rec.onresult = (ev) => {
      let transcript = '';
      let isFinal = false;
      for (let i = 0; i < ev.results.length; i++) {
        transcript += ev.results[i][0].transcript;
        if (ev.results[i].isFinal) isFinal = true;
      }
      setInput(transcript);
      if (isFinal && transcript.trim()) {
        setListeningVoice(false);
        setInput('');
        void sendCommand(transcript.trim());
      }
    };
    rec.onend = () => setListeningVoice(false);
    rec.onerror = () => setListeningVoice(false);
    recognitionRef.current = rec;
    setListeningVoice(true);
    rec.start();
  };

  const toggleVoice = () => {
    if (isListeningVoice) {
      recognitionRef.current?.stop();
      recorderRef.current?.stop();
      setListeningVoice(false);
      return;
    }

    // Barge-in: starting voice immediately interrupts any running action or speech
    if (status === 'thinking' || status === 'acting' || isSpeaking) {
      stopSpeechPlayback();
      interrupt();
      if (settings.voiceChimesEnabled) playVoiceChime('barge-in');
    }

    startVoiceListening();
  };

  // Live microphone VAD barge-in while Chute is speaking or actively running
  useEffect(() => {
    const active = status === 'thinking' || status === 'acting' || isSpeaking;
    if (!settings.voiceBargeIn || !active || isListeningVoice) {
      bargeInRef.current?.stop();
      return;
    }
    if (!bargeInRef.current) {
      bargeInRef.current = new VoiceBargeInMonitor();
    }
    void bargeInRef.current.start({
      threshold: settings.voiceVadSensitivity ?? 0.045,
      onBargeIn: () => {
        bargeInRef.current?.stop();
        stopSpeechPlayback();
        interrupt();
        if (settings.voiceChimesEnabled) playVoiceChime('barge-in');
        startVoiceListening();
      },
    });
    return () => {
      bargeInRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.voiceBargeIn, settings.voiceVadSensitivity, status, isSpeaking, isListeningVoice]);

  // Hands-free continuous conversation mode: auto-relisten after Chute finishes speaking
  useEffect(() => {
    if (wasSpeakingRef.current && !isSpeaking) {
      if (settings.voiceConversationMode && status === 'idle' && !isListeningVoice && !pendingQuestion) {
        const timer = setTimeout(() => startVoiceListening(), 280);
        wasSpeakingRef.current = isSpeaking;
        return () => clearTimeout(timer);
      }
    }
    wasSpeakingRef.current = isSpeaking;
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSpeaking, settings.voiceConversationMode, status, isListeningVoice, pendingQuestion]);

  // Cleanup audio pipelines on unmount
  useEffect(() => {
    return () => {
      bargeInRef.current?.stop();
      recorderRef.current?.stop();
      recognitionRef.current?.stop();
    };
  }, []);

  const isBusy = status === 'thinking' || status === 'acting';

  // Level 3: Minimized Animated Orb in Top-Right Corner (+ Fade-In Question Card when Chute asks)
  if (settings.hudLevel === 'edge-pill') {
    return (
      <div className="w-full h-screen flex flex-col items-end justify-start p-2 gap-2">
        <ChuteOrb
          status={status}
          style={settings.orbStyle || 'chute-pilot'}
          isListeningVoice={isListeningVoice}
          hasQuestion={Boolean(pendingQuestion)}
          dryRun={settings.dryRun}
          onClick={() => setHudLevel('full')}
        />
        {pendingQuestion && (
          <QuestionCard question={pendingQuestion} onAnswer={answerQuestion} compact />
        )}
      </div>
    );
  }

  // Level 2: Ultra-slim minimalist collapsed command bar
  if (settings.hudLevel === 'compact') {
    return (
      <div ref={containerRef} className="p-1.5 w-full chute-hud-enter">
        <form
          onSubmit={handleSubmit}
          className="drag-region rounded-2xl bg-slate-950/95 backdrop-blur-xl border border-slate-700/80 shadow-[0_14px_40px_rgba(0,0,0,0.6)] px-2.5 py-2 flex items-center gap-2"
        >
          <ChuteLogo className="w-6 h-6 shrink-0 drop-shadow-[0_0_8px_rgba(56,189,248,0.35)]" />
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={isListeningVoice ? 'Stop voice input' : 'Start voice input'}
            className={`no-drag p-1.5 rounded-xl border transition-all ${
              isListeningVoice
                ? 'bg-rose-500/25 border-rose-400 text-rose-300 animate-pulse'
                : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-sky-300'
            }`}
          >
            {isListeningVoice ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Chute anything..."
            className="no-drag flex-1 bg-slate-900/90 border border-slate-700/80 rounded-xl px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          {isBusy ? (
            <button
              type="button"
              onClick={() => interrupt()}
              className="no-drag px-2.5 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-semibold"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              className="no-drag p-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950"
              aria-label="Send command"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Expand to Full HUD"
            onClick={() => setHudLevel('full')}
            className="no-drag p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Minimize to Animated Orb"
            onClick={() => setHudLevel('edge-pill')}
            className="no-drag p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        </form>
        {pendingQuestion && (
          <QuestionCard question={pendingQuestion} onAnswer={answerQuestion} />
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="p-2 w-full flex flex-col justify-start chute-hud-enter">
      <div className="rounded-2xl overflow-hidden bg-slate-950/95 backdrop-blur-2xl border border-white/10 ring-1 ring-sky-500/10 shadow-[0_22px_60px_rgba(0,0,0,0.72)] px-3.5 py-2.5 flex flex-col">
        {/* Top Bar: Drag Handle + Brand + Mode Selector + Action Icons */}
        <div className="drag-region flex items-center justify-between gap-2 pb-2 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <ChuteLogo className="w-6 h-6 shrink-0 drop-shadow-[0_0_10px_rgba(56,189,248,0.4)]" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-bold tracking-[0.12em] text-slate-50 whitespace-nowrap">CHUTE</span>
              <span className="text-[9px] font-mono text-slate-500 whitespace-nowrap">v0.5</span>
            </div>
            <button
              type="button"
              onClick={() => updateSettings({ dryRun: !settings.dryRun })}
              title={
                settings.dryRun
                  ? 'Dry-Run Preview: actions are simulated only. Click to enable Live OS Control.'
                  : 'Live OS Control active: Chute will control windows, mouse, and keyboard. Click for Dry-Run.'
              }
              className={`no-drag text-[10px] font-mono px-1.5 py-0.5 rounded border whitespace-nowrap transition-colors ${
                settings.dryRun
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/40'
              }`}
            >
              {settings.dryRun ? 'DRY-RUN' : 'LIVE'}
            </button>
            {updateState?.status === 'downloaded' && (
              <button
                type="button"
                onClick={() => installUpdateNow()}
                title={`Restart to install Chute v${updateState.availableVersion || 'next'}`}
                className="no-drag text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-400/40 whitespace-nowrap"
              >
                Update v{updateState.availableVersion}
              </button>
            )}
          </div>

          <ModeSelector
            activeMode={settings.activeMode}
            metrics={metrics}
            onSelect={(m) => setMode(m)}
          />

          <div className="no-drag flex items-center gap-1">
            {isSpeaking && (
              <button
                type="button"
                title="Stop Speaking (Barge-In)"
                onClick={() => stopSpeaking()}
                className="p-1.5 rounded-lg bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 transition-colors"
              >
                <VolumeX className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              title="Inspect Live OS Accessibility Tree"
              onClick={() => {
                setExpandedPanel('inspector');
                inspectA11y();
              }}
              className={`p-1.5 rounded-lg transition-colors ${
                expandedPanel === 'inspector'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              }`}
            >
              <ScanEye className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Clear Screen Annotations"
              onClick={() => clearOverlay()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Nerd Stats (Tokens, Latency & Reasoning Traces)"
              onClick={() => {
                setExpandedPanel('stats');
                refreshNerdStats();
              }}
              className={`p-1.5 rounded-lg transition-colors ${
                expandedPanel === 'stats'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Session History"
              onClick={() => setExpandedPanel('history')}
              className={`p-1.5 rounded-lg transition-colors ${
                expandedPanel === 'history'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Settings & Telemetry"
              onClick={() => setExpandedPanel('settings')}
              className={`p-1.5 rounded-lg transition-colors ${
                expandedPanel === 'settings'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
            <span className="w-px h-4 bg-slate-800 mx-0.5" />
            <button
              type="button"
              title="Collapse to Compact Bar"
              onClick={() => setHudLevel('compact')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Minimize to Animated Orb"
              onClick={() => setHudLevel('edge-pill')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Main Command Input Row */}
        <form onSubmit={handleSubmit} className="no-drag flex items-center gap-2">
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={isListeningVoice ? 'Stop voice input' : 'Start voice input'}
            className={`p-2.5 rounded-xl border transition-all ${
              isListeningVoice
                ? 'bg-rose-500/25 border-rose-400 text-rose-300 animate-pulse shadow-[0_0_16px_rgba(244,63,94,0.35)]'
                : 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:border-sky-400/60 hover:text-sky-300 hover:bg-slate-800/80'
            }`}
          >
            {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isBusy
                ? 'Type live steering note (Enter = steer smoothly, Pivot = interrupt step)...'
                : 'Ask anything or tell Chute what to do... (Esc to stop anytime)'
            }
            className={`flex-1 bg-slate-900/90 border rounded-xl px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 transition-all ${
              isBusy
                ? 'border-amber-400/60 focus:border-amber-400 focus:ring-amber-500/20'
                : 'border-slate-700/80 focus:border-sky-400 focus:ring-sky-500/20'
            }`}
          />

          {isBusy ? (
            <div className="flex items-center gap-1.5">
              {input.trim() && (
                <>
                  <button
                    type="submit"
                    title="Queue steering for next cycle without interrupting current step"
                    className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition-all"
                  >
                    <Navigation className="w-3 h-3" />
                    Steer
                  </button>
                  <button
                    type="button"
                    title="Interrupt current step immediately and pivot to this steering"
                    onClick={() => {
                      const note = input;
                      setInput('');
                      void steerSession(note, true);
                    }}
                    className="px-2.5 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold transition-all"
                  >
                    Pivot
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => interrupt()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold shadow-[0_0_18px_rgba(244,63,94,0.35)] transition-all"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </button>
            </div>
          ) : (
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-400 to-cyan-400 hover:from-sky-300 hover:to-cyan-300 text-slate-950 text-xs font-bold shadow-[0_0_18px_rgba(56,189,248,0.28)] transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              Go
            </button>
          )}
        </form>

        {/* Live Status & Action Ticker */}
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-2 truncate">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                status === 'acting' || status === 'thinking'
                  ? 'bg-sky-400 animate-ping'
                  : status === 'error'
                    ? 'bg-rose-400'
                    : status === 'interrupted'
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
              }`}
            />
            <span className="truncate text-slate-300">{statusMessage}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0 font-mono text-[10px]">
            {lastUsedModelLabel && (
              <span
                title={lastFailoverUsed ? 'Answered via automatic failover' : 'Answered by primary model'}
                className={`px-1.5 py-0.5 rounded border max-w-[165px] truncate ${
                  lastFailoverUsed
                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                    : 'bg-slate-900 border-slate-800 text-slate-300'
                }`}
              >
                {lastFailoverUsed ? '↪ ' : ''}
                {lastUsedModelLabel}
              </span>
            )}
            {recentActions.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-sky-300">
                {recentActions.length} action{recentActions.length === 1 ? '' : 's'}
              </span>
            )}
            {lastTtfaMs !== null && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-emerald-300">
                <Gauge className="w-3 h-3" />
                TTFA {lastTtfaMs}ms
              </span>
            )}
          </div>
        </div>

        {/* Detailed Verbosity Action Trace Strip */}
        {settings.verbosity === 'detailed' && recentActions.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[10px]">
            {recentActions.slice(-5).map((a) => (
              <span
                key={a.id}
                className="px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-800 text-slate-300"
              >
                {a.action.type} ({a.status} · {a.durationMs}ms)
              </span>
            ))}
          </div>
        )}

        {/* Expandable Drawers */}
        {expandedPanel === 'settings' && <SettingsDrawer />}

        {expandedPanel === 'history' && (
          <div className="no-drag mt-2.5 border-t border-slate-800/80 pt-3 max-h-[400px] overflow-y-auto space-y-2 text-xs pr-1">
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-slate-200">Full Session History ({sessions.length})</span>
              <span className="text-[10px] text-slate-500">Expand any session for full trace · Rerun or Edit</span>
            </div>
            {sessions.length === 0 ? (
              <div className="text-slate-500 py-4 text-center">No sessions recorded yet.</div>
            ) : (
              sessions.map((s) => {
                const fullQuery = s.fullPrompt || s.title;
                const isExpanded = expandedSessionId === s.id;
                const details = sessionDetails[s.id];
                return (
                  <div
                    key={s.id}
                    className="bg-slate-900/75 hover:bg-slate-900 px-3 py-2 rounded-xl border border-slate-800 space-y-1.5 transition-colors"
                  >
                    <p className="text-slate-100 leading-snug break-words whitespace-pre-wrap">
                      {fullQuery}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                        <span className="text-sky-300">{s.mode}</span>
                        <span>·</span>
                        <span>{s.provider}</span>
                        <span>·</span>
                        <span>{new Date(s.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (isExpanded) {
                              setExpandedSessionId(null);
                            } else {
                              setExpandedSessionId(s.id);
                              void loadSessionDetails(s.id);
                            }
                          }}
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px]"
                        >
                          <ChevronDown className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                          Trace
                        </button>
                        <button
                          type="button"
                          title="Load full query into input box"
                          onClick={() => {
                            setInput(fullQuery);
                            setExpandedPanel('none');
                            setTimeout(() => inputRef.current?.focus(), 40);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium transition-colors"
                        >
                          <CornerDownLeft className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          title="Rerun this full query now"
                          onClick={() => {
                            setExpandedPanel('none');
                            sendCommand(fullQuery);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[10px] font-semibold transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Rerun
                        </button>
                        <button
                          type="button"
                          title="Delete session"
                          onClick={() => deleteSession(s.id)}
                          className="p-1 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && details && (
                      <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-1.5 text-[11px]">
                        {details.interactions.map((ix) => (
                          <div key={ix.id} className="bg-slate-950/70 rounded-lg px-2.5 py-1.5 border border-slate-800/60">
                            <span className="font-mono text-[9px] uppercase text-sky-400 mr-1.5">{ix.role}</span>
                            <span className="text-slate-200">{ix.content}</span>
                            {ix.latencyMs > 0 && (
                              <span className="font-mono text-[9px] text-slate-500 ml-1.5">({ix.latencyMs}ms)</span>
                            )}
                          </div>
                        ))}
                        {details.actions.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {details.actions.map((act) => (
                              <span
                                key={act.id}
                                className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-emerald-300"
                              >
                                {act.type} · {act.status} ({act.durationMs}ms)
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {expandedPanel === 'inspector' && (
          <div className="no-drag mt-2.5 border-t border-slate-800/80 pt-3 max-h-[340px] overflow-y-auto space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                Live OS Accessibility Tree ({a11ySnapshot?.windowTitle || 'Scanning...'})
              </span>
              <button
                type="button"
                onClick={() => inspectA11y()}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
              >
                Refresh
              </button>
            </div>
            {a11ySnapshot?.nodes.length ? (
              <div className="grid grid-cols-2 gap-1.5">
                {a11ySnapshot.nodes.slice(0, 24).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => sendCommand(`highlight ${n.name}`)}
                    className="text-left bg-slate-900/70 hover:bg-slate-800/90 px-2.5 py-1.5 rounded-lg border border-slate-800 truncate"
                  >
                    <span className="text-emerald-300 font-mono text-[10px] mr-1.5">{n.role}</span>
                    <span className="text-slate-200">{n.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-slate-500 py-4 text-center">
                No accessible nodes returned for the current foreground window.
              </div>
            )}
          </div>
        )}

        {expandedPanel === 'stats' && (
          <div className="no-drag mt-2.5 border-t border-slate-800/80 pt-3 max-h-[420px] overflow-y-auto pr-1">
            <NerdStatsPanel
              nerdStats={nerdStats}
              metrics={metrics}
              capabilities={capabilities}
              onRefresh={refreshNerdStats}
            />
          </div>
        )}

        {pendingQuestion && (
          <QuestionCard question={pendingQuestion} onAnswer={answerQuestion} />
        )}
      </div>
    </div>
  );
};
