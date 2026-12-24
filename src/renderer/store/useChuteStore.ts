import { create } from 'zustand';
import {
  A11ySnapshot,
  AgentQuestion,
  AppSettings,
  ChuteMcpServerStatus,
  ChuteSkill,
  ExecutedActionRecord,
  ExecutionModeId,
  FailoverChainEntry,
  HudDisplayLevel,
  InteractionRecord,
  LocalModelCatalogItem,
  LocalModelDownloadProgress,
  LocalModelRuntimeStatus,
  McpServerConfig,
  McpServerRuntimeState,
  MemoryCategory,
  MemoryItem,
  ModeLatencySummary,
  NerdStatsSummary,
  OSCapabilities,
  ProviderConfig,
  ProviderId,
  ProviderModelOption,
  ProviderTestResult,
  SessionRecord,
  SessionStatus,
  SessionStreamEvent,
  SkillCategory,
  StoredActionRecord,
  SystemIntegrationStatus,
  TtsProviderId,
  TtsProviderMeta,
  TtsVoiceOption,
  UpdateState,
} from '../../shared/types';
import { nextExecutionMode } from '../../shared/modes';
import {
  onSpeakingStateChange,
  playSpeech,
  SpeechPlaybackOutcome,
  stopSpeechPlayback,
} from '../audio/ttsPlayer';

interface ChuteUIState {
  settings: AppSettings;
  providers: ProviderConfig[];
  failoverChain: FailoverChainEntry[];
  providerModels: Record<string, ProviderModelOption[]>;
  loadingModelsFor: ProviderId | null;
  memories: MemoryItem[];
  skills: ChuteSkill[];
  hubSkills: ChuteSkill[];
  hubLoading: boolean;
  learningApp: boolean;
  ttsVoices: TtsVoiceOption[];
  ttsProviders: TtsProviderMeta[];
  isSpeaking: boolean;
  lastTtsNotice: { ok: boolean; text: string } | null;
  localModelStatus: LocalModelRuntimeStatus | null;
  localModelCatalog: LocalModelCatalogItem[];
  downloadProgress: Record<string, LocalModelDownloadProgress>;
  capabilities: OSCapabilities | null;
  metrics: ModeLatencySummary[];
  nerdStats: NerdStatsSummary | null;
  pendingQuestion: AgentQuestion | null;
  sessions: SessionRecord[];
  sessionDetails: Record<string, { interactions: InteractionRecord[]; actions: StoredActionRecord[] }>;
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
  expandedPanel: 'none' | 'settings' | 'history' | 'inspector' | 'stats';
  isListeningVoice: boolean;
  /** What Chute has heard so far; stays up briefly after it was sent. */
  voiceTranscript: { text: string; final: boolean } | null;
  voiceLevel: number;
  voiceNotice: string | null;
  updateState: UpdateState | null;
  systemStatus: SystemIntegrationStatus | null;
  mcpServerStatus: ChuteMcpServerStatus | null;
  mcpServers: McpServerRuntimeState[];

