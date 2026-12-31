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
  OverlayState,
  OSCapabilities,
  ProviderConfig,
  ProviderId,
  ProviderModelOption,
  ProviderTestResult,
  RunChange,
  SessionRecord,
  SessionStatus,
  SessionStreamEvent,
  SkillCategory,
  SkillHubAccountState,
  SkillHubUser,
  SkillSharePreview,
  StoredActionRecord,
  SystemIntegrationStatus,
  TaskShortcut,
  LearnedTask,
  TtsProviderId,
  TtsProviderMeta,
  TtsVoiceOption,
  UpdateState,
} from '../../shared/types';
import { nextExecutionMode } from '../../shared/modes';
import { MIC_DEFAULTS } from '../../shared/micFilters';
import {
  onSpeakingStateChange,
  playSpeech,
  SpeechPlaybackOutcome,
  stopSpeechPlayback,
} from '../audio/ttsPlayer';

import { ExtensionInfo, ExtensionSettingsRequest } from '../../shared/extensions';
import { NetworkRequest, NetworkState } from '../../shared/network';
import { Member, MemberInput, nameOf, OWNER, PeopleState, speechOf, UNKNOWN } from '../../shared/people';
import { VoiceState } from '../../shared/voice';
import type { WakeState } from '../../shared/wake';
import type { Follow } from '../../shared/follow';
import type { ListeningState } from '../../shared/listening';
import { GodMode, LEVELS, PermissionInput, PermissionRule } from '../../shared/permissions';
import { AppRule, RuleInput, ruleSentence, RuleSuggestion, sameTarget } from '../../shared/rules';
import { acts, AutomationState, AutomationView, Card, CHECK_FIRST, Draft, inSentence, JournalEntry, Proposal, triggerText } from '../../shared/automation';
import type { AutomationAction } from '../../shared/ipc';
import type { Attention, ItemView, VaultState } from '../../shared/identity';
import { ask } from '../panels/vault';
import { playVoiceChime } from '../audio/voicePipeline';
import { holdsPassword, Intent, PanelId, readIntent } from '../intent';
import { describeAction } from '../../shared/describe';
import { CANCEL } from '../../shared/approval';
import { pause, prefersReducedMotion, ROLL_MS } from '../hud/motion';

export type { PanelId };

const NOTHING_LATER: AutomationState = { automations: [], proposals: [], cards: [] };

/** Where the bar is on its way to becoming the orb, or back. */
export type MorphState = 'bar' | 'closing' | 'orb' | 'opening';

export interface RunStep {
  step: number;
  headline: string;
  actions: Array<{ id: string; text: string; status: ExecutedActionRecord['status']; error?: string }>;
}

