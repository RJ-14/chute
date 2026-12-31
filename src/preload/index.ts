import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ExtensionInfo } from '../shared/extensions';
import type {
  ConfigureProviderRequest,
  ChuteBridgeAPI,
  SendCommandRequest,
} from '../shared/ipc';
import type { AutomationState, Draft } from '../shared/automation';
import type { VaultRequest, VaultState } from '../shared/identity';
import type { NetworkState } from '../shared/network';
import type { MemberInput, PeopleState } from '../shared/people';
import type { GodMode } from '../shared/permissions';
import type { VoiceHeard, VoiceRequest, VoiceState } from '../shared/voice';
import type { WakeState } from '../shared/wake';
import type {
  AppSettings,
  ChuteSkill,
  ExecutionModeId,
  FailoverChainEntry,
  HudDisplayLevel,
  LocalModelDownloadProgress,
  McpServerConfig,
  MemoryCategory,
  OverlayState,
  ProviderId,
  SessionStreamEvent,
  SkillCategory,
  SttProviderId,
  TtsProviderId,
  UpdateState,
} from '../shared/types';

// Keep runtime channel strings self-contained so Electron sandboxed preload
// (sandbox: true) never performs relative require() calls at runtime.
const CHANNELS = {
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

const api: ChuteBridgeAPI = {
  sendCommand: (req: SendCommandRequest) => ipcRenderer.invoke(CHANNELS.SESSION_SEND, req),
  steerSession: (instruction: string, interruptCurrent?: boolean, who?: string) =>
    ipcRenderer.invoke(CHANNELS.SESSION_STEER, instruction, interruptCurrent, who),
  answerQuestion: (questionId: string, answer: string, spoken?: { who?: string }) =>
    ipcRenderer.invoke(CHANNELS.SESSION_ANSWER_QUESTION, questionId, answer, spoken),
  interrupt: () => ipcRenderer.invoke(CHANNELS.SESSION_INTERRUPT),
  resumeControl: () => ipcRenderer.invoke(CHANNELS.SESSION_RESUME),
  takeControl: () => ipcRenderer.invoke(CHANNELS.SESSION_TAKE_CONTROL),
  setBackgroundWork: (allowed: boolean) => ipcRenderer.invoke(CHANNELS.SESSION_BACKGROUND, allowed),
  undoLastRun: (changeId?: string) => ipcRenderer.invoke(CHANNELS.SESSION_UNDO, changeId),
  getAutomations: () => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_STATE),
  proposeAutomation: (draft: Draft, who?: string) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_PROPOSE, draft, who),
  acceptAutomation: (proposalId: string, draft: Draft) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_ACCEPT, proposalId, draft),
  refuseAutomation: (proposalId: string) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_REFUSE, proposalId),
  changeAutomation: (id: string, draft: Draft) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_CHANGE, id, draft),
  automationAction: (id, action) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_ACTION, id, action),
  answerCard: (cardId: string, value: string) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_ANSWER, cardId, value),
  listAnswers: () => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_JOURNAL),
  removeAnswers: (ids: string[]) => ipcRenderer.invoke(CHANNELS.AUTOMATIONS_FORGET, ids),
  reportBattery: (percent: number) => ipcRenderer.send(CHANNELS.AUTOMATIONS_BATTERY, percent),
  people: () => ipcRenderer.invoke(CHANNELS.PEOPLE_STATE),
  savePerson: (person: MemberInput) => ipcRenderer.invoke(CHANNELS.PEOPLE_SAVE, person),
  removePerson: (id: string) => ipcRenderer.invoke(CHANNELS.PEOPLE_REMOVE, id),
  choosePerson: (id: string | null) => ipcRenderer.invoke(CHANNELS.PEOPLE_CHOOSE, id),
  onPeopleChanged: (cb) => {
    const listener = (_: unknown, state: PeopleState) => cb(state);
    ipcRenderer.on(CHANNELS.PEOPLE_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.PEOPLE_CHANGED, listener);
  },
  voices: (request: VoiceRequest) => ipcRenderer.invoke(CHANNELS.VOICES_ASK, request),
  listening: (req) => ipcRenderer.invoke(CHANNELS.LISTENING, req),
  onListening: (cb) => {
    const listener = (_ev: Electron.IpcRendererEvent, state: Parameters<typeof cb>[0]) => cb(state);
    ipcRenderer.on(CHANNELS.LISTENING_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.LISTENING_CHANGED, listener);
  },
  hearSense: (turn: string, samples: Float32Array) => ipcRenderer.send(CHANNELS.SENSE_HEAR, turn, samples),
  onSensed: (cb) => {
    const listener = (_ev: Electron.IpcRendererEvent, turn: string, speaking: boolean | undefined) => cb(turn, speaking);
    ipcRenderer.on(CHANNELS.SENSED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.SENSED, listener);
  },
  hearVoice: (turn: string, samples: Float32Array) => ipcRenderer.send(CHANNELS.VOICES_HEAR, turn, samples),
  onVoiceHeard: (cb) => {
    const listener = (_: unknown, heard: VoiceHeard) => cb(heard);
    ipcRenderer.on(CHANNELS.VOICES_HEARD, listener);
    return () => ipcRenderer.removeListener(CHANNELS.VOICES_HEARD, listener);
  },
  onVoicesChanged: (cb) => {
    const listener = (_: unknown, state: VoiceState) => cb(state);
    ipcRenderer.on(CHANNELS.VOICES_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.VOICES_CHANGED, listener);
  },
  wakeState: () => ipcRenderer.invoke(CHANNELS.WAKE_STATE),
  wakeListen: (on: boolean) => ipcRenderer.invoke(CHANNELS.WAKE_LISTEN, on),
  hearWake: (samples: Float32Array) => ipcRenderer.send(CHANNELS.WAKE_HEAR, samples),
  onWoke: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(CHANNELS.WAKE_WOKE, listener);
    return () => ipcRenderer.removeListener(CHANNELS.WAKE_WOKE, listener);
  },
  onWakeChanged: (cb) => {
    const listener = (_: unknown, state: WakeState) => cb(state);
    ipcRenderer.on(CHANNELS.WAKE_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.WAKE_CHANGED, listener);
  },
  wakeShow: (on: boolean) => ipcRenderer.invoke(CHANNELS.WAKE_SHOW, on),
  translate: (said) => ipcRenderer.invoke(CHANNELS.FOLLOW_TRANSLATE, said),
  saveFollow: (what, content) => ipcRenderer.invoke(CHANNELS.FOLLOW_SAVE, what, content),
  openFollow: () => ipcRenderer.invoke(CHANNELS.FOLLOW_OPEN),
  computerSound: () => ipcRenderer.invoke(CHANNELS.SOUND_CAN),
  startComputerSound: (volume: number) => ipcRenderer.invoke(CHANNELS.SOUND_START, volume),
  stopComputerSound: () => ipcRenderer.invoke(CHANNELS.SOUND_STOP),
  setOriginalVolume: (volume: number) => ipcRenderer.send(CHANNELS.SOUND_VOLUME, volume),
  onComputerSound: (cb) => {
    const listener = (_: unknown, sound: Float32Array) => cb(sound);
    ipcRenderer.on(CHANNELS.SOUND_HEARD, listener);
    return () => ipcRenderer.removeListener(CHANNELS.SOUND_HEARD, listener);
  },
  onComputerSoundEnded: (cb) => {
    const listener = (_: unknown, problem: string) => cb(problem);
    ipcRenderer.on(CHANNELS.SOUND_ENDED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.SOUND_ENDED, listener);
  },
  network: (request) => ipcRenderer.invoke(CHANNELS.NETWORK_ASK, request),
  openService: (deviceId, index) => ipcRenderer.invoke(CHANNELS.NETWORK_OPEN, deviceId, index),
  onNetworkChanged: (cb) => {
    const listener = (_: unknown, state: NetworkState) => cb(state);
    ipcRenderer.on(CHANNELS.NETWORK_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.NETWORK_CHANGED, listener);
  },
  extension: (request) => ipcRenderer.invoke(CHANNELS.EXTENSION_SETTINGS, request),
  onExtensionChanged: (cb) => {
    const listener = (_: unknown, state: ExtensionInfo | null) => cb(state);
    ipcRenderer.on(CHANNELS.EXTENSION_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.EXTENSION_CHANGED, listener);
  },
  permissions: () => ipcRenderer.invoke(CHANNELS.PERMISSIONS_STATE),
  savePermission: (rule) => ipcRenderer.invoke(CHANNELS.PERMISSIONS_SAVE, rule),
  removePermission: (id: string) => ipcRenderer.invoke(CHANNELS.PERMISSIONS_REMOVE, id),
  pickPath: (what) => ipcRenderer.invoke(CHANNELS.PERMISSIONS_PICK, what),
  pathOf: (file) => webUtils.getPathForFile(file),
  setGodMode: (on) => ipcRenderer.invoke(CHANNELS.PERMISSIONS_GOD, on),
  onGodMode: (cb) => {
    const listener = (_: unknown, god: GodMode | null) => cb(god);
    ipcRenderer.on(CHANNELS.PERMISSIONS_GOD_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.PERMISSIONS_GOD_CHANGED, listener);
  },
  listRules: () => ipcRenderer.invoke(CHANNELS.RULES_LIST),
  saveRule: (rule) => ipcRenderer.invoke(CHANNELS.RULES_SAVE, rule),
  removeRule: (id: string) => ipcRenderer.invoke(CHANNELS.RULES_REMOVE, id),
  answerRuleSuggestion: (id: string, yes: boolean) => ipcRenderer.invoke(CHANNELS.RULES_SUGGESTION, id, yes),
  listShortcuts: () => ipcRenderer.invoke(CHANNELS.SHORTCUTS_LIST),
  saveShortcut: (req: { name: string; sessionId: string; prompt: string }) =>
    ipcRenderer.invoke(CHANNELS.SHORTCUTS_SAVE, req),
  deleteShortcut: (id: string) => ipcRenderer.invoke(CHANNELS.SHORTCUTS_DELETE, id),
  setMode: (mode: ExecutionModeId) => ipcRenderer.invoke(CHANNELS.MODE_SET, mode),
  cycleMode: () => ipcRenderer.invoke(CHANNELS.MODE_CYCLE),
  getSettings: () => ipcRenderer.invoke(CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke(CHANNELS.SETTINGS_UPDATE, patch),
  listProviders: () => ipcRenderer.invoke(CHANNELS.PROVIDER_LIST),
  configureProvider: (req: ConfigureProviderRequest) =>
    ipcRenderer.invoke(CHANNELS.PROVIDER_CONFIGURE, req),
  listProviderModels: (providerId: ProviderId, forceRefresh?: boolean) =>
    ipcRenderer.invoke(CHANNELS.PROVIDER_LIST_MODELS, providerId, forceRefresh),
  testProvider: (providerId: ProviderId, model?: string) =>
    ipcRenderer.invoke(CHANNELS.PROVIDER_TEST, providerId, model),
  getFailoverChain: () => ipcRenderer.invoke(CHANNELS.FAILOVER_GET),
  setFailoverChain: (chain: FailoverChainEntry[]) =>
    ipcRenderer.invoke(CHANNELS.FAILOVER_SET, chain),
  resetFailoverChain: () => ipcRenderer.invoke(CHANNELS.FAILOVER_RESET),
  listMemories: () => ipcRenderer.invoke(CHANNELS.MEMORY_LIST),
  shareMemory: (id: string, shared: boolean) => ipcRenderer.invoke(CHANNELS.MEMORY_SHARE, id, shared),
  addMemory: (req: { content: string; category?: MemoryCategory; appScope?: string; of?: string }) =>
    ipcRenderer.invoke(CHANNELS.MEMORY_ADD, req),
  deleteMemory: (id: string) => ipcRenderer.invoke(CHANNELS.MEMORY_DELETE, id),
  listSkills: () => ipcRenderer.invoke(CHANNELS.SKILLS_LIST),
  saveSkill: (skill: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }) =>
    ipcRenderer.invoke(CHANNELS.SKILLS_SAVE, skill),
  deleteSkill: (id: string) => ipcRenderer.invoke(CHANNELS.SKILLS_DELETE, id),
  toggleSkill: (id: string, enabled: boolean) => ipcRenderer.invoke(CHANNELS.SKILLS_TOGGLE, id, enabled),
  learnAppSkill: (req?: { appName?: string; goalHint?: string }) =>
    ipcRenderer.invoke(CHANNELS.SKILLS_LEARN, req),
  exportSkillJson: (id: string) => ipcRenderer.invoke(CHANNELS.SKILLS_EXPORT, id),
  importSkillJson: (jsonText: string) => ipcRenderer.invoke(CHANNELS.SKILLS_IMPORT, jsonText),
  prepareShareSkill: (id: string) => ipcRenderer.invoke(CHANNELS.SKILLS_PREPARE_SHARE, id),
  skillHubAccount: () => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_ACCOUNT),
  skillHubLogin: (req) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_LOGIN, req),
  skillHubSignup: (req) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_SIGNUP, req),
  skillHubLogout: () => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_LOGOUT),
  skillHubStartBrowserLogin: () => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_DEVICE_START),
  skillHubPollBrowserLogin: (req) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_DEVICE_POLL, req),
  searchSkillHub: (req?: {
    query?: string;
    category?: SkillCategory | 'all';
    platform?: 'all' | 'darwin' | 'win32' | 'linux';
    sort?: 'popular' | 'stars' | 'newest';
    tag?: string;
  }) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_SEARCH, req),
  starHubSkill: (id: string) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_STAR, id),
  publishSkillToHub: (
    id: string,
    overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
  ) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_PUBLISH, id, overrides),
  installHubSkill: (skill: ChuteSkill) => ipcRenderer.invoke(CHANNELS.SKILLS_HUB_INSTALL, skill),
  getLocalModelStatus: () => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_STATUS),
  getLocalModelCatalog: () => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_CATALOG),
  downloadLocalModel: (tag: string) => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_DOWNLOAD, tag),
  cancelLocalModelDownload: (tag: string) =>
    ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_CANCEL, tag),
  deleteLocalModel: (tag: string) => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_DELETE, tag),
  useLocalModel: (tag: string) => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_USE, tag),
  getOSCapabilities: () => ipcRenderer.invoke(CHANNELS.OS_CAPABILITIES),
  inspectA11yTree: () => ipcRenderer.invoke(CHANNELS.OS_INSPECT_TREE),
  getPermissions: () => ipcRenderer.invoke(CHANNELS.OS_PERMISSIONS),
  openPermissionSettings: (kind: 'accessibility' | 'screen') =>
    ipcRenderer.invoke(CHANNELS.OS_OPEN_PERMISSION, kind),
  clearOverlay: () => ipcRenderer.invoke(CHANNELS.OVERLAY_CLEAR),
  listSessions: (limit?: number) => ipcRenderer.invoke(CHANNELS.HISTORY_SESSIONS, limit),
  listInteractions: (sessionId: string) =>
    ipcRenderer.invoke(CHANNELS.HISTORY_INTERACTIONS, sessionId),
  listActionsForSession: (sessionId: string) =>
    ipcRenderer.invoke(CHANNELS.HISTORY_ACTIONS, sessionId),
  deleteSession: (sessionId: string) =>
    ipcRenderer.invoke(CHANNELS.HISTORY_DELETE_SESSION, sessionId),
  getMetricsSummary: () => ipcRenderer.invoke(CHANNELS.METRICS_SUMMARY),
  getNerdStats: (limit?: number) => ipcRenderer.invoke(CHANNELS.METRICS_NERD_STATS, limit),
  resizeHud: (height: number) => ipcRenderer.invoke(CHANNELS.WINDOW_RESIZE_HUD, height),
  setHudLevel: (level: HudDisplayLevel) =>
    ipcRenderer.invoke(CHANNELS.WINDOW_SET_HUD_LEVEL, level),
  toggleHideHud: () => ipcRenderer.invoke(CHANNELS.WINDOW_TOGGLE_HIDE),
  listTtsVoices: () => ipcRenderer.invoke(CHANNELS.TTS_VOICES),
  listTtsProviders: () => ipcRenderer.invoke(CHANNELS.TTS_PROVIDERS),
  setTtsApiKey: (provider: TtsProviderId, apiKey: string) =>
    ipcRenderer.invoke(CHANNELS.TTS_SET_KEY, provider, apiKey),
  synthesizeSpeech: (req: {
    text: string;
    provider?: TtsProviderId;
    voice?: string;
    rate?: number;
    pitch?: number;
  }) => ipcRenderer.invoke(CHANNELS.TTS_SYNTHESIZE, req),
  transcribeAudio: (req: {
    audioBase64: string;
    mimeType: string;
    language?: string;
    engine?: SttProviderId;
    hint?: string;
    live?: boolean;
  }) => ipcRenderer.invoke(CHANNELS.TTS_TRANSCRIBE, req),
  setCaption: (text: string | null, subtitle?: string, speaker?: 'user' | 'chute') =>
    ipcRenderer.invoke(CHANNELS.OVERLAY_SET_CAPTION, text, subtitle, speaker),
  openExternal: (url: string) => ipcRenderer.invoke(CHANNELS.SYSTEM_OPEN_EXTERNAL, url),
  getUpdateState: () => ipcRenderer.invoke(CHANNELS.UPDATER_GET_STATE),
  checkForUpdates: () => ipcRenderer.invoke(CHANNELS.UPDATER_CHECK),
  downloadUpdate: () => ipcRenderer.invoke(CHANNELS.UPDATER_DOWNLOAD),
  installUpdateNow: () => ipcRenderer.invoke(CHANNELS.UPDATER_INSTALL),
  quitChute: () => ipcRenderer.invoke(CHANNELS.APP_QUIT),
  listLearned: () => ipcRenderer.invoke(CHANNELS.LEARNED_LIST),
  forgetLearned: (id: string) => ipcRenderer.invoke(CHANNELS.LEARNED_FORGET, id),
  getSystemIntegrationStatus: () => ipcRenderer.invoke(CHANNELS.SYSTEM_INTEGRATION_STATUS),
  setLaunchAtStartup: (enabled: boolean) => ipcRenderer.invoke(CHANNELS.SYSTEM_SET_STARTUP, enabled),
  installSystemShortcuts: (options?: { createStartMenu?: boolean; createDesktop?: boolean }) =>
    ipcRenderer.invoke(CHANNELS.SYSTEM_INSTALL_SHORTCUTS, options),
  getMcpServerStatus: () => ipcRenderer.invoke(CHANNELS.MCP_SERVER_STATUS),
  configureMcpServer: (req: { enabled?: boolean; port?: number }) =>
    ipcRenderer.invoke(CHANNELS.MCP_SERVER_CONFIGURE, req),
  listMcpServers: () => ipcRenderer.invoke(CHANNELS.MCP_CLIENT_LIST),
  addMcpServer: (req: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>) =>
    ipcRenderer.invoke(CHANNELS.MCP_CLIENT_ADD, req),
  deleteMcpServer: (id: string) => ipcRenderer.invoke(CHANNELS.MCP_CLIENT_DELETE, id),
  connectMcpServer: (id: string) => ipcRenderer.invoke(CHANNELS.MCP_CLIENT_CONNECT, id),
  disconnectMcpServer: (id: string) => ipcRenderer.invoke(CHANNELS.MCP_CLIENT_DISCONNECT, id),
  callMcpTool: (req: { serverId: string; toolName: string; arguments?: Record<string, unknown> }) =>
    ipcRenderer.invoke(CHANNELS.MCP_CLIENT_CALL_TOOL, req),
  listMcpTools: () => ipcRenderer.invoke(CHANNELS.MCP_CLIENT_TOOLS),
  onSessionEvent: (cb: (event: SessionStreamEvent) => void) => {
    const listener = (_: unknown, payload: SessionStreamEvent) => cb(payload);
    ipcRenderer.on(CHANNELS.SESSION_EVENT, listener);
    return () => ipcRenderer.removeListener(CHANNELS.SESSION_EVENT, listener);
  },
  onOverlayUpdate: (cb: (state: OverlayState) => void) => {
    const listener = (_: unknown, payload: OverlayState) => cb(payload);
    ipcRenderer.on(CHANNELS.OVERLAY_UPDATE, listener);
    return () => ipcRenderer.removeListener(CHANNELS.OVERLAY_UPDATE, listener);
  },
  onLocalModelProgress: (cb: (progress: LocalModelDownloadProgress) => void) => {
    const listener = (_: unknown, payload: LocalModelDownloadProgress) => cb(payload);
    ipcRenderer.on(CHANNELS.LOCAL_MODELS_PROGRESS, listener);
    return () => ipcRenderer.removeListener(CHANNELS.LOCAL_MODELS_PROGRESS, listener);
  },
  onUpdateStatus: (cb: (state: UpdateState) => void) => {
    const listener = (_: unknown, payload: UpdateState) => cb(payload);
    ipcRenderer.on(CHANNELS.UPDATER_STATUS, listener);
    return () => ipcRenderer.removeListener(CHANNELS.UPDATER_STATUS, listener);
  },
  onAutomationsChanged: (cb: (state: AutomationState) => void) => {
    const listener = (_: unknown, payload: AutomationState) => cb(payload);
    ipcRenderer.on(CHANNELS.AUTOMATIONS_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.AUTOMATIONS_CHANGED, listener);
  },
  vault: ((request: VaultRequest) => ipcRenderer.invoke(CHANNELS.VAULT_ASK, request)) as ChuteBridgeAPI['vault'],
  vaultOnScreen: (on: boolean) => ipcRenderer.send(CHANNELS.VAULT_ON_SCREEN, on),
  onVaultChanged: (cb: (state: VaultState) => void) => {
    const listener = (_: unknown, payload: VaultState) => cb(payload);
    ipcRenderer.on(CHANNELS.VAULT_CHANGED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.VAULT_CHANGED, listener);
  },
  onSettingsUpdated: (cb: (settings: AppSettings) => void) => {
    const listener = (_: unknown, payload: AppSettings) => cb(payload);
    ipcRenderer.on(CHANNELS.SETTINGS_UPDATED, listener);
    return () => ipcRenderer.removeListener(CHANNELS.SETTINGS_UPDATED, listener);
  },
};

contextBridge.exposeInMainWorld('chute', api);
