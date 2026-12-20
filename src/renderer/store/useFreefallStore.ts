import { create } from 'zustand';
import {
  A11ySnapshot,
  AppSettings,
  ExecutedActionRecord,
  ExecutionModeId,
  FailoverChainEntry,
  HudDisplayLevel,
  LocalModelCatalogItem,
  LocalModelDownloadProgress,
  LocalModelRuntimeStatus,
  ModeLatencySummary,
  OSCapabilities,
  ProviderConfig,
  ProviderId,
  SessionRecord,
  SessionStatus,
  SessionStreamEvent,
  TtsProviderId,
  TtsVoiceOption,
} from '../../shared/types';
import { nextExecutionMode } from '../../shared/modes';
import { playSpeech, stopSpeechPlayback } from '../audio/ttsPlayer';

interface FreefallUIState {
  settings: AppSettings;
  providers: ProviderConfig[];
  failoverChain: FailoverChainEntry[];
  ttsVoices: TtsVoiceOption[];
  localModelStatus: LocalModelRuntimeStatus | null;
  localModelCatalog: LocalModelCatalogItem[];
  downloadProgress: Record<string, LocalModelDownloadProgress>;
  capabilities: OSCapabilities | null;
  metrics: ModeLatencySummary[];
  sessions: SessionRecord[];
  activeSessionId?: string;
  status: SessionStatus;
  statusMessage: string;
  lastAnswerText: string | null;
  lastUsedModelLabel: string | null;
  lastFailoverUsed: boolean;
  lastTtfaMs: number | null;
  lastTotalMs: number | null;
  recentActions: ExecutedActionRecord[];
  a11ySnapshot: A11ySnapshot | null;
  expandedPanel: 'none' | 'settings' | 'history' | 'inspector';
  isListeningVoice: boolean;

  hydrate: () => Promise<void>;
  setMode: (mode: ExecutionModeId) => Promise<void>;
  cycleMode: () => Promise<void>;
  setHudLevel: (level: HudDisplayLevel) => Promise<void>;
  testVoice: (provider: TtsProviderId, voice: string, rate: number) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  configureProvider: (id: ProviderId, apiKey?: string, model?: string, baseUrl?: string) => Promise<void>;
  setFailoverChain: (chain: FailoverChainEntry[]) => Promise<void>;
  resetFailoverChain: () => Promise<void>;
  refreshLocalModels: () => Promise<void>;
  downloadLocalModel: (tag: string) => Promise<void>;
  cancelLocalModelDownload: (tag: string) => Promise<void>;
  deleteLocalModel: (tag: string) => Promise<void>;
  useLocalModel: (tag: string) => Promise<void>;
  applyLocalModelProgress: (progress: LocalModelDownloadProgress) => void;
  sendCommand: (prompt: string) => Promise<void>;
  interrupt: () => Promise<void>;
  clearOverlay: () => Promise<void>;
  inspectA11y: () => Promise<void>;
  setExpandedPanel: (panel: 'none' | 'settings' | 'history' | 'inspector') => void;
  setListeningVoice: (listening: boolean) => void;
  applyStreamEvent: (event: SessionStreamEvent) => void;
}

const FALLBACK_SETTINGS: AppSettings = {
  activeMode: 'hybrid',
  activeProvider: 'gemini-live',
  autoFailover: true,
  verifierEnabled: true,
  verifierProvider: 'auto',
  maxAgentSteps: 12,
  dryRun: true,
  guardrailsEnabled: true,
  voiceFeedback: true,
  liveCaptionsEnabled: true,
  hudLevel: 'full',
  ttsProvider: 'edge-neural',
  ttsVoice: 'en-US-AvaMultilingualNeural',
  ttsRate: 1.05,
  ttsLocalBaseUrl: 'http://localhost:8880/v1',
  targetFps: 2,
  globalHotkey: 'CommandOrControl+Shift+Space',
  modeCycleHotkey: 'CommandOrControl+Shift+M',
};