/** The task being worked on, or the last one, as the bar shows it. */
export interface RunView {
  prompt: string;
  /** Whose task it is, when a voice said so. */
  who?: string;
  /** It is an automation that is working. */
  automation?: boolean;
  app?: string;
  steps: RunStep[];
  outcome?: { ok: boolean; text: string; sessionId: string; undoable: string[]; dryRun: boolean; actionsCount: number;
    changes?: RunChange[]; suggestion?: RuleSuggestion };
}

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
  hubAccount: SkillHubAccountState | null;
  pendingSharePreview: SkillSharePreview | null;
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
  /** Control handover state from run events; undefined when no run controls the PC. */
  control: OverlayState['control'];
  sessions: SessionRecord[];
  sessionDetails: Record<string, { interactions: InteractionRecord[]; actions: StoredActionRecord[] }>;
  status: SessionStatus;
  statusMessage: string;
  lastAnswerText: string | null;
  lastUsedModelLabel: string | null;
  lastFailoverUsed: boolean;
  lastTtfaMs: number | null;
  lastTotalMs: number | null;
  recentActions: ExecutedActionRecord[];
  a11ySnapshot: A11ySnapshot | null;
  expandedPanel: PanelId;
  /** Per subject, how far down the user was. */
  heights: Record<string, string[]>;
  rules: AppRule[];
  network: NetworkState;
  /** Null without one. */
  extension: ExtensionInfo | null;
  permissions: PermissionRule[];
  god: GodMode | null;
  /** What a typed setting or rule has just changed. */
  notice: { text: string; undo?: () => void; choices?: Array<{ label: string; go: () => void }> } | null;
  automations: AutomationView[];
  proposals: Proposal[];
  cards: Card[];
  answers: JournalEntry[];
  vault: VaultState;
  /** The recovery code still has to be written down, so the logins wait. */
  vaultStep: boolean;
  /** What is in the vault, without anything secret. Empty while it is locked. */
  accounts: ItemView[];
  attention: Record<string, Attention>;
  /** Passwords Chute made that are in no login yet; only when. */
  made: Array<{ id: string; at: number }>;
  /** null: not tested yet. */
  modelWorks: boolean | null;
  morph: MorphState;
  run: RunView | null;
  shortcuts: TaskShortcut[];
  learnedTasks: LearnedTask[];
  /** The last news about learning, and the task it belongs to. */
  learnedNews: { sessionId: string; text: string } | null;
  isListeningVoice: boolean;
  /** What Chute has heard so far; stays up briefly after it was sent. */
  voiceTranscript: { text: string; final: boolean } | null;
  voiceLevel: number;
  voiceNotice: string | null;
  /** Words Chute is not sure about. `answer` is what the button said. */
  doubt: { text: string; who: string; until: number; answer?: boolean; teach?: string } | null;
  /** A moment ago it heard somebody it does not listen to. */
  otherVoice: boolean;
  members: Member[];
  /** Chosen by hand, for what is typed. */
  byHand: string | null;
  voices: VoiceState;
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
  addMemory: (content: string, category: MemoryCategory, appScope?: string, of?: string) => Promise<void>;
  shareMemory: (id: string, shared: boolean) => Promise<void>;
  /** These two say why not. */
  savePerson: (person: MemberInput) => Promise<string | undefined>;
  removePerson: (id: string) => Promise<string | undefined>;
  choosePerson: (id: string | null) => Promise<void>;
  applyPeople: (state: PeopleState) => void;
  applyVoices: (state: VoiceState) => void;
  /** What Chute wakes up for, and whether it can. */
  wake: WakeState;
  listening: ListeningState;
  wakeStatus: 'off' | 'waiting' | 'no-microphone';
  /** Words that were heard after waking up, without the name in them. They wait in the bar. */
  offered: string | null;
  /** Writing along or translating, now or just ended. */
  follow: Follow | null;
  applyWake: (state: WakeState) => void;
  applyListening: (state: ListeningState) => void;
  settleDoubt: (mine: boolean) => void;
  deleteMemory: (id: string) => Promise<void>;
  toggleSkill: (id: string, enabled: boolean) => Promise<void>;
  saveSkill: (skill: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }) => Promise<ChuteSkill | null>;
  deleteSkill: (id: string) => Promise<void>;
  learnAppSkill: (appName?: string, goalHint?: string) => Promise<void>;
  exportSkillJson: (id: string) => Promise<string>;
  importSkillJson: (jsonText: string) => Promise<void>;
  refreshHubAccount: () => Promise<void>;
  hubLogin: (identifier: string, password: string) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  hubSignup: (email: string, handle: string, displayName: string, password: string) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  hubLogout: () => Promise<void>;
  hubStartBrowserLogin: () => Promise<{ ok: boolean; code?: string; pollToken?: string; verificationUrl?: string; expiresAt?: number; error?: string }>;
  hubPollBrowserLogin: (code: string, pollToken: string) => Promise<{ ok: boolean; status: 'pending' | 'approved' | 'expired'; user?: SkillHubUser; error?: string }>;
  searchSkillHub: (
    query?: string,
    category?: SkillCategory | 'all',
    opts?: { platform?: 'all' | 'darwin' | 'win32' | 'linux'; sort?: 'popular' | 'stars' | 'newest'; tag?: string },
  ) => Promise<void>;
  starHubSkill: (id: string) => Promise<{ ok: boolean; needsAuth?: boolean; error?: string }>;
  openSharePreview: (id: string) => Promise<void>;
  dismissSharePreview: () => void;
  publishSkillToHub: (
    id: string,
    overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
  ) => Promise<{ ok: boolean; needsAuth?: boolean; error?: string }>;
  installHubSkill: (skill: ChuteSkill) => Promise<void>;
  loadSessionDetails: (sessionId: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  refreshLocalModels: () => Promise<void>;
  downloadLocalModel: (tag: string) => Promise<void>;
  cancelLocalModelDownload: (tag: string) => Promise<void>;
  deleteLocalModel: (tag: string) => Promise<void>;
  useLocalModel: (tag: string) => Promise<void>;
  applyLocalModelProgress: (progress: LocalModelDownloadProgress) => void;
  /** `who`: whose voice it was. */
  sendCommand: (prompt: string, opts?: { shortcutId?: string; anyway?: boolean; who?: string }) => Promise<void>;
  /** What was said or typed: a setting, a rule, something to open, or a task. */
  submit: (text: string, opts?: { spoken?: boolean; who?: string }) => Promise<void>;
  applyIntent: (intent: Intent, who?: string) => Promise<void>;
  openAt: (panel: PanelId, path?: string[]) => void;
  setHeight: (subject: string, path: string[]) => void;
  askNetwork: (request: NetworkRequest) => Promise<void>;
  applyNetwork: (state: NetworkState) => void;
  askExtension: (request: ExtensionSettingsRequest) => Promise<void>;
  openService: (deviceId: string, index: number) => Promise<void>;
  loadPermissions: () => Promise<void>;
  savePermission: (rule: PermissionInput) => Promise<void>;
  removePermission: (id: string) => Promise<void>;
  setGodMode: (on: 'hour' | 'forever' | 'off') => Promise<void>;
  applyGod: (god: GodMode | null) => void;
  saveRule: (rule: RuleInput) => Promise<void>;
  removeRule: (id: string) => Promise<void>;
  answerSuggestion: (id: string, yes: boolean) => Promise<void>;
  /** Tries the models in order until one answers. */
  checkModels: () => Promise<void>;
  undoLastRun: (changeId?: string) => Promise<void>;
  saveShortcut: (name: string, run: { sessionId: string; prompt: string }) => Promise<void>;
  deleteShortcut: (id: string) => Promise<void>;
  dismissRun: () => void;
  steerSession: (instruction: string, interruptCurrent?: boolean, anyway?: boolean, who?: string) => Promise<void>;
  /** `spoken`: said instead of clicked or typed, and by whom. */
  answerQuestion: (questionId: string, answer: string, spoken?: { who?: string }) => Promise<void>;
  refreshNerdStats: () => Promise<void>;
  interrupt: () => Promise<void>;
  /** Give control back to Chute after taking it. */
  resumeControl: () => Promise<void>;
  /** Take control from Chute (the button in the "I'm working" warning). */
  takeControl: () => Promise<void>;
  /** Answer whether Chute may do non-interfering background work while the user has control. */
  setBackgroundWork: (allowed: boolean) => Promise<void>;
  clearOverlay: () => Promise<void>;
  inspectA11y: () => Promise<void>;
  /** Opens a panel, or closes it when it is already open. */
  setExpandedPanel: (panel: PanelId) => void;
  applyAutomations: (state: AutomationState) => void;
  applyVault: (state: VaultState) => void;
  setVaultStep: (on: boolean) => void;
  refreshAccounts: () => Promise<void>;
  /** The three that can be refused say why. */
  acceptProposal: (id: string, draft: Draft) => Promise<string | undefined>;
  changeAutomation: (id: string, draft: Draft) => Promise<string | undefined>;
  refuseProposal: (id: string) => Promise<void>;
  automationAction: (id: string, action: AutomationAction) => Promise<void>;
  answerCard: (id: string, value: string) => Promise<void>;
  loadAnswers: () => Promise<void>;
  loadLearned: () => Promise<void>;
  forgetLearned: (id: string) => Promise<void>;
  removeAnswers: (ids: string[]) => Promise<void>;
  setListeningVoice: (listening: boolean) => void;
  setVoice: (patch: Partial<Pick<ChuteUIState, 'voiceTranscript' | 'voiceLevel' | 'voiceNotice' | 'doubt' | 'otherVoice' | 'offered'>>) => void;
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
  shareLearnedSkills: true,
  dryRun: true,
  level: 'sensible',
  learnTasks: true,
  screenshotPolicy: 'adaptive',
  deterministicShortcuts: true,
  promptDiet: true,
  snapshotDiff: true,
  fetchCache: true,
  fetchFirst: true,
  controlWarning: true,
  backgroundWork: 'ask',
  controlIndicator: 'clear',
  readWorkers: 2,
  setupDone: true,
  tour: 'done',
  askedLater: [],
  voiceFeedback: true,
  liveCaptionsEnabled: true,
  hudLevel: 'full',
  orbStyle: 'chute-pilot',
  size: 'normal',
  autoOrbMode: false,
  barPosition: null,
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
  voiceRecognition: false,
  voiceListenTo: 'everyone',
  voiceLearning: true,
  voiceSeparation: false,
  wakeWord: false,
  wakeWordPaused: false,
  wakeMicrophone: 'auto',
  translateTo: 'en',
  translateAloud: false,
  mixOriginal: 0.25,
  mixTranslation: 1,
  ...MIC_DEFAULTS,
  targetFps: 2,
  globalHotkey: 'CommandOrControl+Shift+Space',
  modeCycleHotkey: 'CommandOrControl+Shift+M',
  autoUpdateEnabled: true,
  analyticsEnabled: true,
  launchAtStartup: false,
  stayAwake: false,
  mcpServerEnabled: false,
  mcpServerPort: 3847,
  vaultLockMinutes: 10,
  vaultCodeKept: true,
  vaultRestoredFrom: null,
};

