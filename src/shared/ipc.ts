import type { ListeningRequest, ListeningState } from './listening';
import type { ExtensionInfo, ExtensionSettingsRequest } from './extensions';
import {
  A11ySnapshot,
  AppSettings,
  ChuteMcpServerStatus,
  ChuteSkill,
  ExecutionModeId,
  FailoverAttempt,
  FailoverChainEntry,
  HudDisplayLevel,
  InteractionRecord,
  LocalModelCatalogItem,
  LocalModelDownloadProgress,
  LocalModelRuntimeStatus,
  McpServerConfig,
  McpServerRuntimeState,
  McpToolDefinition,
  MemoryCategory,
  MemoryItem,
  ModeLatencySummary,
  NerdStatsSummary,
  OSCapabilities,
  OverlayState,
  PermissionState,
  ProviderConfig,
  ProviderId,
  ProviderModelOption,
  ProviderTestResult,
  RunChange,
  SessionRecord,
  SessionStreamEvent,
  SkillCategory,
  SkillHubAccountState,
  SkillHubUser,
  SkillSharePreview,
  StoredActionRecord,
  SttProviderId,
  SttTranscribeResult,
  TaskShortcut,
  LearnedTask,
  UndoResult,
  SystemIntegrationStatus,
  TtsProviderId,
  TtsProviderMeta,
  TtsSynthesizeResult,
  TtsVoiceOption,
  UpdateState,
} from './types';

import { AutomationState, Draft, JournalEntry } from './automation';
import { VaultAnswers, VaultReply, VaultRequest, VaultState } from './identity';
import { NetworkRequest, NetworkState } from './network';
import { GodMode, PermissionInput, PermissionRule, PermissionsView } from './permissions';
import { MemberInput, PeopleState } from './people';
import { AppRule, RuleInput, RuleSuggestion } from './rules';
import { VoiceHeard, VoiceReply, VoiceRequest, VoiceState } from './voice';
import type { WakeState } from './wake';
import type { Follow } from './follow';

