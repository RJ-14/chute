import {
  A11ySnapshot,
  AppSettings,
  ExecutionModeId,
  FailoverAttempt,
  FailoverChainEntry,
  HudDisplayLevel,
  InteractionRecord,
  LocalModelCatalogItem,
  LocalModelDownloadProgress,
  LocalModelRuntimeStatus,
  ModeLatencySummary,
  OSCapabilities,
  OverlayState,
  ProviderConfig,
  ProviderId,
  SessionRecord,
  SessionStreamEvent,
  TtsProviderId,
  TtsSynthesizeResult,
  TtsVoiceOption,
} from './types';

export const IPC_CHANNELS = {
  SESSION_SEND: 'freefall:session:send',
  SESSION_INTERRUPT: 'freefall:session:interrupt',
  SESSION_EVENT: 'freefall:session:event',
  MODE_SET: 'freefall:mode:set',
  MODE_CYCLE: 'freefall:mode:cycle',
  SETTINGS_GET: 'freefall:settings:get',
  SETTINGS_UPDATE: 'freefall:settings:update',
  PROVIDER_LIST: 'freefall:provider:list',
  PROVIDER_CONFIGURE: 'freefall:provider:configure',
  FAILOVER_GET: 'freefall:failover:get',
  FAILOVER_SET: 'freefall:failover:set',
  FAILOVER_RESET: 'freefall:failover:reset',
  LOCAL_MODELS_STATUS: 'freefall:local-models:status',
  LOCAL_MODELS_CATALOG: 'freefall:local-models:catalog',
  LOCAL_MODELS_DOWNLOAD: 'freefall:local-models:download',
  LOCAL_MODELS_CANCEL: 'freefall:local-models:cancel',
  LOCAL_MODELS_DELETE: 'freefall:local-models:delete',
  LOCAL_MODELS_USE: 'freefall:local-models:use',
  LOCAL_MODELS_PROGRESS: 'freefall:local-models:progress',
  OS_CAPABILITIES: 'freefall:os:capabilities',
  OS_INSPECT_TREE: 'freefall:os:inspect-tree',
  OVERLAY_UPDATE: 'freefall:overlay:update',
  OVERLAY_CLEAR: 'freefall:overlay:clear',
  HISTORY_SESSIONS: 'freefall:history:sessions',
  HISTORY_INTERACTIONS: 'freefall:history:interactions',
  METRICS_SUMMARY: 'freefall:metrics:summary',
  WINDOW_RESIZE_HUD: 'freefall:window:resize-hud',
  WINDOW_SET_HUD_LEVEL: 'freefall:window:set-hud-level',
  WINDOW_TOGGLE_HIDE: 'freefall:window:toggle-hide',
  TTS_VOICES: 'freefall:tts:voices',
  TTS_SYNTHESIZE: 'freefall:tts:synthesize',
  OVERLAY_SET_CAPTION: 'freefall:overlay:set-caption',
  SYSTEM_OPEN_EXTERNAL: 'freefall:system:open-external',
} as const;

export interface SendCommandRequest {
  sessionId?: string;
  prompt: string;
  mode?: ExecutionModeId;
  screenshotBase64?: string;
  dryRun?: boolean;
}

export interface SendCommandResponse {
  sessionId: string;
  interactionId: string;
  status: 'completed' | 'interrupted' | 'error';
  summary: string;
  answerText?: string;
  ttfaMs: number;
  totalMs: number;
  actionsCount: number;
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

export interface FreefallBridgeAPI {
  sendCommand: (req: SendCommandRequest) => Promise<SendCommandResponse>;
  interrupt: () => Promise<{ ok: boolean }>;
  setMode: (mode: ExecutionModeId) => Promise<AppSettings>;
  cycleMode: () => Promise<AppSettings>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  listProviders: () => Promise<ProviderConfig[]>;
  configureProvider: (req: ConfigureProviderRequest) => Promise<ProviderConfig>;
  getFailoverChain: () => Promise<FailoverChainEntry[]>;
  setFailoverChain: (chain: FailoverChainEntry[]) => Promise<FailoverChainEntry[]>;
  resetFailoverChain: () => Promise<FailoverChainEntry[]>;
  getLocalModelStatus: () => Promise<LocalModelRuntimeStatus>;
  getLocalModelCatalog: () => Promise<LocalModelCatalogItem[]>;
  downloadLocalModel: (tag: string) => Promise<{ ok: boolean; error?: string }>;
  cancelLocalModelDownload: (tag: string) => Promise<{ ok: boolean }>;
  deleteLocalModel: (tag: string) => Promise<{ ok: boolean; error?: string }>;
  useLocalModel: (tag: string) => Promise<{ ok: boolean; settings: AppSettings; chain: FailoverChainEntry[] }>;
  getOSCapabilities: () => Promise<OSCapabilities>;
  inspectA11yTree: () => Promise<A11ySnapshot>;
  clearOverlay: () => Promise<{ ok: boolean }>;
  listSessions: (limit?: number) => Promise<SessionRecord[]>;
  listInteractions: (sessionId: string) => Promise<InteractionRecord[]>;
  getMetricsSummary: () => Promise<ModeLatencySummary[]>;
  resizeHud: (expandedOrHeight: boolean | number) => Promise<void>;
  setHudLevel: (level: HudDisplayLevel) => Promise<AppSettings>;
  toggleHideHud: () => Promise<void>;
  listTtsVoices: () => Promise<TtsVoiceOption[]>;
  synthesizeSpeech: (req: { text: string; provider?: TtsProviderId; voice?: string; rate?: number }) => Promise<TtsSynthesizeResult>;
  setCaption: (text: string | null, subtitle?: string) => Promise<{ ok: boolean }>;
  openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>;
  onSessionEvent: (cb: (event: SessionStreamEvent) => void) => () => void;
  onOverlayUpdate: (cb: (state: OverlayState) => void) => () => void;
  onLocalModelProgress: (cb: (progress: LocalModelDownloadProgress) => void) => () => void;
}

declare global {
  interface Window {
    freefall?: FreefallBridgeAPI;
  }
}
