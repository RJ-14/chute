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
  SESSION_SEND: 'chute:session:send',
  SESSION_INTERRUPT: 'chute:session:interrupt',
  SESSION_EVENT: 'chute:session:event',
  MODE_SET: 'chute:mode:set',
  MODE_CYCLE: 'chute:mode:cycle',
  SETTINGS_GET: 'chute:settings:get',
  SETTINGS_UPDATE: 'chute:settings:update',
  PROVIDER_LIST: 'chute:provider:list',
  PROVIDER_CONFIGURE: 'chute:provider:configure',
  FAILOVER_GET: 'chute:failover:get',
  FAILOVER_SET: 'chute:failover:set',
  FAILOVER_RESET: 'chute:failover:reset',
  LOCAL_MODELS_STATUS: 'chute:local-models:status',
  LOCAL_MODELS_CATALOG: 'chute:local-models:catalog',
  LOCAL_MODELS_DOWNLOAD: 'chute:local-models:download',
  LOCAL_MODELS_CANCEL: 'chute:local-models:cancel',
  LOCAL_MODELS_DELETE: 'chute:local-models:delete',
  LOCAL_MODELS_USE: 'chute:local-models:use',
  LOCAL_MODELS_PROGRESS: 'chute:local-models:progress',
  OS_CAPABILITIES: 'chute:os:capabilities',
  OS_INSPECT_TREE: 'chute:os:inspect-tree',
  OVERLAY_UPDATE: 'chute:overlay:update',
  OVERLAY_CLEAR: 'chute:overlay:clear',
  HISTORY_SESSIONS: 'chute:history:sessions',
  HISTORY_INTERACTIONS: 'chute:history:interactions',
  METRICS_SUMMARY: 'chute:metrics:summary',
  WINDOW_RESIZE_HUD: 'chute:window:resize-hud',
  WINDOW_SET_HUD_LEVEL: 'chute:window:set-hud-level',
  WINDOW_TOGGLE_HIDE: 'chute:window:toggle-hide',
  TTS_VOICES: 'chute:tts:voices',
  TTS_SYNTHESIZE: 'chute:tts:synthesize',
  OVERLAY_SET_CAPTION: 'chute:overlay:set-caption',
  SYSTEM_OPEN_EXTERNAL: 'chute:system:open-external',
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

export interface ChuteBridgeAPI {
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
    chute?: ChuteBridgeAPI;
  }
}