export const IPC_CHANNELS = {
  SESSION_SEND: 'chute:session:send',
  SESSION_STEER: 'chute:session:steer',
  SESSION_ANSWER_QUESTION: 'chute:session:answer-question',
  SESSION_INTERRUPT: 'chute:session:interrupt',
  SESSION_RESUME: 'chute:session:resume',
  SESSION_TAKE_CONTROL: 'chute:session:take-control',
  SESSION_BACKGROUND: 'chute:session:background',
  SESSION_EVENT: 'chute:session:event',
  SESSION_UNDO: 'chute:session:undo',
  PEOPLE_STATE: 'chute:people:state',
  PEOPLE_SAVE: 'chute:people:save',
  PEOPLE_REMOVE: 'chute:people:remove',
  PEOPLE_CHOOSE: 'chute:people:choose',
  PEOPLE_CHANGED: 'chute:people:changed',
  VOICES_ASK: 'chute:voices:ask',
  VOICES_HEAR: 'chute:voices:hear',
  VOICES_HEARD: 'chute:voices:heard',
  VOICES_CHANGED: 'chute:voices:changed',
  WAKE_STATE: 'chute:wake:state',
  WAKE_LISTEN: 'chute:wake:listen',
  WAKE_HEAR: 'chute:wake:hear',
  WAKE_WOKE: 'chute:wake:woke',
  WAKE_CHANGED: 'chute:wake:changed',
  WAKE_SHOW: 'chute:wake:show',
  LISTENING: 'chute:listening',
  LISTENING_CHANGED: 'chute:listening:changed',
  SENSE_HEAR: 'chute:sense:hear',
  SENSED: 'chute:sense:sensed',
  FOLLOW_TRANSLATE: 'chute:follow:translate',
  FOLLOW_SAVE: 'chute:follow:save',
  FOLLOW_OPEN: 'chute:follow:open',
  SOUND_CAN: 'chute:sound:can',
  SOUND_START: 'chute:sound:start',
  SOUND_STOP: 'chute:sound:stop',
  SOUND_VOLUME: 'chute:sound:volume',
  SOUND_HEARD: 'chute:sound:heard',
  SOUND_ENDED: 'chute:sound:ended',
  NETWORK_ASK: 'chute:network:ask',
  NETWORK_OPEN: 'chute:network:open',
  NETWORK_CHANGED: 'chute:network:changed',
  EXTENSION_SETTINGS: 'chute:extension:settings',
  EXTENSION_CHANGED: 'chute:extension:changed',
  PERMISSIONS_STATE: 'chute:permissions:state',
  PERMISSIONS_SAVE: 'chute:permissions:save',
  PERMISSIONS_REMOVE: 'chute:permissions:remove',
  PERMISSIONS_PICK: 'chute:permissions:pick',
  PERMISSIONS_GOD: 'chute:permissions:god',
  PERMISSIONS_GOD_CHANGED: 'chute:permissions:god-changed',
  RULES_LIST: 'chute:rules:list',
  RULES_SAVE: 'chute:rules:save',
  RULES_REMOVE: 'chute:rules:remove',
  RULES_SUGGESTION: 'chute:rules:suggestion',
  AUTOMATIONS_STATE: 'chute:automations:state',
  AUTOMATIONS_PROPOSE: 'chute:automations:propose',
  AUTOMATIONS_ACCEPT: 'chute:automations:accept',
  AUTOMATIONS_REFUSE: 'chute:automations:refuse',
  AUTOMATIONS_CHANGE: 'chute:automations:change',
  AUTOMATIONS_ACTION: 'chute:automations:action',
  AUTOMATIONS_ANSWER: 'chute:automations:answer',
  AUTOMATIONS_JOURNAL: 'chute:automations:journal',
  AUTOMATIONS_FORGET: 'chute:automations:forget',
  AUTOMATIONS_BATTERY: 'chute:automations:battery',
  AUTOMATIONS_CHANGED: 'chute:automations:changed',
  VAULT_ASK: 'chute:vault:ask',
  VAULT_CHANGED: 'chute:vault:changed',
  VAULT_ON_SCREEN: 'chute:vault:on-screen',
  SHORTCUTS_LIST: 'chute:shortcuts:list',
  SHORTCUTS_SAVE: 'chute:shortcuts:save',
  SHORTCUTS_DELETE: 'chute:shortcuts:delete',
  MODE_SET: 'chute:mode:set',
  MODE_CYCLE: 'chute:mode:cycle',
  SETTINGS_GET: 'chute:settings:get',
  SETTINGS_UPDATE: 'chute:settings:update',
  SETTINGS_UPDATED: 'chute:settings:updated',
  PROVIDER_LIST: 'chute:provider:list',
  PROVIDER_CONFIGURE: 'chute:provider:configure',
  PROVIDER_LIST_MODELS: 'chute:provider:list-models',
  PROVIDER_TEST: 'chute:provider:test',
  FAILOVER_GET: 'chute:failover:get',
  FAILOVER_SET: 'chute:failover:set',
  FAILOVER_RESET: 'chute:failover:reset',
  MEMORY_LIST: 'chute:memory:list',
  MEMORY_ADD: 'chute:memory:add',
  MEMORY_DELETE: 'chute:memory:delete',
  MEMORY_SHARE: 'chute:memory:share',
  SKILLS_LIST: 'chute:skills:list',
  SKILLS_SAVE: 'chute:skills:save',
  SKILLS_DELETE: 'chute:skills:delete',
  SKILLS_TOGGLE: 'chute:skills:toggle',
  SKILLS_LEARN: 'chute:skills:learn',
  SKILLS_EXPORT: 'chute:skills:export',
  SKILLS_IMPORT: 'chute:skills:import',
  SKILLS_PREPARE_SHARE: 'chute:skills:prepare-share',
  SKILLS_HUB_ACCOUNT: 'chute:skills:hub-account',
  SKILLS_HUB_LOGIN: 'chute:skills:hub-login',
  SKILLS_HUB_SIGNUP: 'chute:skills:hub-signup',
  SKILLS_HUB_LOGOUT: 'chute:skills:hub-logout',
  SKILLS_HUB_DEVICE_START: 'chute:skills:hub-device-start',
  SKILLS_HUB_DEVICE_POLL: 'chute:skills:hub-device-poll',
  SKILLS_HUB_SEARCH: 'chute:skills:hub-search',
  SKILLS_HUB_STAR: 'chute:skills:hub-star',
  SKILLS_HUB_PUBLISH: 'chute:skills:hub-publish',
  SKILLS_HUB_INSTALL: 'chute:skills:hub-install',
  LOCAL_MODELS_STATUS: 'chute:local-models:status',
  LOCAL_MODELS_CATALOG: 'chute:local-models:catalog',
  LOCAL_MODELS_DOWNLOAD: 'chute:local-models:download',
  LOCAL_MODELS_CANCEL: 'chute:local-models:cancel',
  LOCAL_MODELS_DELETE: 'chute:local-models:delete',
  LOCAL_MODELS_USE: 'chute:local-models:use',
  LOCAL_MODELS_PROGRESS: 'chute:local-models:progress',
  OS_CAPABILITIES: 'chute:os:capabilities',
  OS_PERMISSIONS: 'chute:os:permissions',
  OS_OPEN_PERMISSION: 'chute:os:open-permission',
  OS_INSPECT_TREE: 'chute:os:inspect-tree',
  OVERLAY_UPDATE: 'chute:overlay:update',
  OVERLAY_CLEAR: 'chute:overlay:clear',
  HISTORY_SESSIONS: 'chute:history:sessions',
  HISTORY_INTERACTIONS: 'chute:history:interactions',
  HISTORY_ACTIONS: 'chute:history:actions',
  HISTORY_DELETE_SESSION: 'chute:history:delete-session',
  METRICS_SUMMARY: 'chute:metrics:summary',
  METRICS_NERD_STATS: 'chute:metrics:nerd-stats',
  WINDOW_RESIZE_HUD: 'chute:window:resize-hud',
  WINDOW_SET_HUD_LEVEL: 'chute:window:set-hud-level',
  WINDOW_TOGGLE_HIDE: 'chute:window:toggle-hide',
  TTS_VOICES: 'chute:tts:voices',
  TTS_PROVIDERS: 'chute:tts:providers',
  TTS_SET_KEY: 'chute:tts:set-key',
  TTS_SYNTHESIZE: 'chute:tts:synthesize',
  TTS_TRANSCRIBE: 'chute:tts:transcribe',
  OVERLAY_SET_CAPTION: 'chute:overlay:set-caption',
  SYSTEM_OPEN_EXTERNAL: 'chute:system:open-external',
  UPDATER_STATUS: 'chute:updater:status',
  UPDATER_GET_STATE: 'chute:updater:get-state',
  UPDATER_CHECK: 'chute:updater:check',
  UPDATER_DOWNLOAD: 'chute:updater:download',
  UPDATER_INSTALL: 'chute:updater:install',
  APP_QUIT: 'chute:app:quit',
  LEARNED_LIST: 'chute:learned:list',
  LEARNED_FORGET: 'chute:learned:forget',
  SYSTEM_INTEGRATION_STATUS: 'chute:system:integration-status',
  SYSTEM_SET_STARTUP: 'chute:system:set-startup',
  SYSTEM_INSTALL_SHORTCUTS: 'chute:system:install-shortcuts',
  MCP_SERVER_STATUS: 'chute:mcp:server-status',
  MCP_SERVER_CONFIGURE: 'chute:mcp:server-configure',
  MCP_CLIENT_LIST: 'chute:mcp:client-list',
  MCP_CLIENT_ADD: 'chute:mcp:client-add',
  MCP_CLIENT_DELETE: 'chute:mcp:client-delete',
  MCP_CLIENT_CONNECT: 'chute:mcp:client-connect',
  MCP_CLIENT_DISCONNECT: 'chute:mcp:client-disconnect',
  MCP_CLIENT_CALL_TOOL: 'chute:mcp:client-call-tool',
  MCP_CLIENT_TOOLS: 'chute:mcp:client-tools',
} as const;