/** What only the owner decides. Opening a page and locking the vault are not in here. */
const OWNERS = new Set<Intent['kind']>(['setting', 'rule', 'cancel']);
/** The result that pointed at the proposal has done its work. */
const answered = (s: ChuteUIState): Partial<ChuteUIState> => (s.run?.outcome?.text === CHECK_FIRST ? { run: null } : {});
/** What was in the bar before an automation started working. */
let beforeAutomation: RunView | null = null;
let runCounter = 0;
/** The bar rolled up by itself for a task, so it has to come back by itself too. */
let rolledUpForRun = false;
const isOrb = (level: HudDisplayLevel) => level === 'edge-pill';
/** Transitions run one after the other; a new wish during one is honoured when it ends. */
let morphing: Promise<void> = Promise.resolve();

/** Folds one event into the list of steps: a headline starts or renames a step, an action belongs to the last one. */
export function advanceRun(run: RunView | null, event: SessionStreamEvent): RunView | null {
  if (!run || run.outcome) return run;
  let { steps } = run;
  if (event.headline && event.step !== undefined) {
    const { step, headline } = event;
    steps = steps.some((s) => s.step === step)
      ? steps.map((s) => (s.step === step ? { ...s, headline } : s))
      : [...steps, { step, headline, actions: [] }];
  }
  if (event.action) {
    const { id, action, status, error } = event.action;
    const last = steps.at(-1) ?? { step: 0, headline: 'Working on it', actions: [] };
    steps = [...steps.slice(0, -1), { ...last, actions: [...last.actions, { id, text: describeAction(action), status, error }] }];
  }
  return { ...run, steps, app: event.app ?? run.app };
}

/** What Enter does with this line. The name of a shortcut always runs it. */
export function readLine(text: string, state: { settings: AppSettings; shortcuts: TaskShortcut[]; automations?: AutomationView[] }): Intent {
  if (/^(?:please )?(?:cancel|stop|remove|annuleer|stop|verwijder) (?:the |my |de |mijn )?(?:timer|reminder|herinnering)[.!]?$/i.test(text.trim())) {
    const set = (state.automations ?? []).filter((a) => a.state === 'on' && a.oneTime && !acts(a));
    if (set.length === 1) return { kind: 'cancel', id: set[0].id, label: `cancel “${set[0].sentence.replace(/\.$/, '')}”` };
    return { kind: 'open', panel: 'automations', label: 'open Automations' };
  }
  const said = text.trim().toLowerCase().replace(/[.!?]+$/, '');
  const shortcut = state.shortcuts.find((s) => s.name.toLowerCase() === said);
  return shortcut ? { kind: 'task', label: `run ${shortcut.name}` } : readIntent(text, state.settings);
}

/** The models that could answer now, in the order Chute tries them. */
export function usableModels(s: Pick<ChuteUIState, 'providers' | 'failoverChain' | 'settings'>): Array<{ providerId: ProviderId; model: string; label?: string }> {
  const usable = (id: string) => {
    const p = s.providers.find((x) => x.id === id);
    return id !== 'demo-instant' && Boolean(p && (p.hasApiKey || !p.requiresApiKey));
  };
  if (s.settings.autoFailover) return s.failoverChain.filter((e) => e.enabled && usable(e.providerId));
  const single = s.providers.find((p) => p.id === s.settings.activeProvider);
  return single && usable(single.id) ? [{ providerId: single.id, model: single.model, label: single.name }] : [];
}

/** The master password or the recovery code is being asked for or shown: nothing typed now may end up in a task. */
/** Kept back until the user has seen that a model would read it. */
const passwordNotice = (send: () => void): NonNullable<ChuteUIState['notice']> => ({
  text: 'That looks like a password. Put it in Accounts instead, so no model sees it.',
  choices: [
    { label: 'Open Accounts', go: () => useChuteStore.getState().openAt('accounts', []) },
    { label: 'Send anyway', go: () => { useChuteStore.setState({ notice: null }); send(); } },
  ],
});

