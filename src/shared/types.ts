export type ExecutionModeId = 'hybrid' | 'live-stream' | 'fast-path';

export type ProviderId =
  | 'gemini-live'
  | 'groq-free'
  | 'openrouter-free'
  | 'github-free'
  | 'openai-realtime'
  | 'anthropic'
  | 'ollama-local'
  | 'demo-instant';

export type SessionStatus =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'acting'
  | 'speaking'
  | 'interrupted'
  | 'error';

export type OSPlatform = 'win32' | 'darwin' | 'linux';

export interface ModeDefinition {
  id: ExecutionModeId;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  usesVideoStream: boolean;
  usesAccessibilityTree: boolean;
  usesAudioStream: boolean;
  targetFps: number;
  estimatedTtfaMs: number;
  shortcut: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface A11yNode {
  id: string;
  role: string;
  name: string;
  value?: string;
  bounds: BoundingBox;
  focused?: boolean;
  enabled?: boolean;
}

export interface OpenWindowInfo {
  title: string;
  processName: string;
  bounds?: BoundingBox;
}

export interface A11ySnapshot {
  platform: OSPlatform;
  windowTitle: string;
  processName: string;
  capturedAt: number;
  captureDurationMs: number;
  nodes: A11yNode[];
  openWindows?: OpenWindowInfo[];
}

export type ComputerAction =
  | { type: 'move'; x: number; y: number; label?: string }
  | { type: 'click'; x: number; y: number; button?: 'left' | 'right' | 'double'; elementId?: string; label?: string }
  | { type: 'type'; text: string; pressEnter?: boolean }
  | { type: 'hotkey'; keys: string[] }
  | { type: 'scroll'; x: number; y: number; deltaY: number }
  | { type: 'focus_window'; appName: string; titleContains?: string }
  | { type: 'open_url'; url: string; browser?: string }
  | { type: 'annotate'; bounds: BoundingBox; label: string; color?: string }
  | { type: 'highlight_element'; elementId: string; label?: string }
  | { type: 'wait'; ms: number }
  | { type: 'speak'; text: string };

export interface ExecutedActionRecord {
  id: string;
  action: ComputerAction;
  status: 'pending' | 'executed' | 'simulated' | 'blocked' | 'aborted' | 'failed';
  durationMs: number;
  error?: string;
  timestamp: number;
}

export interface OverlayAnnotation {
  id: string;
  bounds: BoundingBox;
  label: string;
  color: string;
  createdAt: number;
}

export type HudDisplayLevel = 'full' | 'compact' | 'edge-pill';

export type TtsProviderId = 'edge-neural' | 'local-kokoro' | 'system-natural' | 'openai-tts';

export interface TtsVoiceOption {
  id: string;
  name: string;
  locale: string;
  provider: TtsProviderId;
  style: string;
  isFree: boolean;
}

export interface TtsSynthesizeResult {
  ok: boolean;
  providerUsed: TtsProviderId;
  audioBase64?: string;
  mimeType?: string;
  fallbackToSystem?: boolean;
  voiceId?: string;
  error?: string;
}

export interface LiveCaptionState {
  id: string;
  text: string;
  subtitle?: string;
  mode: ExecutionModeId;
  visible: boolean;
  updatedAt: number;
}

export interface OverlayState {
  active: boolean;
  mode: ExecutionModeId;
  status: SessionStatus;
  cursor: {
    visible: boolean;
    x: number;
    y: number;
    clicking: boolean;
    label?: string;
  };
  annotations: OverlayAnnotation[];
  caption?: LiveCaptionState;
}

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  model: string;
  baseUrl?: string;
  apiKeyUrl?: string;
  keyHint?: string;
  hasApiKey: boolean;
  isFreeTier: boolean;
  requiresApiKey: boolean;
  supportsLiveAudioVideo: boolean;
  supportsFastPath: boolean;
}

export interface FailoverChainEntry {
  id: string;
  providerId: ProviderId;
  model: string;
  label: string;
  tier: 'free-cloud' | 'local' | 'heuristic' | 'paid';
  competenceRank: number; // 1 = highest competence
  enabled: boolean;
  baseUrl?: string;
}

export interface FailoverAttempt {
  entryId: string;
  providerId: ProviderId;
  model: string;
  label: string;
  status: 'succeeded' | 'failed' | 'skipped';
  latencyMs: number;
  reason?: string;
}

export interface LocalModelCatalogItem {
  tag: string;
  name: string;
  sizeLabel: string;
  competenceTier: 'high' | 'balanced' | 'vision' | 'fast' | 'ultra-light';
  supportsVision: boolean;
  description: string;
  installed?: boolean;
  sizeBytes?: number;
}

export interface LocalModelRuntimeStatus {
  available: boolean;
  baseUrl: string;
  installedModels: Array<{
    name: string;
    sizeBytes: number;
    modifiedAt?: string;
  }>;
  activeLocalModel: string;
  error?: string;
}

export interface LocalModelDownloadProgress {
  tag: string;
  status: 'starting' | 'downloading' | 'verifying' | 'completed' | 'error' | 'cancelled';
  message: string;
  completedBytes?: number;
  totalBytes?: number;
  percent: number;
}

export interface AppSettings {
  activeMode: ExecutionModeId;
  activeProvider: ProviderId;
  autoFailover: boolean;
  verifierEnabled: boolean;
  verifierProvider: ProviderId | 'auto';
  maxAgentSteps: number;
  dryRun: boolean;
  guardrailsEnabled: boolean;
  voiceFeedback: boolean;
  liveCaptionsEnabled: boolean;
  hudLevel: HudDisplayLevel;
  ttsProvider: TtsProviderId;
  ttsVoice: string;
  ttsRate: number;
  ttsLocalBaseUrl: string;
  targetFps: number;
  globalHotkey: string;
  modeCycleHotkey: string;
}

export interface SessionRecord {
  id: string;
  title: string;
  fullPrompt?: string;
  mode: ExecutionModeId;
  provider: ProviderId;
  createdAt: number;
  updatedAt: number;
}

export interface InteractionRecord {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  modeUsed: ExecutionModeId;
  latencyMs: number;
  createdAt: number;
}

export interface ModeLatencySummary {
  mode: ExecutionModeId;
  runs: number;
  avgTtfaMs: number;
  avgTotalMs: number;
  p95TtfaMs: number;
}

export interface OSCapabilities {
  platform: OSPlatform;
  driverName: string;
  supportsA11yTree: boolean;
  supportsInputControl: boolean;
  supportsScreenCapture: boolean;
  notes: string;
}

export interface SessionStreamEvent {
  sessionId: string;
  interactionId?: string;
  status: SessionStatus;
  mode: ExecutionModeId;
  message?: string;
  answerText?: string;
  ttfaMs?: number;
  totalMs?: number;
  action?: ExecutedActionRecord;
  a11yCount?: number;
  usedModelLabel?: string;
  verifierModelLabel?: string;
  verified?: boolean;
  failoverUsed?: boolean;
  failoverAttempts?: FailoverAttempt[];
  timestamp: number;
}
