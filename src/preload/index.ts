import { contextBridge, ipcRenderer } from 'electron';
import type {
  ConfigureProviderRequest,
  ChuteBridgeAPI,
  SendCommandRequest,
} from '../shared/ipc';
import type {
  AppSettings,
  ExecutionModeId,
  FailoverChainEntry,
  HudDisplayLevel,
  LocalModelDownloadProgress,
  OverlayState,
  SessionStreamEvent,
  TtsProviderId,
} from '../shared/types';

// Keep runtime channel strings self-contained so Electron sandboxed preload
// (sandbox: true) never performs relative require() calls at runtime.
const CHANNELS = {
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

const api: ChuteBridgeAPI = {
  sendCommand: (req: SendCommandRequest) => ipcRenderer.invoke(CHANNELS.SESSION_SEND, req),
  interrupt: () => ipcRenderer.invoke(CHANNELS.SESSION_INTERRUPT),
  setMode: (mode: ExecutionModeId) => ipcRenderer.invoke(CHANNELS.MODE_SET, mode),
  cycleMode: () => ipcRenderer.invoke(CHANNELS.MODE_CYCLE),
  getSettings: () => ipcRenderer.invoke(CHANNELS.SETTINGS_GET),
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke(CHANNELS.SETTINGS_UPDATE, patch),
  listProviders: () => ipcRenderer.invoke(CHANNELS.PROVIDER_LIST),
  configureProvider: (req: ConfigureProviderRequest) =>
    ipcRenderer.invoke(CHANNELS.PROVIDER_CONFIGURE, req),
  getFailoverChain: () => ipcRenderer.invoke(CHANNELS.FAILOVER_GET),
  setFailoverChain: (chain: FailoverChainEntry[]) =>
    ipcRenderer.invoke(CHANNELS.FAILOVER_SET, chain),
  resetFailoverChain: () => ipcRenderer.invoke(CHANNELS.FAILOVER_RESET),
  getLocalModelStatus: () => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_STATUS),
  getLocalModelCatalog: () => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_CATALOG),
  downloadLocalModel: (tag: string) => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_DOWNLOAD, tag),
  cancelLocalModelDownload: (tag: string) =>
    ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_CANCEL, tag),
  deleteLocalModel: (tag: string) => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_DELETE, tag),
  useLocalModel: (tag: string) => ipcRenderer.invoke(CHANNELS.LOCAL_MODELS_USE, tag),
  getOSCapabilities: () => ipcRenderer.invoke(CHANNELS.OS_CAPABILITIES),
  inspectA11yTree: () => ipcRenderer.invoke(CHANNELS.OS_INSPECT_TREE),
  clearOverlay: () => ipcRenderer.invoke(CHANNELS.OVERLAY_CLEAR),
  listSessions: (limit?: number) => ipcRenderer.invoke(CHANNELS.HISTORY_SESSIONS, limit),
  listInteractions: (sessionId: string) =>
    ipcRenderer.invoke(CHANNELS.HISTORY_INTERACTIONS, sessionId),
  getMetricsSummary: () => ipcRenderer.invoke(CHANNELS.METRICS_SUMMARY),
  resizeHud: (expandedOrHeight: boolean | number) =>
    ipcRenderer.invoke(CHANNELS.WINDOW_RESIZE_HUD, expandedOrHeight),
  setHudLevel: (level: HudDisplayLevel) =>
    ipcRenderer.invoke(CHANNELS.WINDOW_SET_HUD_LEVEL, level),
  toggleHideHud: () => ipcRenderer.invoke(CHANNELS.WINDOW_TOGGLE_HIDE),
  listTtsVoices: () => ipcRenderer.invoke(CHANNELS.TTS_VOICES),
  synthesizeSpeech: (req: { text: string; provider?: TtsProviderId; voice?: string; rate?: number }) =>
    ipcRenderer.invoke(CHANNELS.TTS_SYNTHESIZE, req),
  setCaption: (text: string | null, subtitle?: string) =>
    ipcRenderer.invoke(CHANNELS.OVERLAY_SET_CAPTION, text, subtitle),
  openExternal: (url: string) => ipcRenderer.invoke(CHANNELS.SYSTEM_OPEN_EXTERNAL, url),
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
};

contextBridge.exposeInMainWorld('chute', api);