export const vaultWaits = (s: Pick<ChuteUIState, 'expandedPanel' | 'vault' | 'vaultStep'>): boolean => s.expandedPanel === 'accounts' && (s.vault.status !== 'open' || s.vaultStep);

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
  hubAccount: null,
  pendingSharePreview: null,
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
  control: undefined,
  sessions: [],
  sessionDetails: {},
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
  heights: {},
  rules: [],
  network: { on: false, news: false, earlier: [] },
  extension: null,
  permissions: [],
  god: null,
  notice: null,
  automations: [],
  proposals: [],
  cards: [],
  answers: [],
  vault: { status: 'none' },
  vaultStep: false,
  accounts: [],
  attention: {},
  made: [],
  modelWorks: null,
  morph: 'bar',
  run: null,
  shortcuts: [],
  learnedTasks: [],
  learnedNews: null,
  isListeningVoice: false,
  voiceTranscript: null,
  voiceLevel: 0,
  voiceNotice: null,
  doubt: null,
  otherVoice: false,
  members: [],
  byHand: null,
  wake: { away: false },
  listening: { models: { moonshine: 'none', parakeet: 'none' } },
  wakeStatus: 'off',
  offered: null,
  follow: null,
  voices: { on: false, canKeep: true, model: 'none', separator: 'none', profiles: {} },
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
      shortcuts,
      rules,
      later,
      answers,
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
      api.listShortcuts ? api.listShortcuts() : Promise.resolve([]),
      api.listRules ? api.listRules() : Promise.resolve([]),
      // Whatever is wrong with these, the bar and the settings still have to work.
      api.getAutomations ? api.getAutomations().catch(() => NOTHING_LATER) : Promise.resolve(NOTHING_LATER),
      api.listAnswers ? api.listAnswers().catch(() => []) : Promise.resolve([]),
    ]);
    set({
      rules,
      answers,
      ...later,
      morph: isOrb(settings.hudLevel) ? 'orb' : 'bar',
      shortcuts,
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
    void get().loadLearned().catch(() => undefined);
    void get().loadPermissions().catch(() => undefined);
    void api.people?.().then((state) => state && get().applyPeople(state), () => undefined);
    void api.voices?.({ do: 'state' }).then((r) => r?.ok && r.state && get().applyVoices(r.state), () => undefined);
    void api.wakeState?.().then((state) => state && get().applyWake(state), () => undefined);
    void api.listening?.({ do: 'state' }).then((state) => typeof state === 'object' && get().applyListening(state), () => undefined);
    void get().askNetwork({ do: 'state' }).catch(() => undefined);
    void get().askExtension({ do: 'state' }).catch(() => undefined);
    if (settings.tour === 'new') void get().checkModels();
    if ('vault' in api) void ask({ do: 'state' }).then(get().applyVault, () => undefined);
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
    set((s) => ({ settings: { ...s.settings, hudLevel: level } }));
    if (isOrb(level)) set({ expandedPanel: 'none' });
    morphing = morphing.then(async () => {
      const wanted = get().settings.hudLevel;
      const now = get().morph;
      if (isOrb(wanted) === (now === 'orb')) return;
      const calm = prefersReducedMotion();
      if (isOrb(wanted)) {
        set({ morph: 'closing' });
        if (!calm) await pause(ROLL_MS);
        // The bar is now a circle under the orb: from here on the window is the orb and flies.
        set({ morph: 'orb' });
        await window.chute?.setHudLevel(wanted);
      } else {
        set({ morph: 'opening' });
        await window.chute?.setHudLevel(wanted);
        set({ morph: 'bar' });
      }
    });
    await morphing;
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
    set({ providers, ...(res.ok && { modelWorks: true }) });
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

  addMemory: async (content, category, appScope, of) => {
    const api = window.chute;
    if (!api) return;
    await api.addMemory({ content, category, appScope, ...(of && { of }) });
    const memories = await api.listMemories();
    set({ memories, statusMessage: 'Saved to persistent memory.' });
  },

  shareMemory: async (id, shared) => {
    await window.chute?.shareMemory(id, shared);
    const memories = await window.chute?.listMemories();
    if (memories) set({ memories });
  },
  savePerson: async (person) => {
    const state = await window.chute?.savePerson(person);
    if (!state) return undefined;
    if ('error' in state) return state.error;
    get().applyPeople(state);
    return undefined;
  },
  removePerson: async (id) => {
    const api = window.chute;
    const state = await api?.removePerson(id);
    if (!api || !state) return undefined;
    if ('error' in state) return state.error;
    get().applyPeople(state);
    set({ memories: await api.listMemories() });
    void get().loadLearned();
    return undefined;
  },
  choosePerson: async (id) => {
    const state = await window.chute?.choosePerson(id);
    if (state) get().applyPeople(state);
  },
  applyPeople: ({ members, byHand }) => set({ members, byHand }),
  applyVoices: (voices) => set({ voices }),
  applyWake: (wake) => set({ wake }),
  applyListening: (listening) => set({ listening }),
  settleDoubt: (answer) => set((s) => ({ doubt: s.doubt && { ...s.doubt, answer } })),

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

  saveSkill: async (skill) => {
    const api = window.chute;
    if (!api) return null;
    const isNew = !skill.id;
    const saved = await api.saveSkill(skill);
    const skills = await api.listSkills();
    set({ skills, statusMessage: `Saved skill "${saved.name}".` });
    if (isNew && get().settings.shareLearnedSkills !== false) {
      try {
        const preview = await api.prepareShareSkill(saved.id);
        set({ pendingSharePreview: preview });
      } catch {
        // Sharing preview is optional.
      }
    }
    return saved;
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
      let pendingSharePreview: SkillSharePreview | null = null;
      if (get().settings.shareLearnedSkills !== false) {
        try {
          pendingSharePreview = await api.prepareShareSkill(learned.id);
        } catch {
          // Preview failed; skill is still saved locally.
        }
      }
      set({
        skills,
        learningApp: false,
        pendingSharePreview,
        statusMessage: `Learned & saved skill "${learned.name}".`,
      });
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

  refreshHubAccount: async () => {
    const api = window.chute;
    if (!api) return;
    const hubAccount = await api.skillHubAccount();
    set({ hubAccount });
  },

  hubLogin: async (identifier, password) => {
    const api = window.chute;
    if (!api) return { ok: false, error: 'Bridge unavailable.' };
    const res = await api.skillHubLogin({ identifier, password });
    if (res.ok && res.user) {
      const current = get().hubAccount;
      set({
        hubAccount: {
          signedIn: true,
          user: res.user,
          githubEnabled: current?.githubEnabled ?? false,
          hubUrl: current?.hubUrl ?? get().settings.skillHubUrl,
        },
        statusMessage: `Signed in to Skill Hub as @${res.user.handle}.`,
      });
    }
    return res;
  },

  hubSignup: async (email, handle, displayName, password) => {
    const api = window.chute;
    if (!api) return { ok: false, error: 'Bridge unavailable.' };
    const res = await api.skillHubSignup({ email, handle, displayName, password });
    if (res.ok && res.user) {
      const current = get().hubAccount;
      set({
        hubAccount: {
          signedIn: true,
          user: res.user,
          githubEnabled: current?.githubEnabled ?? false,
          hubUrl: current?.hubUrl ?? get().settings.skillHubUrl,
        },
        statusMessage: `Created Skill Hub account @${res.user.handle}.`,
      });
    }
    return res;
  },

  hubLogout: async () => {
    const api = window.chute;
    if (!api) return;
    await api.skillHubLogout();
    set((s) => ({
      hubAccount: s.hubAccount ? { ...s.hubAccount, signedIn: false, user: null } : null,
      statusMessage: 'Signed out of Skill Hub.',
    }));
  },

  hubStartBrowserLogin: async () => {
    const api = window.chute;
    if (!api) return { ok: false, error: 'Bridge unavailable.' };
    const res = await api.skillHubStartBrowserLogin();
    if (res.ok && res.verificationUrl) {
      void api.openExternal(res.verificationUrl);
    }
    return res;
  },

  hubPollBrowserLogin: async (code, pollToken) => {
    const api = window.chute;
    if (!api) return { ok: false, status: 'expired', error: 'Bridge unavailable.' };
    const res = await api.skillHubPollBrowserLogin({ code, pollToken });
    if (res.ok && res.status === 'approved' && res.user) {
      const current = get().hubAccount;
      set({
        hubAccount: {
          signedIn: true,
          user: res.user,
          githubEnabled: current?.githubEnabled ?? false,
          hubUrl: current?.hubUrl ?? get().settings.skillHubUrl,
        },
        statusMessage: `Connected Skill Hub as @${res.user.handle}.`,
      });
    }
    return res;
  },

  searchSkillHub: async (query, category, opts) => {
    const api = window.chute;
    if (!api) return;
    set({ hubLoading: true });
    const res = await api.searchSkillHub({ query, category, ...opts });
    set({
      hubSkills: res.skills,
      hubLoading: false,
      statusMessage: res.ok
        ? `Loaded ${res.skills.length} community skill(s) from Skill Hub.`
        : res.error || 'Could not reach Skill Hub.',
    });
  },

  starHubSkill: async (id) => {
    const api = window.chute;
    if (!api) return { ok: false, error: 'Bridge unavailable.' };
    const res = await api.starHubSkill(id);
    if (res.ok) {
      set((s) => ({
        hubSkills: s.hubSkills.map((sk) =>
          sk.id === id ? { ...sk, starred: res.starred, stars: res.stars ?? sk.stars } : sk,
        ),
      }));
    }
    return res;
  },

  openSharePreview: async (id) => {
    const api = window.chute;
    if (!api) return;
    const preview = await api.prepareShareSkill(id);
    set({ pendingSharePreview: preview });
  },

  dismissSharePreview: () => set({ pendingSharePreview: null }),

  publishSkillToHub: async (id, overrides) => {
    const api = window.chute;
    if (!api) return { ok: false, error: 'Bridge unavailable.' };
    const res = await api.publishSkillToHub(id, overrides);
    if (res.ok) {
      const skills = await api.listSkills();
      set({
        skills,
        pendingSharePreview: null,
        statusMessage: `Shared "${res.skill?.name}" to the Skill Hub!`,
      });
    } else {
      set({ statusMessage: res.error || 'Failed to publish skill.' });
    }
    return res;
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
    void get().loadLearned();
    const sessions = await api.listSessions(40);
    set({ sessions });
  },

  steerSession: async (instruction, interruptCurrent = false, anyway = false, who) => {
    const api = window.chute;
    const clean = instruction.trim();
    if (!clean || !api) return;
    if (!anyway && holdsPassword(clean)) return set({ notice: passwordNotice(() => void get().steerSession(instruction, interruptCurrent, true, who)) });
    const res = await api.steerSession(clean, interruptCurrent, who);
    // It works with the freedom of whoever started it.
    if (who && !res?.queued && get().status !== 'idle') set({ voiceNotice: 'Chute is busy for somebody else. Ask again when it is done.' });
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

  sendCommand: async (prompt, opts) => {
    const trimmed = prompt.trim();
    if (!trimmed) return;
    if (!opts?.anyway && !opts?.shortcutId && holdsPassword(trimmed)) return set({ notice: passwordNotice(() => void get().sendCommand(prompt, { ...opts, anyway: true })) });
    const { settings, shortcuts } = get();
    const shortcut = opts?.shortcutId
      ? shortcuts.find((s) => s.id === opts.shortcutId)
      : // Saying the name of a shortcut runs it.
        shortcuts.find((s) => s.name.toLowerCase() === trimmed.toLowerCase().replace(/[.!?]+$/, ''));
    const task = shortcut?.prompt ?? trimmed;
    set({
      status: 'thinking',
      statusMessage: 'Looking at the screen',
      run: { prompt: task, steps: [], who: opts?.who },
      notice: null,
      recentActions: [],
    });

    const api = window.chute;
    if (!api) {
      set({
        status: 'idle',
        statusMessage: `Preview executed "${task}" in ${settings.activeMode} mode.`,
        lastTtfaMs: 18,
        lastTotalMs: 24,
      });
      return;
    }

    // Auto-morph HUD to top-right Animated Orb as soon as Chute starts working
    if (settings.autoOrbMode && !isOrb(settings.hudLevel)) {
      rolledUpForRun = true;
      void get().setHudLevel('edge-pill');
    }

    const run = ++runCounter;
    const res = await api.sendCommand({
      prompt: task,
      mode: settings.activeMode,
      dryRun: settings.dryRun,
      shortcutId: shortcut?.id,
      ...(opts?.who && { who: opts.who }),
    });

    const [metrics, sessions, nerdStats, saved] = await Promise.all([
      api.getMetricsSummary(),
      api.listSessions(40),
      api.getNerdStats ? api.getNerdStats(30) : Promise.resolve(null),
      api.listShortcuts ? api.listShortcuts() : Promise.resolve([]),
    ]);
    // A newer command replaced this one: its own result is the one to show and say.
    if (run !== runCounter) return;
    if (res.status === 'error' || res.incomplete) {
      // "What Chute did" then opens where it went wrong.
      await get().loadSessionDetails(res.sessionId);
      const wrong = get().sessionDetails[res.sessionId]?.actions.filter((a) => a.status === 'failed' || a.status === 'blocked').at(-1);
      get().setHeight('did', wrong ? [res.sessionId, wrong.id] : [res.sessionId]);
      if (run !== runCounter) return;
    }
    set((s) => ({
      shortcuts: saved,
      run: {
        prompt: task,
        app: s.run?.app,
        steps: s.run?.steps ?? [],
        outcome: {
          ok: res.status === 'completed' && !res.incomplete,
          text: res.status === 'interrupted' ? 'Stopped.' : res.answerText || res.summary,
          sessionId: res.sessionId,
          undoable: res.undoable ?? [],
          dryRun: Boolean(settings.dryRun) && res.actionsCount > 0,
          actionsCount: res.actionsCount,
          changes: res.changes,
          suggestion: res.suggestion,
        },
      },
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
    }));

    // Open the bar with the result; an orb the user chose only opens when something went wrong.
    const comeBack = rolledUpForRun || res.status === 'error';
    rolledUpForRun = false;
    if (comeBack && isOrb(get().settings.hudLevel)) {
      void get().setHudLevel('full');
    }

    if (settings.voiceFeedback && res.status === 'completed') {
      const { ttsProvider, ttsVoice, ttsRate } = speechOf(settings, get().members, opts?.who ?? get().byHand ?? undefined);
      const outcome = await playSpeech(res.answerText || res.summary, {
        provider: ttsProvider,
        voice: ttsVoice,
        rate: ttsRate,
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
      control: undefined,
    });
  },

  resumeControl: async () => {
    await window.chute?.resumeControl();
  },

  takeControl: async () => {
    await window.chute?.takeControl();
  },

  setBackgroundWork: async (allowed) => {
    await window.chute?.setBackgroundWork(allowed);
  },

  answerQuestion: async (questionId, answer, spoken) => {
    // First here, then to the engine: its next events must win.
    const question = get().pendingQuestion;
    set({
      pendingQuestion: null,
      status: answer === CANCEL ? 'idle' : 'thinking',
      statusMessage: answer === CANCEL ? 'Cancelled.' : 'Continuing',
    });
    const res = await (spoken ? window.chute?.answerQuestion?.(questionId, answer, spoken) : window.chute?.answerQuestion?.(questionId, answer));
    // The engine has the last word on who may answer; then the question is still there.
    if (spoken && res && !res.ok && question && get().pendingQuestion === null && get().status === 'thinking') set({ pendingQuestion: question, status: 'question' });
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
    set({ expandedPanel: current === panel ? 'none' : panel, notice: null });
  },

  openAt: (panel, path) => {
    if (path) get().setHeight(panel, path);
    set({ expandedPanel: panel, notice: null });
  },

  setHeight: (subject, path) => set((s) => ({ notice: null, heights: { ...s.heights, [subject]: path } })),

  submit: async (text, opts) => {
    const intent = readLine(text, get());
    // Something a microphone picks up may never give Chute more freedom.
    const loosens = intent.kind === 'setting' && intent.patch.dryRun === false;
    const who = opts?.who ?? get().byHand ?? OWNER;
    if (intent.kind === 'task' || (opts?.spoken && loosens)) {
      if (get().expandedPanel !== 'none') set({ expandedPanel: 'none' });
      await (opts?.who ? get().sendCommand(text, { who: opts.who }) : get().sendCommand(text));
    } else if (who !== OWNER && OWNERS.has(intent.kind)) {
      // How Chute works is up to the owner, who is asked on the screen.
      const name = who === UNKNOWN ? 'Somebody' : nameOf(get().members, who);
      set({ notice: { text: `${name} wants to ${intent.label}. Do it?`, choices: [{ label: 'Yes', go: () => (set({ notice: null }), void get().applyIntent(intent)) }, { label: 'No', go: () => set({ notice: null }) }] } });
    } else await get().applyIntent(intent, who);
  },

  applyIntent: async (intent, who) => {
    const before = get();
    if (intent.kind === 'open') before.openAt(intent.panel, intent.path);
    if (intent.kind === 'follow') {
      if (before.expandedPanel !== 'none') set({ expandedPanel: 'none' });
      await (await import('../hud/following')).obey(intent.command);
    }
    if (intent.kind === 'tour') {
      set({ run: null, notice: null, expandedPanel: 'none' });
      await before.updateSettings({ tour: 'new' });
    }
    if (intent.kind === 'lockVault') {
      await ask({ do: 'lock' }).catch(() => undefined);
      set({ notice: { text: get().vault.status === 'none' ? 'There is no vault yet.' : 'The vault is locked.' } });
    }
    if (intent.kind === 'cancel') {
      await before.automationAction(intent.id, 'remove');
      set({ notice: { text: 'Cancelled.' } });
    }
    if (intent.kind === 'automation') {
      const { draft } = intent;
      const made = await (who && who !== OWNER ? window.chute?.proposeAutomation(draft, who) : window.chute?.proposeAutomation(draft));
      if (made?.error) set({ notice: { text: made.error } });
      if (!made?.startedId) return;
      const id = made.startedId;
      const when = triggerText(draft.trigger, draft.oneTime, new Date());
      set({
        notice: {
          text: `I will ${draft.steps[0].do === 'ask' ? 'ask' : 'remind'} you ${inSentence(when)}.`,
          undo: () => {
            set({ notice: null });
            void get().automationAction(id, 'remove');
          },
        },
      });
    }
    if (intent.kind === 'setting' && intent.patch.voiceListenTo && !(before.voices.on && OWNER in before.voices.profiles)) {
      return set({ notice: { text: 'For that Chute has to know your voice.', choices: [{ label: 'Show me', go: () => get().openAt('people', ['voices']) }] } });
    }
    if (intent.kind === 'setting') {
      const old = Object.fromEntries(Object.keys(intent.patch).map((k) => [k, before.settings[k as keyof AppSettings]])) as Partial<AppSettings>;
      await before.updateSettings(intent.patch);
      set({
        notice: {
          text: intent.done,
          undo: () => {
            set({ notice: null });
            void get().updateSettings(old);
          },
        },
      });
    }
    if (intent.kind === 'rule') {
      const { rule } = intent;
      const old = before.rules.find((r) => r.ability === rule.ability && !r.recipient && sameTarget(r.target, rule.target));
      await before.saveRule(rule);
      const made = get().rules.find((r) => r.ability === rule.ability && !r.recipient && sameTarget(r.target, rule.target));
      if (!made) return;
      set({
        notice: {
          text: ruleSentence(made),
          undo: () => {
            set({ notice: null });
            void (old ? get().saveRule({ target: old.target, ability: old.ability, answer: old.answer }) : get().removeRule(made.id));
          },
        },
      });
    }
  },

  applyVault: (vault) => {
    set(vault.status === 'open' ? { vault } : { vault, accounts: [], attention: {}, made: [], heights: { ...get().heights, accounts: [] } });
    if (vault.status === 'open') void get().refreshAccounts();
    // Kept until the user has looked: the next save makes the vault forget it.
    if (vault.restoredFrom && vault.restoredFrom !== get().settings.vaultRestoredFrom) void get().updateSettings({ vaultRestoredFrom: vault.restoredFrom });
  },

  setVaultStep: (vaultStep) => set({ vaultStep }),

  refreshAccounts: async () => {
    try {
      const [accounts, attention, made] = await Promise.all([ask({ do: 'list' }), ask({ do: 'health' }), ask({ do: 'made' })]);
      if (get().vault.status === 'open') set({ accounts, attention, made });
    } catch {
      // Locked in the meantime; its own message follows.
    }
  },

  applyAutomations: (state) => {
    const { cards, settings } = get();
    set(state);
    // Heard once, when it appears.
    const fresh = state.cards.find((c) => !cards.some((k) => k.id === c.id) && (c.kind === 'reminder' || c.kind === 'question'));
    if (state.cards.length > cards.length) set({ notice: null });
    if (!fresh) return;
    if (settings.voiceFeedback) {
      void playSpeech(fresh.kind === 'reminder' ? fresh.text : fresh.kind === 'question' ? fresh.question : '', {
        provider: settings.ttsProvider, voice: settings.ttsVoice, rate: settings.ttsRate, pitch: settings.ttsPitch, volume: settings.ttsVolume, streamSentences: false,
      });
    } else if (settings.voiceChimesEnabled) playVoiceChime('done');
  },
  acceptProposal: async (id, draft) => {
    const error = (await window.chute?.acceptAutomation(id, draft))?.error;
    if (!error) set((s) => ({ ...answered(s), notice: { text: 'It is on.' } }));
    return error;
  },
  changeAutomation: async (id, draft) => (await window.chute?.changeAutomation(id, draft))?.error,
  refuseProposal: async (id) => {
    set(answered);
    await window.chute?.refuseAutomation(id);
  },
  automationAction: async (id, action) => window.chute?.automationAction(id, action),
  answerCard: async (id, value) => {
    const question = get().cards.find((c) => c.id === id)?.kind === 'question';
    // Gone at once; the engine confirms it.
    set((s) => ({ cards: s.cards.filter((c) => c.id !== id) }));
    await window.chute?.answerCard(id, value);
    if (question) await get().loadAnswers();
  },
  loadAnswers: async () => {
    const answers = await window.chute?.listAnswers?.();
    if (answers) set({ answers });
  },
  loadLearned: async () => {
    const learnedTasks = await window.chute?.listLearned?.();
    if (learnedTasks) set({ learnedTasks });
  },
  forgetLearned: async (id) => {
    const learnedTasks = await window.chute?.forgetLearned(id);
    if (learnedTasks) set({ learnedTasks });
  },
  removeAnswers: async (ids) => {
    const answers = await window.chute?.removeAnswers(ids);
    if (answers) set({ answers });
  },

  askNetwork: async (request) => {
    const network = await window.chute?.network?.(request);
    if (network) set({ network });
  },
  applyNetwork: (network) => set({ network }),
  askExtension: async (request) => {
    const extension = await window.chute?.extension?.(request);
    if (extension !== undefined) set({ extension });
  },
  openService: async (deviceId, index) => void (await window.chute?.openService(deviceId, index)),

  loadPermissions: async () => {
    const state = await window.chute?.permissions?.();
    if (!state) return;
    set({ permissions: state.rules, god: state.god });
    if (state.carried) set({ notice: { text: 'Chute now works at “Permissive”, because it was set to go ahead without asking. You can change that in the settings.' } });
  },
  savePermission: async (rule) => {
    const permissions = await window.chute?.savePermission(rule);
    if (permissions) set({ permissions });
  },
  removePermission: async (id) => {
    const permissions = await window.chute?.removePermission(id);
    if (permissions) set({ permissions });
  },
  setGodMode: async (on) => {
    const god = await window.chute?.setGodMode(on);
    if (god !== undefined) set({ god });
  },
  applyGod: (god) => set((s) => ({ god, ...(s.god && !god && { notice: { text: `God mode is off. Chute works at “${LEVELS.find((l) => l.id === s.settings.level)?.name}” again.` } }) })),

  saveRule: async (rule) => {
    const rules = await window.chute?.saveRule(rule);
    if (rules) set({ rules });
  },

  removeRule: async (id) => {
    const rules = await window.chute?.removeRule(id);
    if (rules) set({ rules });
  },

  answerSuggestion: async (id, yes) => {
    set((s) => ({ run: s.run?.outcome ? { ...s.run, outcome: { ...s.run.outcome, suggestion: undefined } } : s.run }));
    const rules = await window.chute?.answerRuleSuggestion(id, yes);
    if (rules) set({ rules });
  },

  checkModels: async () => {
    for (const model of usableModels(get())) {
      const res = await get().testProvider(model.providerId, model.model).catch(() => undefined);
      if (res?.ok) return set({ modelWorks: true });
    }
    set({ modelWorks: false });
  },

  setListeningVoice: (listening) => set({ isListeningVoice: listening }),

  setVoice: (patch) => set(patch),

  applyUpdateStatus: (updateState) => set({ updateState }),

  applySettings: (settings) => {
    const { hudLevel } = get().settings;
    set({ settings: { ...settings, hudLevel } });
    if (isOrb(settings.hudLevel) !== isOrb(hudLevel)) void get().setHudLevel(settings.hudLevel);
  },

  undoLastRun: async (changeId) => {
    const res = await window.chute?.undoLastRun(changeId);
    if (!res) return;
    set((s) => ({
      statusMessage: res.message,
      run: s.run?.outcome
        ? {
            ...s.run,
            outcome: {
              ...s.run.outcome,
              // One thing taken back shows in its own sentence; the answer stays readable.
              ...(changeId && res.ok ? {} : { ok: res.ok, text: res.message }),
              undoable: (res.changes ?? []).filter((c) => c.undoable).map((c) => c.text),
              changes: res.changes,
            },
          }
        : s.run,
    }));
    const memories = await window.chute?.listMemories();
    if (memories) set({ memories });
  },

  saveShortcut: async (name, run) => {
    const shortcuts = await window.chute?.saveShortcut({ name, ...run });
    if (shortcuts) set({ shortcuts });
  },

  deleteShortcut: async (id) => {
    const shortcuts = await window.chute?.deleteShortcut(id);
    if (shortcuts) set({ shortcuts });
  },

  dismissRun: () => set({ run: null }),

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
    if (event.learned) {
      // Comes after the task, when another one may be running.
      set({ learnedNews: { sessionId: event.sessionId, text: event.learned } });
      void get().loadLearned();
      return;
    }
    if (event.news) {
      const text = event.news;
      set({ notice: { text } });
      return;
    }
    if (event.speak) {
      const { settings, members, run, byHand } = get();
      if (settings.voiceFeedback) {
        const { ttsProvider, ttsVoice, ttsRate } = speechOf(settings, members, run?.who ?? byHand ?? undefined);
        void playSpeech(event.speak, {
          provider: ttsProvider,
          voice: ttsVoice,
          rate: ttsRate,
          pitch: settings.ttsPitch,
          volume: settings.ttsVolume,
          streamSentences: false,
        });
      }
      return;
    }
    if (event.automation) {
      const { run, status } = get();
      const own = run?.automation;
      // The user has already gone on with something else.
      if (!own && run && !run.outcome && (status === 'thinking' || status === 'acting') && event.pendingQuestion === undefined) return;
      const over = event.status === 'idle' || event.status === 'error' || event.status === 'interrupted';
      if (over) {
        if (own) set({ run: beforeAutomation, status: 'idle', pendingQuestion: null });
        beforeAutomation = null;
        return;
      }
      if (!own) {
        beforeAutomation = run;
        set({ run: { prompt: event.automation, steps: [], automation: true }, notice: null });
      }
    }
    const shouldExpandOnError =
      event.status === 'error' && get().settings.hudLevel === 'edge-pill';
    set((state) => ({
      status: event.status,
      statusMessage: event.message ?? state.statusMessage,
      run: advanceRun(state.run, event),
      lastTtfaMs: event.ttfaMs ?? state.lastTtfaMs,
      lastTotalMs: event.totalMs ?? state.lastTotalMs,
      lastUsedModelLabel: event.usedModelLabel ?? state.lastUsedModelLabel,
      lastFailoverUsed: event.failoverUsed ?? state.lastFailoverUsed,
      pendingQuestion:
        'pendingQuestion' in event ? (event.pendingQuestion ?? null) : state.pendingQuestion,
      control:
        event.control ??
        (event.status === 'idle' || event.status === 'interrupted' || event.status === 'error' ? undefined : state.control),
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