export interface SendCommandRequest {
  sessionId?: string;
  prompt: string;
  mode?: ExecutionModeId;
  screenshotBase64?: string;
  dryRun?: boolean;
  shortcutId?: string;
  /** Whose voice it was: a member, or `unknown`. Nothing when no voice was recognized. */
  who?: string;
  /** Who asks, when it is not the user. */
  origin?: CommandOrigin;
}

export type CommandOrigin =
  | { kind: 'program' }
  /** The owner, on a device that the extension connected. */
  | { kind: 'extension'; id: string; device: string }
  /** `trigger`: what set it off. `sendTo`: who it may write to without asking, as it is now. */
  | { kind: 'automation'; automationId: string; name: string; trigger: string; sendTo: () => string[] };

export interface SendCommandResponse {
  sessionId: string;
  interactionId: string;
  status: 'completed' | 'interrupted' | 'error';
  summary: string;
  /** The user answered no, and it stopped there. */
  declined?: boolean;
  /** Why a sign-in ended the task. */
  notSignedIn?: string;
  /** An automation needs the vault open; nothing was changed yet, so it can start again. */
  needsVault?: boolean;
  answerText?: string;
  ttfaMs: number;
  totalMs: number;
  actionsCount: number;
  /** The run ended without reaching the goal (step limit, repeated failures). */
  incomplete?: boolean;
  savedFiles?: string[];
  /** What `undoLastRun` can put back. */
  undoable?: string[];
  /** What the task changed; empty for an answer. */
  changes?: RunChange[];
  /** Something the user's answers have taught. */
  suggestion?: RuleSuggestion;
  usedProviderId?: ProviderId;
  usedModel?: string;
  usedModelLabel?: string;
  verifierModelLabel?: string;
  verified?: boolean;
  stepsExecuted?: number;
  failoverUsed?: boolean;
  failoverAttempts?: FailoverAttempt[];
  error?: string;
}