export const useFreefallStore = create<FreefallUIState>((set, get) => ({
  settings: FALLBACK_SETTINGS,
  providers: [
    {
      id: 'demo-instant',
      name: 'Freefall Instant (Zero-Dep Heuristic)',
      model: 'local-fast-router-v1',
      hasApiKey: true,
      isFreeTier: true,
      requiresApiKey: false,
      supportsLiveAudioVideo: true,
      supportsFastPath: true,
    },
  ],
  failoverChain: [],
  ttsVoices: [],
  localModelStatus: null,
  localModelCatalog: [],
  downloadProgress: {},
  capabilities: null,
  metrics: [],
  sessions: [],
  activeSessionId: undefined,
  status: 'idle',
  statusMessage: 'Ready at the speed of thought. Speak or type a command.',
  lastAnswerText: null,
  lastUsedModelLabel: null,
  lastFailoverUsed: false,
  lastTtfaMs: null,
  lastTotalMs: null,
  recentActions: [],
  a11ySnapshot: null,
  expandedPanel: 'none',
  isListeningVoice: false,

  hydrate: async () => {
    const api = window.freefall;
    if (!api) return;
    const [settings, providers, failoverChain, ttsVoices, localModelStatus, localModelCatalog, capabilities, metrics, sessions] =
      await Promise.all([
        api.getSettings(),
        api.listProviders(),
        api.getFailoverChain(),
        api.listTtsVoices(),
        api.getLocalModelStatus(),
        api.getLocalModelCatalog(),
        api.getOSCapabilities(),
        api.getMetricsSummary(),
        api.listSessions(15),
      ]);
    set({
      settings,
      providers,
      failoverChain,
      ttsVoices,
      localModelStatus,
      localModelCatalog,
      capabilities,
      metrics,
      sessions,
    });
  },

  setMode: async (mode) => {
    const api = window.freefall;
    if (api) {
      const updated = await api.setMode(mode);
      set({
        settings: updated,
        statusMessage: `Switched execution method to ${mode}.`,
      });
    } else {
      set((s) => ({
        settings: { ...s.settings, activeMode: mode },
        statusMessage: `Switched execution method to ${mode}.`,
      }));
    }
  },

  cycleMode: async () => {
    const api = window.freefall;
    if (api) {
      const updated = await api.cycleMode();
      set({
        settings: updated,
        statusMessage: `Cycled mode to ${updated.activeMode}.`,
      });
    } else {
      const next = nextExecutionMode(get().settings.activeMode);
      set((s) => ({
        settings: { ...s.settings, activeMode: next },
        statusMessage: `Cycled mode to ${next}.`,
      }));
    }
  },

  setHudLevel: async (level) => {
    const api = window.freefall;
    if (level !== 'full') {
      set({ expandedPanel: 'none' });
    }
    if (api?.setHudLevel) {
      const updated = await api.setHudLevel(level);
      set({ settings: updated });
    } else {
      set((s) => ({ settings: { ...s.settings, hudLevel: level } }));
    }
  },

  testVoice: async (provider, voice, rate) => {
    const sample = 'Hi! Freefall is ready at the speed of thought. Your site had 1,420 visits this week.';
    window.freefall?.setCaption(sample, `Voice Preview · ${provider}`);
    await playSpeech(sample, { provider, voice, rate });
  },

  updateSettings: async (patch) => {
    const api = window.freefall;
    if (api) {
      const updated = await api.updateSettings(patch);
      set({ settings: updated });
    } else {
      set((s) => ({ settings: { ...s.settings, ...patch } }));
    }
  },

  configureProvider: async (id, apiKey, model, baseUrl) => {
    const api = window.freefall;
    if (!api) return;
    await api.configureProvider({ id, apiKey, model, baseUrl });
    const providers = await api.listProviders();
    set({ providers, statusMessage: `Updated configuration for ${id}.` });
  },

  setFailoverChain: async (chain) => {
    const api = window.freefall;
    if (api) {
      const updated = await api.setFailoverChain(chain);
      set({ failoverChain: updated });
    } else {
      set({ failoverChain: chain.map((c, idx) => ({ ...c, competenceRank: idx + 1 })) });
    }
  },

  resetFailoverChain: async () => {
    const api = window.freefall;
    if (!api) return;
    const reset = await api.resetFailoverChain();
    set({ failoverChain: reset, statusMessage: 'Reset failover chain to default free model ladder.' });
  },

  refreshLocalModels: async () => {
    const api = window.freefall;
    if (!api) return;
    const [localModelStatus, localModelCatalog] = await Promise.all([
      api.getLocalModelStatus(),
      api.getLocalModelCatalog(),
    ]);
    set({ localModelStatus, localModelCatalog });
  },

  downloadLocalModel: async (tag) => {
    const api = window.freefall;
    if (!api) return;
    const res = await api.downloadLocalModel(tag);
    await get().refreshLocalModels();
    set({
      statusMessage: res.ok
        ? `Downloaded local model "${tag}". Click Use to activate it.`
        : res.error || `Failed to download "${tag}".`,
    });
  },

  cancelLocalModelDownload: async (tag) => {
    const api = window.freefall;
    if (!api) return;
    await api.cancelLocalModelDownload(tag);
  },

  deleteLocalModel: async (tag) => {
    const api = window.freefall;
    if (!api) return;
    const res = await api.deleteLocalModel(tag);
    await get().refreshLocalModels();
    set({
      statusMessage: res.ok ? `Removed local model "${tag}".` : res.error || `Could not delete "${tag}".`,
    });
  },

  useLocalModel: async (tag) => {
    const api = window.freefall;
    if (!api) return;
    const res = await api.useLocalModel(tag);
    const providers = await api.listProviders();
    await get().refreshLocalModels();
    set({
      settings: res.settings,
      failoverChain: res.chain,
      providers,
      statusMessage: `Activated local model "${tag}" (Ollama) and synced failover chain.`,
    });
  },

  applyLocalModelProgress: (progress) => {
    set((s) => ({
      downloadProgress: { ...s.downloadProgress, [progress.tag]: progress },
    }));
  },

  sendCommand: async (prompt) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const { settings, activeSessionId } = get();
    set({
      status: 'thinking',
      statusMessage: `Running "${trimmed}" in ${settings.activeMode} mode...`,
      recentActions: [],
    });

    const api = window.freefall;
    if (!api) {
      set({
        status: 'idle',
        statusMessage: `Preview executed "${trimmed}" in ${settings.activeMode} mode.`,
        lastTtfaMs: 18,
        lastTotalMs: 24,
      });
      return;
    }

    const res = await api.sendCommand({
      sessionId: activeSessionId,
      prompt: trimmed,
      mode: settings.activeMode,
      dryRun: settings.dryRun,
    });

    const [metrics, sessions] = await Promise.all([api.getMetricsSummary(), api.listSessions(15)]);
    set({
      activeSessionId: res.sessionId,
      status: res.status === 'error' ? 'error' : res.status === 'interrupted' ? 'interrupted' : 'idle',
      statusMessage: res.summary,
      lastAnswerText: res.answerText || res.summary,
      lastUsedModelLabel: res.usedModelLabel ?? null,
      lastFailoverUsed: Boolean(res.failoverUsed),
      lastTtfaMs: res.ttfaMs,
      lastTotalMs: res.totalMs,
      metrics,
      sessions,
    });

    if (settings.voiceFeedback && res.status === 'completed') {
      void playSpeech(res.answerText || res.summary, {
        provider: settings.ttsProvider,
        voice: settings.ttsVoice,
        rate: settings.ttsRate,
      });
    }
  },

  interrupt: async () => {
    stopSpeechPlayback();
    const api = window.freefall;
    if (api) {
      await api.interrupt();
    }
    set({
      status: 'interrupted',
      statusMessage: 'Interrupted immediately.',
      isListeningVoice: false,
    });
  },

  clearOverlay: async () => {
    const api = window.freefall;
    if (api) {
      await api.clearOverlay();
    }
    set({ statusMessage: 'Cleared screen annotations.' });
  },

  inspectA11y: async () => {
    const api = window.freefall;
    if (!api) return;
    const snap = await api.inspectA11yTree();
    set({
      a11ySnapshot: snap,
      statusMessage: `Captured ${snap.nodes.length} accessibility nodes in ${snap.captureDurationMs}ms.`,
    });
  },

  setExpandedPanel: (panel) => {
    const current = get().expandedPanel;
    const next = current === panel ? 'none' : panel;
    set({ expandedPanel: next });
    window.freefall?.resizeHud(next !== 'none');
  },

  setListeningVoice: (listening) => set({ isListeningVoice: listening }),

  applyStreamEvent: (event) => {
    set((state) => ({
      status: event.status,
      statusMessage: event.message ?? state.statusMessage,
      lastTtfaMs: event.ttfaMs ?? state.lastTtfaMs,
      lastTotalMs: event.totalMs ?? state.lastTotalMs,
      lastUsedModelLabel: event.usedModelLabel ?? state.lastUsedModelLabel,
      lastFailoverUsed: event.failoverUsed ?? state.lastFailoverUsed,
      settings:
        event.mode !== state.settings.activeMode
          ? { ...state.settings, activeMode: event.mode }
          : state.settings,
      recentActions: event.action
        ? [...state.recentActions.slice(-7), event.action]
        : state.recentActions,
    }));
  },
}));