  hydrate: () => Promise<void>;
  setMode: (mode: ExecutionModeId) => Promise<void>;
  cycleMode: () => Promise<void>;
  setHudLevel: (level: HudDisplayLevel) => Promise<void>;
  testVoice: (provider: TtsProviderId, voice: string, rate: number) => Promise<SpeechPlaybackOutcome>;
  setTtsApiKey: (provider: TtsProviderId, apiKey: string) => Promise<void>;
  stopSpeaking: () => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  configureProvider: (id: ProviderId, apiKey?: string, model?: string, baseUrl?: string) => Promise<void>;
  loadProviderModels: (providerId: ProviderId, forceRefresh?: boolean) => Promise<void>;
  testProvider: (providerId: ProviderId, model?: string) => Promise<ProviderTestResult>;
  promoteProviderToTopOfFailover: (providerId: ProviderId, model: string, label?: string) => Promise<void>;
  setFailoverChain: (chain: FailoverChainEntry[]) => Promise<void>;
  resetFailoverChain: () => Promise<void>;
  addMemory: (content: string, category: MemoryCategory, appScope?: string) => Promise<void>;
  deleteMemory: (id: string) => Promise<void>;
  toggleSkill: (id: string, enabled: boolean) => Promise<void>;
  deleteSkill: (id: string) => Promise<void>;
  learnAppSkill: (appName?: string, goalHint?: string) => Promise<void>;
  exportSkillJson: (id: string) => Promise<string>;
  importSkillJson: (jsonText: string) => Promise<void>;
  searchSkillHub: (query?: string, category?: SkillCategory | 'all') => Promise<void>;
  publishSkillToHub: (id: string) => Promise<void>;
  installHubSkill: (skill: ChuteSkill) => Promise<void>;
  loadSessionDetails: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  refreshLocalModels: () => Promise<void>;
  downloadLocalModel: (tag: string) => Promise<void>;
  cancelLocalModelDownload: (tag: string) => Promise<void>;
  deleteLocalModel: (tag: string) => Promise<void>;
  useLocalModel: (tag: string) => Promise<void>;
  applyLocalModelProgress: (progress: LocalModelDownloadProgress) => void;
  sendCommand: (prompt: string) => Promise<void>;
  steerSession: (instruction: string, interruptCurrent?: boolean) => Promise<void>;
  answerQuestion: (questionId: string, answer: string) => Promise<void>;
  refreshNerdStats: () => Promise<void>;
  interrupt: () => Promise<void>;
  clearOverlay: () => Promise<void>;
  inspectA11y: () => Promise<void>;
  setExpandedPanel: (panel: 'none' | 'settings' | 'history' | 'inspector' | 'stats') => void;
  setListeningVoice: (listening: boolean) => void;
  setVoice: (patch: Partial<Pick<ChuteUIState, 'voiceTranscript' | 'voiceLevel' | 'voiceNotice'>>) => void;
  applyStreamEvent: (event: SessionStreamEvent) => void;
  applyUpdateStatus: (state: UpdateState) => void;
  applySettings: (settings: AppSettings) => void;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdateNow: () => Promise<void>;
  refreshSystemStatus: () => Promise<void>;
  setLaunchAtStartup: (enabled: boolean) => Promise<void>;
  installSystemShortcuts: () => Promise<void>;
  refreshMcp: () => Promise<void>;
  configureMcpServer: (req: { enabled?: boolean; port?: number }) => Promise<void>;
  addMcpServer: (req: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  deleteMcpServer: (id: string) => Promise<void>;
  connectMcpServer: (id: string) => Promise<void>;
  disconnectMcpServer: (id: string) => Promise<void>;
}

const FALLBACK_SETTINGS: AppSettings = {
  activeMode: 'hybrid',
  activeProvider: 'gemini-live',
  autoFailover: true,
  verifierEnabled: true,
  verifierProvider: 'auto',
  maxAgentSteps: 12,
  verbosity: 'normal',
  skillHubUrl: 'https://skills.chute.omnisyncfi.nl',
  dryRun: true,
  guardrailsEnabled: true,
  confirmRisky: true,
  setupDone: true,
  voiceFeedback: true,
  liveCaptionsEnabled: true,
  hudLevel: 'full',
  orbStyle: 'chute-pilot',
  autoOrbMode: true,
  ttsProvider: 'edge-neural',
  ttsVoice: 'en-US-EmmaMultilingualNeural',
  ttsRate: 1.05,
  ttsVolume: 0.95,
  ttsPitch: 1.0,
  ttsLocalBaseUrl: 'http://localhost:8880/v1',
  ttsPiperBaseUrl: 'http://localhost:5000',
  ttsStreamSentences: true,
  voiceConversationMode: false,
  voiceBargeIn: true,
  voiceVadSensitivity: 0.045,
  voiceSilenceMs: 1300,
  voiceLanguage: 'en-US',
  voiceSttEngine: 'auto',
  voiceLocalSttBaseUrl: 'http://localhost:8000/v1',
  voiceChimesEnabled: true,
  voiceLiveTranscript: true,
  targetFps: 2,
  globalHotkey: 'CommandOrControl+Shift+Space',
  modeCycleHotkey: 'CommandOrControl+Shift+M',
  autoUpdateEnabled: true,
  analyticsEnabled: true,
  launchAtStartup: false,
  mcpServerEnabled: false,
  mcpServerPort: 3847,
};

let runCounter = 0;

export const useChuteStore = create<ChuteUIState>((set, get) => ({
  settings: FALLBACK_SETTINGS,
  providers: [
    {
      id: 'demo-instant',
      name: 'Chute Instant (Zero-Dep Heuristic)',
      model: 'local-fast-router-v1',
      hasApiKey: true,
      isFreeTier: true,
      requiresApiKey: false,
      supportsLiveAudioVideo: true,
      supportsFastPath: true,
    },
  ],
  failoverChain: [],
  providerModels: {},
  loadingModelsFor: null,
  memories: [],
  skills: [],
  hubSkills: [],
  hubLoading: false,
  learningApp: false,
  ttsVoices: [],
  ttsProviders: [],
  isSpeaking: false,
  lastTtsNotice: null,
  localModelStatus: null,
  localModelCatalog: [],
  downloadProgress: {},
  capabilities: null,
  metrics: [],
  nerdStats: null,
  pendingQuestion: null,
  sessions: [],
  sessionDetails: {},
  activeSessionId: undefined,
  status: 'idle',
  statusMessage: 'Ready. Speak or type what you want done.',
  lastAnswerText: null,
  lastUsedModelLabel: null,
  lastFailoverUsed: false,
  lastTtfaMs: null,
  lastTotalMs: null,
  recentActions: [],
  a11ySnapshot: null,
  expandedPanel: 'none',
  isListeningVoice: false,
  voiceTranscript: null,
  voiceLevel: 0,
  voiceNotice: null,
  updateState: null,
  systemStatus: null,
  mcpServerStatus: null,
  mcpServers: [],

  hydrate: async () => {
    onSpeakingStateChange((speaking) => set({ isSpeaking: speaking }));
    const api = window.chute;
    if (!api) return;
    const [
      settings,
      providers,
      failoverChain,
      memories,
      skills,
      ttsVoices,
      ttsProviders,
      localModelStatus,
      localModelCatalog,
      capabilities,
      metrics,
      sessions,
      updateState,
      systemStatus,
      nerdStats,
      mcpServerStatus,
      mcpServers,
    ] = await Promise.all([
      api.getSettings(),
      api.listProviders(),
      api.getFailoverChain(),
      api.listMemories(),
      api.listSkills(),
      api.listTtsVoices(),
      api.listTtsProviders ? api.listTtsProviders() : Promise.resolve([]),
      api.getLocalModelStatus(),
      api.getLocalModelCatalog(),
      api.getOSCapabilities(),
      api.getMetricsSummary(),
      api.listSessions(40),
      api.getUpdateState ? api.getUpdateState() : Promise.resolve(null),
      api.getSystemIntegrationStatus ? api.getSystemIntegrationStatus() : Promise.resolve(null),
      api.getNerdStats ? api.getNerdStats(30) : Promise.resolve(null),
      api.getMcpServerStatus ? api.getMcpServerStatus() : Promise.resolve(null),
      api.listMcpServers ? api.listMcpServers() : Promise.resolve([]),
    ]);
    set({
      settings,
      providers,
      failoverChain,
      memories,
      skills,
      ttsVoices,
      ttsProviders,
      localModelStatus,
      localModelCatalog,
      capabilities,
      metrics,
      sessions,
      updateState,
      systemStatus,
      nerdStats,
      mcpServerStatus,
      mcpServers,
    });
  },

  setMode: async (mode) => {
    const api = window.chute;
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
    const api = window.chute;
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
    const api = window.chute;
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
    const s = get().settings;
    const sample = 'Hi! Chute is ready. Your site had 1,420 visits this week.';
    window.chute?.setCaption(sample, `Voice Preview · ${provider}`);
    const outcome = await playSpeech(sample, {
      provider,
      voice,
      rate,
      pitch: s.ttsPitch,
      volume: s.ttsVolume,
      streamSentences: false,
    });
    if (outcome.fellBack) {
      set({
        lastTtsNotice: {
          ok: false,
          text: `Fell back to OS voice (${outcome.voiceUsed}): ${outcome.error || 'Engine unavailable'}`,
        },
      });
    } else {
      const ms = outcome.latencyMs ? ` · ${outcome.latencyMs}ms` : '';
      set({
        lastTtsNotice: {
          ok: true,
          text: `Played via ${outcome.providerUsed} (${outcome.voiceUsed})${ms}`,
        },
      });
    }
    return outcome;
  },

  setTtsApiKey: async (provider, apiKey) => {
    const api = window.chute;
    if (!api?.setTtsApiKey) return;
    const ttsProviders = await api.setTtsApiKey(provider, apiKey);
    set({
      ttsProviders,
      lastTtsNotice: { ok: true, text: `Saved API key for ${provider} in OS keychain.` },
    });
  },

  stopSpeaking: () => {
    stopSpeechPlayback();
  },

  updateSettings: async (patch) => {
    const api = window.chute;
    if (api) {
      const updated = await api.updateSettings(patch);
      set({ settings: updated });
    } else {
      set((s) => ({ settings: { ...s.settings, ...patch } }));
    }
  },

  configureProvider: async (id, apiKey, model, baseUrl) => {
    const api = window.chute;
    if (!api) return;
    await api.configureProvider({ id, apiKey, model, baseUrl });
    const providers = await api.listProviders();
    set({ providers, statusMessage: `Updated configuration for ${id}.` });
    if (apiKey) {
      // A newly saved key unlocks live model discovery for that provider
      void get().loadProviderModels(id, true);
    }
  },

  loadProviderModels: async (providerId, forceRefresh) => {
    const api = window.chute;
    if (!api?.listProviderModels) return;
    set({ loadingModelsFor: providerId });
    try {
      const models = await api.listProviderModels(providerId, forceRefresh);
      set((s) => ({ providerModels: { ...s.providerModels, [providerId]: models } }));
    } finally {
      set({ loadingModelsFor: null });
    }
  },

  testProvider: async (providerId, model) => {
    const api = window.chute;
    if (!api?.testProvider) {
      return { ok: false, providerId, model: model || '', latencyMs: 0, message: 'Desktop app required.' };
    }
    const res = await api.testProvider(providerId, model);
    const providers = await api.listProviders();
    set({ providers });
    return res;
  },

  promoteProviderToTopOfFailover: async (providerId, model, label) => {
    const provider = get().providers.find((p) => p.id === providerId);
    const entryModel = model || provider?.model || 'default';
    const tier: FailoverChainEntry['tier'] =
      providerId === 'ollama-local' ? 'local' : provider?.isFreeTier ? 'free-cloud' : 'paid';
    const rest = get().failoverChain.filter(
      (e) => !(e.providerId === providerId && e.model === entryModel),
    );
    const next: FailoverChainEntry[] = [
      {
        id: `pinned-${providerId}-${Date.now()}`,
        providerId,
        model: entryModel,
        label: label || `${provider?.name?.replace(/\s*\(.*?\)/g, '') || providerId} · ${entryModel}`,
        tier,
        competenceRank: 1,
        enabled: true,
      },
      ...rest,
    ];
    await get().setFailoverChain(next);
    set({ statusMessage: `${entryModel} is now #1 in the failover chain.` });
  },

  setFailoverChain: async (chain) => {
    const api = window.chute;
    if (api) {
      const updated = await api.setFailoverChain(chain);
      set({ failoverChain: updated });
    } else {
      set({ failoverChain: chain.map((c, idx) => ({ ...c, competenceRank: idx + 1 })) });
    }
  },

  resetFailoverChain: async () => {
    const api = window.chute;
    if (!api) return;
    const reset = await api.resetFailoverChain();
    set({ failoverChain: reset, statusMessage: 'Reset failover chain to default free model ladder.' });
  },

  addMemory: async (content, category, appScope) => {
    const api = window.chute;
    if (!api) return;
    await api.addMemory({ content, category, appScope });
    const memories = await api.listMemories();
    set({ memories, statusMessage: 'Saved to persistent memory.' });
  },

  deleteMemory: async (id) => {
    const api = window.chute;
    if (!api) return;
    await api.deleteMemory(id);
    const memories = await api.listMemories();
    set({ memories });
  },

  toggleSkill: async (id, enabled) => {
    const api = window.chute;
    if (!api) return;
    await api.toggleSkill(id, enabled);
    const skills = await api.listSkills();
    set({ skills });
  },

  deleteSkill: async (id) => {
    const api = window.chute;
    if (!api) return;
    await api.deleteSkill(id);
    const skills = await api.listSkills();
    set({ skills, statusMessage: 'Deleted skill.' });
  },

  learnAppSkill: async (appName, goalHint) => {
    const api = window.chute;
    if (!api) return;
    set({ learningApp: true, statusMessage: `Learning UI & controls for ${appName || 'active app'}...` });
    try {
      const learned = await api.learnAppSkill({ appName, goalHint });
      const skills = await api.listSkills();
      set({ skills, learningApp: false, statusMessage: `Learned & saved skill "${learned.name}".` });
    } catch (err) {
      set({
        learningApp: false,
        statusMessage: err instanceof Error ? err.message : 'Failed to learn app.',
      });
    }
  },

  exportSkillJson: async (id) => {
    const api = window.chute;
    if (!api) return '';
    return api.exportSkillJson(id);
  },

  importSkillJson: async (jsonText) => {
    const api = window.chute;
    if (!api) return;
    const imported = await api.importSkillJson(jsonText);
    const skills = await api.listSkills();
    set({ skills, statusMessage: `Imported skill "${imported.name}".` });
  },

  searchSkillHub: async (query, category) => {
    const api = window.chute;
    if (!api) return;
    set({ hubLoading: true });
    const res = await api.searchSkillHub({ query, category });
    set({
      hubSkills: res.skills,
      hubLoading: false,
      statusMessage: res.ok
        ? `Loaded ${res.skills.length} community skill(s) from Skill Hub.`
        : res.error || 'Could not reach Skill Hub.',
    });
  },

  publishSkillToHub: async (id) => {
    const api = window.chute;
    if (!api) return;
    const res = await api.publishSkillToHub(id);
    set({
      statusMessage: res.ok
        ? `Shared "${res.skill?.name}" to the Community Skill Hub!`
        : res.error || 'Failed to publish skill.',
    });
  },

  installHubSkill: async (skill) => {
    const api = window.chute;
    if (!api) return;
    const installed = await api.installHubSkill(skill);
    const skills = await api.listSkills();
    set({ skills, statusMessage: `Installed community skill "${installed.name}".` });
  },

  loadSessionDetails: async (sessionId) => {
    const api = window.chute;
    if (!api) return;
    const [interactions, actions] = await Promise.all([
      api.listInteractions(sessionId),
      api.listActionsForSession(sessionId),
    ]);
    set((s) => ({
      sessionDetails: { ...s.sessionDetails, [sessionId]: { interactions, actions } },
    }));
  },

  deleteSession: async (sessionId) => {
    const api = window.chute;
    if (!api) return;
    await api.deleteSession(sessionId);
    const sessions = await api.listSessions(40);
    set({ sessions });
  },

  steerSession: async (instruction, interruptCurrent = false) => {
    const api = window.chute;
    const clean = instruction.trim();
    if (!clean || !api) return;
    await api.steerSession(clean, interruptCurrent);
  },

  refreshLocalModels: async () => {
    const api = window.chute;
    if (!api) return;
    const [localModelStatus, localModelCatalog] = await Promise.all([
      api.getLocalModelStatus(),
      api.getLocalModelCatalog(),
    ]);
    set({ localModelStatus, localModelCatalog });
  },

  downloadLocalModel: async (tag) => {
    const api = window.chute;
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
    const api = window.chute;
    if (!api) return;
    await api.cancelLocalModelDownload(tag);
  },

  deleteLocalModel: async (tag) => {
    const api = window.chute;
    if (!api) return;
    const res = await api.deleteLocalModel(tag);
    await get().refreshLocalModels();
    set({
      statusMessage: res.ok ? `Removed local model "${tag}".` : res.error || `Could not delete "${tag}".`,
    });
  },

  useLocalModel: async (tag) => {
    const api = window.chute;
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

    const api = window.chute;
    if (!api) {
      set({
        status: 'idle',
        statusMessage: `Preview executed "${trimmed}" in ${settings.activeMode} mode.`,
        lastTtfaMs: 18,
        lastTotalMs: 24,
      });
      return;
    }

    // Auto-morph HUD to top-right Animated Orb as soon as Chute starts working
    if (settings.autoOrbMode && settings.hudLevel !== 'edge-pill') {
      set({ expandedPanel: 'none' });
      void get().setHudLevel('edge-pill');
    }

    const run = ++runCounter;
    const res = await api.sendCommand({
      sessionId: activeSessionId,
      prompt: trimmed,
      mode: settings.activeMode,
      dryRun: settings.dryRun,
    });

    const [metrics, sessions, nerdStats] = await Promise.all([
      api.getMetricsSummary(),
      api.listSessions(15),
      api.getNerdStats ? api.getNerdStats(30) : Promise.resolve(null),
    ]);
    // A newer command replaced this one: its own result is the one to show and say.
    if (run !== runCounter) return;
    set({
      activeSessionId: res.sessionId,
      status: res.status === 'error' ? 'error' : res.status === 'interrupted' ? 'interrupted' : 'idle',
      statusMessage: res.summary,
      lastAnswerText: res.answerText || res.summary,
      lastUsedModelLabel: res.usedModelLabel ?? null,
      lastFailoverUsed: Boolean(res.failoverUsed),
      lastTtfaMs: res.ttfaMs,
      lastTotalMs: res.totalMs,
      pendingQuestion: null,
      metrics,
      sessions,
      nerdStats,
    });

    // If an error occurred while minimized in Orb mode, auto-expand back to Full HUD so the user sees it
    if (res.status === 'error' && get().settings.hudLevel === 'edge-pill') {
      void get().setHudLevel('full');
    }

    if (settings.voiceFeedback && res.status === 'completed') {
      const outcome = await playSpeech(res.answerText || res.summary, {
        provider: settings.ttsProvider,
        voice: settings.ttsVoice,
        rate: settings.ttsRate,
        pitch: settings.ttsPitch,
        volume: settings.ttsVolume,
        streamSentences: settings.ttsStreamSentences,
      });
      if (outcome.fellBack && outcome.error) {
        set({
          lastTtsNotice: {
            ok: false,
            text: `Fell back to OS voice: ${outcome.error}`,
          },
        });
      }
    }
  },

  interrupt: async () => {
    stopSpeechPlayback();
    const api = window.chute;
    if (api) {
      await api.interrupt();
    }
    set({
      status: 'interrupted',
      statusMessage: 'Interrupted immediately.',
      isListeningVoice: false,
      pendingQuestion: null,
    });
  },

  answerQuestion: async (questionId, answer) => {
    const api = window.chute;
    if (api?.answerQuestion) {
      await api.answerQuestion(questionId, answer);
    }
    set({
      pendingQuestion: null,
      status: answer === '__cancel__' ? 'idle' : 'thinking',
      statusMessage: answer === '__cancel__' ? 'Question dismissed.' : `Replied: "${answer}"`,
    });
  },

  refreshNerdStats: async () => {
    const api = window.chute;
    if (!api?.getNerdStats) return;
    const [nerdStats, metrics] = await Promise.all([api.getNerdStats(30), api.getMetricsSummary()]);
    set({ nerdStats, metrics });
  },

  clearOverlay: async () => {
    const api = window.chute;
    if (api) {
      await api.clearOverlay();
    }
    set({ statusMessage: 'Cleared screen annotations.' });
  },

  inspectA11y: async () => {
    const api = window.chute;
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
    window.chute?.resizeHud(next !== 'none');
  },

  setListeningVoice: (listening) => set({ isListeningVoice: listening }),

  setVoice: (patch) => set(patch),

  applyUpdateStatus: (updateState) => set({ updateState }),

  applySettings: (settings) => set({ settings }),

  checkForUpdates: async () => {
    const api = window.chute;
    if (!api?.checkForUpdates) return;
    const updateState = await api.checkForUpdates();
    set({ updateState });
  },

  downloadUpdate: async () => {
    const api = window.chute;
    if (!api?.downloadUpdate) return;
    const updateState = await api.downloadUpdate();
    set({ updateState });
  },

  installUpdateNow: async () => {
    const api = window.chute;
    if (!api?.installUpdateNow) return;
    await api.installUpdateNow();
  },

  refreshSystemStatus: async () => {
    const api = window.chute;
    if (!api?.getSystemIntegrationStatus) return;
    const systemStatus = await api.getSystemIntegrationStatus();
    set({ systemStatus });
  },

  setLaunchAtStartup: async (enabled) => {
    const api = window.chute;
    if (!api?.setLaunchAtStartup) {
      set((s) => ({ settings: { ...s.settings, launchAtStartup: enabled } }));
      return;
    }
    const res = await api.setLaunchAtStartup(enabled);
    const systemStatus = await api.getSystemIntegrationStatus();
    set((s) => ({
      settings: { ...s.settings, launchAtStartup: res.enabled },
      systemStatus,
      statusMessage: res.ok
        ? res.enabled
          ? 'Chute will now start automatically with your OS.'
          : 'Disabled launch at OS startup.'
        : res.error || 'Could not update startup setting.',
    }));
  },

  installSystemShortcuts: async () => {
    const api = window.chute;
    if (!api?.installSystemShortcuts) return;
    const res = await api.installSystemShortcuts({ createStartMenu: true, createDesktop: true });
    set({
      systemStatus: res.status,
      statusMessage: res.message,
    });
  },

  refreshMcp: async () => {
    const api = window.chute;
    if (!api?.getMcpServerStatus || !api?.listMcpServers) return;
    const [mcpServerStatus, mcpServers] = await Promise.all([
      api.getMcpServerStatus(),
      api.listMcpServers(),
    ]);
    set({ mcpServerStatus, mcpServers });
  },

  configureMcpServer: async (req) => {
    const api = window.chute;
    if (!api?.configureMcpServer) return;
    const mcpServerStatus = await api.configureMcpServer(req);
    set({ mcpServerStatus });
  },

  addMcpServer: async (req) => {
    const api = window.chute;
    if (!api?.addMcpServer) return;
    await api.addMcpServer(req);
    const mcpServers = await api.listMcpServers();
    set({ mcpServers });
  },

  deleteMcpServer: async (id) => {
    const api = window.chute;
    if (!api?.deleteMcpServer) return;
    await api.deleteMcpServer(id);
    const mcpServers = await api.listMcpServers();
    set({ mcpServers });
  },

  connectMcpServer: async (id) => {
    const api = window.chute;
    if (!api?.connectMcpServer) return;
    await api.connectMcpServer(id);
    const mcpServers = await api.listMcpServers();
    set({ mcpServers });
  },

  disconnectMcpServer: async (id) => {
    const api = window.chute;
    if (!api?.disconnectMcpServer) return;
    await api.disconnectMcpServer(id);
    const mcpServers = await api.listMcpServers();
    set({ mcpServers });
  },

  applyStreamEvent: (event) => {
    if (event.speak) {
      const { settings } = get();
      if (settings.voiceFeedback) {
        void playSpeech(event.speak, {
          provider: settings.ttsProvider,
          voice: settings.ttsVoice,
          rate: settings.ttsRate,
          pitch: settings.ttsPitch,
          volume: settings.ttsVolume,
          streamSentences: false,
        });
      }
      return;
    }
    const shouldExpandOnError =
      event.status === 'error' && get().settings.hudLevel === 'edge-pill';
    set((state) => ({
      status: event.status,
      statusMessage: event.message ?? state.statusMessage,
      lastTtfaMs: event.ttfaMs ?? state.lastTtfaMs,
      lastTotalMs: event.totalMs ?? state.lastTotalMs,
      lastUsedModelLabel: event.usedModelLabel ?? state.lastUsedModelLabel,
      lastFailoverUsed: event.failoverUsed ?? state.lastFailoverUsed,
      pendingQuestion:
        'pendingQuestion' in event ? (event.pendingQuestion ?? null) : state.pendingQuestion,
      settings:
        event.mode !== state.settings.activeMode
          ? { ...state.settings, activeMode: event.mode }
          : state.settings,
      recentActions: event.action
        ? [...state.recentActions.slice(-7), event.action]
        : state.recentActions,
    }));
    if (shouldExpandOnError) {
      void get().setHudLevel('full');
    }
  },
}));