export interface ConfigureProviderRequest {
  id: ProviderId;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export type AutomationAction = 'on' | 'paused' | 'run' | 'remove';

export interface ChuteBridgeAPI {
  sendCommand: (req: SendCommandRequest) => Promise<SendCommandResponse>;
  /** `who`: whose voice said it, when Chute recognizes voices. */
  steerSession: (instruction: string, interruptCurrent?: boolean, who?: string) => Promise<{ ok: boolean; queued: boolean }>;
  /** `spoken`: said, not clicked or typed. */
  answerQuestion: (questionId: string, answer: string, spoken?: { who?: string }) => Promise<{ ok: boolean }>;
  interrupt: () => Promise<{ ok: boolean }>;
  /** Give control back to Chute after taking it; the click is the consent. */
  resumeControl: () => Promise<{ ok: boolean }>;
  /** Take control from Chute: interfering work pauses, background work is asked about. */
  takeControl: () => Promise<{ ok: boolean }>;
  /** Answer the background-work ask while the user has control. */
  setBackgroundWork: (allowed: boolean) => Promise<{ ok: boolean }>;
  /** Without an id: everything that can be put back. */
  undoLastRun: (changeId?: string) => Promise<UndoResult>;
  /** The user's own and learned rules; the built-in ones are in shared/rules.ts. */
  /** Who talks to Chute, and who was chosen by hand. A mistake is an `error`, a sentence for the user. */
  people: () => Promise<PeopleState>;
  savePerson: (person: MemberInput) => Promise<PeopleState | { error: string }>;
  removePerson: (id: string) => Promise<PeopleState | { error: string }>;
  choosePerson: (id: string | null) => Promise<PeopleState>;
  onPeopleChanged: (callback: (state: PeopleState) => void) => () => void;
  voices: (request: VoiceRequest) => Promise<VoiceReply>;
  /** What the microphone hears, 16 000 numbers a second. */
  /** Listening on this computer. Gives the state, and for `sense` whether that works. */
  listening: (req: ListeningRequest) => Promise<ListeningState | boolean>;
  onListening: (callback: (state: ListeningState) => void) => () => void;
  hearSense: (turn: string, samples: Float32Array) => void;
  /** Whether somebody speaks. Undefined: that cannot be heard any more. */
  onSensed: (callback: (turn: string, speaking: boolean | undefined) => void) => () => void;
  hearVoice: (turn: string, samples: Float32Array) => void;
  onVoiceHeard: (callback: (heard: VoiceHeard) => void) => () => void;
  onVoicesChanged: (callback: (state: VoiceState) => void) => () => void;
  wakeState: () => Promise<WakeState>;
  /** Start or stop waiting for the waking words. False: not possible now. */
  wakeListen: (on: boolean) => Promise<boolean>;
  /** The sound of the microphone, at 16 kHz. It stays on this computer. */
  hearWake: (samples: Float32Array) => void;
  onWoke: (callback: () => void) => () => void;
  onWakeChanged: (callback: (state: WakeState) => void) => () => void;
  /** Bring the bar in view without taking the keyboard, or put it away again. Tells whether it was hidden. */
  wakeShow: (on: boolean) => Promise<boolean>;
  /** One stretch of speech in another language. */
  translate: (said: { text: string; to: string; before?: string }) => Promise<{ ok: boolean; text: string; same?: boolean; error?: string }>;
  /** Writes the text of a transcript or translation to its document, over what it had before. Gives back where that is. */
  saveFollow: (what: Pick<Follow, 'mode' | 'startedAt'>, content: string) => Promise<{ path?: string; error?: string }>;
  /** Opens the document that was saved last. */
  openFollow: () => Promise<void>;
  /** Whether Chute can hear the sound of this computer here. */
  computerSound: () => Promise<boolean>;
  /** `volume`: of the original, from 0 to 1. */
  startComputerSound: (volume: number) => Promise<boolean>;
  stopComputerSound: () => Promise<void>;
  setOriginalVolume: (volume: number) => void;
  onComputerSound: (callback: (sound: Float32Array) => void) => () => void;
  onComputerSoundEnded: (callback: (problem: string) => void) => () => void;
  network: (request: NetworkRequest) => Promise<NetworkState>;
  /** Opens the page or shared folder of a service. */
  openService: (deviceId: string, index: number) => Promise<void>;
  onNetworkChanged: (callback: (state: NetworkState) => void) => () => void;
  /** Null when this Chute has no extension. */
  extension: (request: ExtensionSettingsRequest) => Promise<ExtensionInfo | null>;
  onExtensionChanged: (callback: (state: ExtensionInfo | null) => void) => () => void;
  permissions: () => Promise<PermissionsView>;
  savePermission: (rule: PermissionInput) => Promise<PermissionRule[]>;
  removePermission: (id: string) => Promise<PermissionRule[]>;
  /** The system's own window to choose a folder or file; undefined when nothing was chosen. */
  pickPath: (what: 'folder' | 'file') => Promise<string | undefined>;
  /** Where a file or folder that was dropped on Chute is. */
  pathOf: (file: File) => string;
  setGodMode: (on: 'hour' | 'forever' | 'off') => Promise<GodMode | null>;
  onGodMode: (callback: (god: GodMode | null) => void) => () => void;
  listRules: () => Promise<AppRule[]>;
  saveRule: (rule: RuleInput) => Promise<AppRule[]>;
  removeRule: (id: string) => Promise<AppRule[]>;
  answerRuleSuggestion: (id: string, yes: boolean) => Promise<AppRule[]>;
  getAutomations: () => Promise<AutomationState>;
  /** Starts it when it only tells or asks something; otherwise it becomes a proposal. `error` says why not. */
  proposeAutomation: (draft: Draft, who?: string) => Promise<{ startedId?: string; error?: string }>;
  acceptAutomation: (proposalId: string, draft: Draft) => Promise<{ error?: string }>;
  refuseAutomation: (proposalId: string) => Promise<void>;
  changeAutomation: (id: string, draft: Draft) => Promise<{ error?: string }>;
  automationAction: (id: string, action: AutomationAction) => Promise<void>;
  answerCard: (cardId: string, value: string) => Promise<void>;
  /** The user's answers to questions of automations, newest first. */
  listAnswers: () => Promise<JournalEntry[]>;
  removeAnswers: (ids: string[]) => Promise<JournalEntry[]>;
  /** Only a page can see the battery level. */
  reportBattery: (percent: number) => void;
  /** The vault answers itself, from its own process. A failure is a sentence for the user. */
  vault: <R extends VaultRequest>(request: R) => Promise<VaultReply<R['do'] & keyof VaultAnswers>>;
  /** While true, Chute's window is in nobody's screenshot. */
  vaultOnScreen: (on: boolean) => void;
  onVaultChanged: (cb: (state: VaultState) => void) => () => void;
  listShortcuts: () => Promise<TaskShortcut[]>;
  /** Saves a finished run under a name; a shortcut with the same name is replaced. */
  saveShortcut: (req: { name: string; sessionId: string; prompt: string }) => Promise<TaskShortcut[]>;
  deleteShortcut: (id: string) => Promise<TaskShortcut[]>;
  setMode: (mode: ExecutionModeId) => Promise<AppSettings>;
  cycleMode: () => Promise<AppSettings>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  listProviders: () => Promise<ProviderConfig[]>;
  configureProvider: (req: ConfigureProviderRequest) => Promise<ProviderConfig>;
  listProviderModels: (providerId: ProviderId, forceRefresh?: boolean) => Promise<ProviderModelOption[]>;
  testProvider: (providerId: ProviderId, model?: string) => Promise<ProviderTestResult>;
  getFailoverChain: () => Promise<FailoverChainEntry[]>;
  setFailoverChain: (chain: FailoverChainEntry[]) => Promise<FailoverChainEntry[]>;
  resetFailoverChain: () => Promise<FailoverChainEntry[]>;
  /** Of everybody; `of` says whose. */
  listMemories: () => Promise<MemoryItem[]>;
  shareMemory: (id: string, shared: boolean) => Promise<void>;
  addMemory: (req: { content: string; category?: MemoryCategory; appScope?: string; of?: string }) => Promise<MemoryItem>;
  deleteMemory: (id: string) => Promise<{ ok: boolean }>;
  listSkills: () => Promise<ChuteSkill[]>;
  saveSkill: (skill: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }) => Promise<ChuteSkill>;
  deleteSkill: (id: string) => Promise<{ ok: boolean }>;
  toggleSkill: (id: string, enabled: boolean) => Promise<ChuteSkill | null>;
  learnAppSkill: (req?: { appName?: string; goalHint?: string }) => Promise<ChuteSkill>;
  exportSkillJson: (id: string) => Promise<string>;
  importSkillJson: (jsonText: string) => Promise<ChuteSkill>;
  prepareShareSkill: (id: string) => Promise<SkillSharePreview>;
  skillHubAccount: () => Promise<SkillHubAccountState>;
  skillHubLogin: (req: { identifier: string; password: string }) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  skillHubSignup: (req: { email: string; handle: string; displayName: string; password: string }) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  skillHubLogout: () => Promise<{ ok: boolean }>;
  skillHubStartBrowserLogin: () => Promise<{ ok: boolean; code?: string; pollToken?: string; verificationUrl?: string; expiresAt?: number; error?: string }>;
  skillHubPollBrowserLogin: (req: { code: string; pollToken: string }) => Promise<{ ok: boolean; status: 'pending' | 'approved' | 'expired'; user?: SkillHubUser; error?: string }>;
  searchSkillHub: (req?: {
    query?: string;
    category?: SkillCategory | 'all';
    platform?: 'all' | 'darwin' | 'win32' | 'linux';
    sort?: 'popular' | 'stars' | 'newest';
    tag?: string;
  }) => Promise<{ ok: boolean; skills: ChuteSkill[]; total?: number; error?: string }>;
  starHubSkill: (id: string) => Promise<{ ok: boolean; starred?: boolean; stars?: number; needsAuth?: boolean; error?: string }>;
  publishSkillToHub: (
    id: string,
    overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
  ) => Promise<{ ok: boolean; skill?: ChuteSkill; needsAuth?: boolean; findings?: string[]; error?: string }>;
  installHubSkill: (skill: ChuteSkill) => Promise<ChuteSkill>;
  getLocalModelStatus: () => Promise<LocalModelRuntimeStatus>;
  getLocalModelCatalog: () => Promise<LocalModelCatalogItem[]>;
  downloadLocalModel: (tag: string) => Promise<{ ok: boolean; error?: string }>;
  cancelLocalModelDownload: (tag: string) => Promise<{ ok: boolean }>;
  deleteLocalModel: (tag: string) => Promise<{ ok: boolean; error?: string }>;
  useLocalModel: (tag: string) => Promise<{ ok: boolean; settings: AppSettings; chain: FailoverChainEntry[] }>;
  getOSCapabilities: () => Promise<OSCapabilities>;
  inspectA11yTree: () => Promise<A11ySnapshot>;
  getPermissions: () => Promise<PermissionState>;
  openPermissionSettings: (kind: 'accessibility' | 'screen') => Promise<{ ok: boolean }>;
  clearOverlay: () => Promise<{ ok: boolean }>;
  listSessions: (limit?: number) => Promise<SessionRecord[]>;
  listInteractions: (sessionId: string) => Promise<InteractionRecord[]>;
  listActionsForSession: (sessionId: string) => Promise<StoredActionRecord[]>;
  deleteSession: (sessionId: string) => Promise<{ ok: boolean }>;
  getMetricsSummary: () => Promise<ModeLatencySummary[]>;
  getNerdStats: (limit?: number) => Promise<NerdStatsSummary>;
  resizeHud: (height: number) => Promise<void>;
  setHudLevel: (level: HudDisplayLevel) => Promise<AppSettings>;
  toggleHideHud: () => Promise<void>;
  listTtsVoices: () => Promise<TtsVoiceOption[]>;
  listTtsProviders: () => Promise<TtsProviderMeta[]>;
  setTtsApiKey: (provider: TtsProviderId, apiKey: string) => Promise<TtsProviderMeta[]>;
  synthesizeSpeech: (req: {
    text: string;
    provider?: TtsProviderId;
    voice?: string;
    rate?: number;
    pitch?: number;
  }) => Promise<TtsSynthesizeResult>;
  transcribeAudio: (req: {
    audioBase64: string;
    mimeType: string;
    language?: string;
    engine?: SttProviderId;
    hint?: string;
    /** Only for words that show while somebody still talks. */
    live?: boolean;
  }) => Promise<SttTranscribeResult>;
  setCaption: (text: string | null, subtitle?: string, speaker?: 'user' | 'chute') => Promise<{ ok: boolean }>;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
  getUpdateState: () => Promise<UpdateState>;
  checkForUpdates: () => Promise<UpdateState>;
  downloadUpdate: () => Promise<UpdateState>;
  installUpdateNow: () => Promise<{ ok: boolean }>;
  quitChute: () => Promise<{ ok: boolean }>;
  listLearned: () => Promise<LearnedTask[]>;
  forgetLearned: (id: string) => Promise<LearnedTask[]>;
  getSystemIntegrationStatus: () => Promise<SystemIntegrationStatus>;
  setLaunchAtStartup: (enabled: boolean) => Promise<{ ok: boolean; enabled: boolean; error?: string }>;
  installSystemShortcuts: (options?: {
    createStartMenu?: boolean;
    createDesktop?: boolean;
  }) => Promise<{ ok: boolean; status: SystemIntegrationStatus; message: string }>;
  getMcpServerStatus: () => Promise<ChuteMcpServerStatus>;
  configureMcpServer: (req: { enabled?: boolean; port?: number }) => Promise<ChuteMcpServerStatus>;
  listMcpServers: () => Promise<McpServerRuntimeState[]>;
  addMcpServer: (req: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>) => Promise<McpServerRuntimeState>;
  deleteMcpServer: (id: string) => Promise<{ ok: boolean }>;
  connectMcpServer: (id: string) => Promise<McpServerRuntimeState>;
  disconnectMcpServer: (id: string) => Promise<McpServerRuntimeState>;
  callMcpTool: (req: {
    serverId: string;
    toolName: string;
    arguments?: Record<string, unknown>;
  }) => Promise<{ ok: boolean; content?: string; error?: string }>;
  listMcpTools: () => Promise<McpToolDefinition[]>;
  onSessionEvent: (cb: (event: SessionStreamEvent) => void) => () => void;
  onOverlayUpdate: (cb: (state: OverlayState) => void) => () => void;
  onLocalModelProgress: (cb: (progress: LocalModelDownloadProgress) => void) => () => void;
  onUpdateStatus: (cb: (state: UpdateState) => void) => () => void;
  onAutomationsChanged: (cb: (state: AutomationState) => void) => () => void;
  onSettingsUpdated: (cb: (settings: AppSettings) => void) => () => void;
}

declare global {
  interface Window {
    chute?: ChuteBridgeAPI;
  }
}
