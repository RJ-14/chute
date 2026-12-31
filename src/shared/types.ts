import type { PowerAction } from './automation';
import type { PersonKey } from './person';
import type { SavedLevel } from './permissions';
import type { RuleSuggestion } from './rules';
import type { MicSettings } from './micFilters';

export type ExecutionModeId = 'hybrid' | 'live-stream' | 'fast-path';

export type ProviderId =
  | 'opencode-go'
  | 'opencode-zen'
  | 'gemini-live'
  | 'gemini-pro'
  | 'groq-free'
  | 'openrouter-free'
  | 'github-free'
  | 'openai-realtime'
  | 'anthropic'
  | 'deepseek'
  | 'xai-grok'
  | 'mistral'
  | 'perplexity'
  | 'together'
  | 'cerebras'
  | 'sambanova'
  | 'fireworks'
  | 'hyperbolic'
  | 'novita'
  | 'deepinfra'
  | 'custom-openai'
  | 'ollama-local'
  | 'demo-instant';

export type VerbosityLevel = 'minimal' | 'normal' | 'detailed';

export type MemoryCategory = 'preference' | 'fact' | 'app-note' | 'workflow';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  appScope?: string;
  /** Whose it is: a member, or `shared`. Nothing for the owner; see shared/people.ts. */
  of?: string;
  createdAt: number;
  updatedAt: number;
}

export type SkillCategory = 'creative' | 'browser' | 'game' | 'productivity' | 'dev' | 'other';

export interface SkillShortcut {
  keys: string;
  action: string;
}

export type SkillVariableType = 'text' | 'number' | 'url' | 'path';

export interface SkillVariable {
  name: string;
  label: string;
  description?: string;
  type?: SkillVariableType;
  defaultValue?: string;
  required?: boolean;
}

export type SkillStepActionHint =
  | 'click'
  | 'type'
  | 'hotkey'
  | 'drag'
  | 'scroll'
  | 'open_url'
  | 'wait'
  | 'verify'
  | 'custom';

export interface SkillStep {
  id: string;
  /** Execution order (ascending; lower runs first). */
  order: number;
  title: string;
  instruction: string;
  actionHint?: SkillStepActionHint;
  /** Optional delay before starting this step (ms, 0..30000). */
  waitBeforeMs?: number;
  /** Optional delay after completing this step (ms, 0..30000). */
  waitAfterMs?: number;
  /** Optional per-step timeout budget (ms). */
  timeoutMs?: number;
  /** Retries allowed if this step fails (0..5). */
  retries?: number;
  /** How to handle a failure in this step. */
  onError?: 'stop' | 'skip' | 'retry' | 'ask_user';
  /** Pause and ask the user before carrying out this step. */
  requiresConfirm?: boolean;
  /** Expected visual or state post-condition before moving to the next step. */
  expect?: string;
}

export interface SkillTriggers {
  urlPatterns?: string[];
  windowTitles?: string[];
  keywords?: string[];
}

export interface SkillHubUser {
  id: string;
  handle: string;
  displayName: string;
  email?: string;
  avatarUrl?: string;
  githubLogin?: string;
}

export interface SkillHubAccountState {
  signedIn: boolean;
  user: SkillHubUser | null;
  githubEnabled: boolean;
  hubUrl: string;
}

export interface SkillSharePreview {
  skillId: string;
  cleaned: ChuteSkill;
  findings: string[];
  defaultShare: boolean;
}

export interface ChuteSkill {
  id: string;
  slug: string;
  name: string;
  appName: string;
  platform: 'all' | OSPlatform;
  category: SkillCategory;
  description: string;
  instructions: string;
  shortcuts: SkillShortcut[];
  uiHints?: string[];
  /** Execution and matching priority (1..100, default 50). Higher wins ties. */
  priority?: number;
  triggers?: SkillTriggers;
  variables?: SkillVariable[];
  /** Ordered multi-step task workflow with wait times, retries, and post-conditions. */
  steps?: SkillStep[];
  tags?: string[];
  author: string;
  authorHandle?: string;
  version: string;
  enabled: boolean;
  source: 'builtin' | 'learned' | 'community' | 'imported';
  downloads?: number;
  stars?: number;
  starred?: boolean;
  verified?: boolean;
  hubId?: string;
  createdAt: number;
  updatedAt: number;
}

export type SessionStatus =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'acting'
  | 'question'
  | 'paused'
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
  /** Only for check boxes and radio buttons. */
  checked?: boolean;
  enabled?: boolean;
}

export interface OpenWindowInfo {
  /** A rule of the user hides it; the title is left out. */
  hidden?: boolean;
  title: string;
  processName: string;
  bounds?: BoundingBox;
}

export type CoordSpace = 'screen' | 'image' | 'norm1000';

export interface PermissionState {
  /** False on systems that do not ask for permissions at all. */
  required: boolean;
  accessibility: boolean;
  screen: boolean;
}

export interface ScreenGeometry {
  screenWidth: number;
  screenHeight: number;
  imageWidth: number;
  imageHeight: number;
  scaleFactor: number;
  originX?: number;
  originY?: number;
}

export interface A11ySnapshot {
  /** A rule of the user hides this app: there is nothing here but its name. */
  hidden?: boolean;
  platform: OSPlatform;
  windowTitle: string;
  processName: string;
  capturedAt: number;
  captureDurationMs: number;
  nodes: A11yNode[];
  openWindows?: OpenWindowInfo[];
  activeUrl?: string;
  /** The folder a file manager, or a window to open or save, shows. Decides about permissions; a model does not get it. */
  folder?: string;
  isForeground?: boolean;
  windowBounds?: BoundingBox;
  screen?: { width: number; height: number; scaleFactor?: number };
  /** The OS refused accessibility access, so an empty node list says nothing about the window. */
  accessibilityDenied?: boolean;
  /** Why inspection failed, when it did. */
  error?: string;
}

export type ComputerAction =
  | { type: 'move'; x: number; y: number; coordSpace?: CoordSpace; label?: string }
  | {
      type: 'click';
      x: number;
      y: number;
      coordSpace?: CoordSpace;
      button?: 'left' | 'right' | 'double';
      elementId?: string;
      label?: string;
    }
  | {
      type: 'drag';
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      coordSpace?: CoordSpace;
      durationMs?: number;
      label?: string;
    }
  | { type: 'key_hold'; key: string; durationMs: number }
  | { type: 'type'; text: string; pressEnter?: boolean }
  | { type: 'hotkey'; keys: string[] }
  /** Plays 2048 by itself with the arrow keys. `board`: the four rows as the model sees them, 0 for empty. */
  | { type: 'play_2048'; board: unknown; goal?: number }
  | { type: 'scroll'; x: number; y: number; deltaY: number; coordSpace?: CoordSpace }
  | { type: 'focus_window'; appName: string; titleContains?: string }
  | { type: 'open_url'; url: string; browser?: string }
  | { type: 'fetch_url'; url: string; label?: string }
  | { type: 'clipboard_write'; text: string }
  | { type: 'save_document'; filename: string; content: string; format?: 'md' | 'txt' | 'json'; openAfterSave?: boolean }
  | { type: 'open_file'; path: string; label?: string }
  | { type: 'remember'; content: string; category?: MemoryCategory; appScope?: string }
  | { type: 'annotate'; bounds: BoundingBox; coordSpace?: CoordSpace; label: string; color?: string }
  /** Crops a part of the screen up close for the next step, optionally with an image-coordinate grid. */
  | { type: 'look_closer'; x: number; y: number; width: number; height: number; coordSpace?: CoordSpace; grid?: boolean; label?: string }
  | { type: 'highlight_element'; elementId: string; label?: string }
  | { type: 'wait'; ms: number }
  | { type: 'speak'; text: string }
  | {
      type: 'ask_user';
      question: string;
      context?: string;
      kind?: 'confirm' | 'choice' | 'input';
      suggestions?: string[];
    }
  | {
      type: 'mcp_call';
      serverId: string;
      toolName: string;
      arguments?: Record<string, unknown>;
      label?: string;
    }
  /** Something for later; read and checked by shared/automation.ts. */
  | { type: 'automate'; when: unknown; onlyIf?: unknown; steps: unknown; oneTime?: boolean; sendTo?: unknown }
  | { type: 'power'; what: PowerAction }
  /** Sign in on the screen in front. `as`: words of the user that say which login, such as "work". */
  | { type: 'sign_in'; as?: string }
  /** Make an account on the form in front, for an identity of the user. */
  | { type: 'sign_up' };

export type McpTransportType = 'stdio' | 'http';

export interface McpToolDefinition {
  serverId: string;
  serverName: string;
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransportType;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface McpServerRuntimeState {
  config: McpServerConfig;
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  tools: McpToolDefinition[];
  error?: string;
  lastConnectedAt?: number;
}

export interface ChuteMcpServerStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  endpointUrl: string;
  toolsCount: number;
  error?: string;
}

export interface AgentQuestion {
  id: string;
  sessionId: string;
  question: string;
  context?: string;
  /** 'approval': Chute wants to send, publish, pay or delete something and waits for a yes. */
  kind: 'confirm' | 'choice' | 'input' | 'approval' | 'signin';
  suggestions: string[];
  createdAt: number;
  /** Asks for a permission or an approval, so not every voice may say yes. */
  leave?: true;
  /** The suggestions that save a rule. Those are only for whoever sits at the computer. */
  lasting?: string[];
  /** Whose task it is, when that is not the owner. */
  by?: string;
  approval?: {
    risk: 'send' | 'publish' | 'pay' | 'delete' | 'signin' | 'act';
    /** The app it happens in. */
    app?: string;
    /** The text that is about to go out; the user can change it. */
    draft?: string;
  };
  signIn?: SignInAsk;
}

/** One question of a sign-in. The answer is one of the words in SIGN_IN_ANSWER or the id of a login, never anything secret. */
export type SignInAsk = { place: string; note?: string } & (
  /** `once`: asked for somebody other than the owner, so there is no "always". */
  | { step: 'allow'; as: string; once?: true }
  | { step: 'choose'; options: Array<{ id: string; title: string; username?: string }> }
  | { step: 'unlock' | 'vault' | 'code' }
  /** `host` or `app`: where the new login is for. */
  | { step: 'add'; host?: string; app?: { publisher: string; id: string; name: string } }
  | { step: 'yours'; what: string }
  /** Which identity, and yes to these details and the terms. The answer is the id of the identity; `identity` is the usual one of whoever asks. */
  | { step: 'signup'; keys: PersonKey[]; handle: boolean; identity?: string }
  /** `handle`: a username is wanted too. */
  | { step: 'share'; keys: PersonKey[]; person: { id: string; label: string }; handle?: true }
  /** The user corrects a form with a password in it; `login` gets the password if they chose another one. */
  | { step: 'correct'; what: string; login: string }
  /** Questions nobody here knows the answer to. The answer says which of them were filled in. */
  | { step: 'extra'; fields: Array<{ key: string; name: string }> }
);

/** A finished task the user can run again by name. */
export interface TaskShortcut {
  id: string;
  name: string;
  prompt: string;
  steps: string[];
  createdAt: number;
  runs: number;
  lastRunAt?: number;
}

/** A task that worked, with only the steps that made it work. */
export interface LearnedTask {
  id: string;
  goal: string;
  steps: string[];
  /** Who asked for it, when that was not the owner. */
  by?: string;
  /** The task these steps come from. */
  sessionId: string;
  runs: number;
  /** Failures in a row; see engine/learner.ts. */
  misses: number;
  firstMs: number;
  lastMs: number;
  createdAt: number;
  lastUsedAt: number;
}

/** One thing a task changed, as part of the sentence "Chute …". */
export interface RunChange {
  id: string;
  text: string;
  undoable: boolean;
  /** Why it cannot be taken back. */
  why?: string;
  undone?: boolean;
}

export interface UndoResult {
  /** How things stand after undoing. */
  changes?: RunChange[];
  ok: boolean;
  /** What was put back, or what could not be. */
  message: string;
}

export interface ReasoningStepRecord {
  step: number;
  summary: string;
  modelLabel: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  actions: Array<{ type: string; status: string; durationMs: number; label?: string; error?: string }>;
  verifierNote?: string;
  /** Where the time of this step went. */
  timing?: { observeMs: number; modelMs: number; firstTokenMs?: number; actMs: number; settleMs?: number; /** Actions ran while the model was still answering, so modelMs and actMs overlap. */ overlapped?: boolean; /** Size of what the model was shown this step, for speed work. */ screenshotBytes?: number; nodeCount?: number; /** Adaptive screenshot decision for this step: none/small/full. */ screenshotKind?: string; /** Characters of prompt context sent this step, for diet comparisons. */ promptChars?: number };
}

export interface RunTelemetryRecord {
  id: string;
  sessionId: string;
  prompt: string;
  mode: ExecutionModeId;
  providerId: string;
  model: string;
  ttfaMs: number;
  totalMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  tokensEstimated: boolean;
  tokensPerSec: number;
  stepsCount: number;
  actionsCount: number;
  verified: boolean;
  failoverUsed: boolean;
  reasoningTrace: ReasoningStepRecord[];
  createdAt: number;
}

export interface NerdStatsSummary {
  totalRuns: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  avgTtfaMs: number;
  p95TtfaMs: number;
  avgTotalMs: number;
  avgTokensPerSec: number;
  verifiedRate: number;
  failoverRate: number;
  byProvider: Array<{
    providerId: string;
    runs: number;
    avgTtfaMs: number;
    totalTokens: number;
    avgTokensPerSec: number;
  }>;
  recentRuns: RunTelemetryRecord[];
}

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

/** Where the user put the bar: the top left of the row with the orb and the input, and the side it hangs from. */
export interface BarPosition {
  x: number;
  y: number;
  /** Panels unfold away from this edge of the screen. */
  edge: 'top' | 'bottom';
}

export type ChuteSize = 'small' | 'normal' | 'large' | 'larger';

export type OrbStyleId =
  | 'chute-pilot'
  | 'skydive-drop'
  | 'wing-glider'
  | 'astro-buddy'
  | 'plasma-core'
  | 'pixel-bot'
  | 'cyber-cat'
  | 'zen-drop';

export type TtsProviderId =
  | 'edge-neural'
  | 'groq-orpheus'
  | 'gemini-tts'
  | 'openai-tts'
  | 'elevenlabs-tts'
  | 'cartesia-sonic'
  | 'deepgram-aura'
  | 'local-kokoro'
  | 'local-piper'
  | 'system-natural';

export type SttProviderId =
  | 'auto'
  | 'browser-webspeech'
  | 'groq-whisper'
  | 'openai-whisper'
  | 'local-whisper'
  /** Models on this computer; see shared/listening.ts. */
  | 'local-moonshine'
  | 'local-parakeet';

export interface TtsProviderMeta {
  id: TtsProviderId;
  name: string;
  tier:
    | 'free-cloud'
    | 'free-tier-key'
    | 'cloud-only'
    | 'local-ultra-realistic'
    | 'local-ultra-light'
    | 'offline-os';
  badge: string;
  description: string;
  requiresKey: boolean;
  reusesAiProviderKey?: ProviderId;
  apiKeyUrl?: string;
  hasKey: boolean;
  isLocal: boolean;
}

export interface SttTranscribeResult {
  ok: boolean;
  text: string;
  providerUsed: SttProviderId;
  latencyMs: number;
  error?: string;
  /** It takes no more for now: ask again after so many ms. */
  retryInMs?: number;
  /** Why it was not written down on this computer, though that was chosen. */
  instead?: string;
}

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
  latencyMs?: number;
  error?: string;
}

export interface LiveCaptionState {
  id: string;
  text: string;
  subtitle?: string;
  /** 'user' while the words you are saying are shown, otherwise Chute's own answer. */
  speaker?: 'user' | 'chute';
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
  /**
   * Who has the mouse/keyboard: Chute controlling, Chute controlling but the
   * user is interfering (warned), the user after explicitly taking control,
   * or the user in control while Chute does agreed background work only.
   */
  control?: 'controlling' | 'warned' | 'user-control' | 'background';
  /** How prominent the controlling border/pill is; warnings stay clear either way. */
  controlIndicator?: 'clear' | 'subtle';
}

export type ProviderApiProtocol = 'chat-completions' | 'messages' | 'responses' | 'gemini';

export interface ProviderModelOption {
  id: string;
  name: string;
  vision?: boolean;
  free?: boolean;
  featured?: boolean;
  apiProtocol?: ProviderApiProtocol;
  baseUrl?: string;
  contextWindow?: number;
  /** How to ask for an answer without hidden thinking: as an effort of 'none', or with a switch of its own. */
  thinkingOff?: 'none' | 'switch';
}

export interface ProviderHealthInfo {
  status: 'healthy' | 'degraded' | 'cooldown' | 'unconfigured' | 'idle';
  lastLatencyMs?: number;
  lastError?: string;
  successes: number;
  failures: number;
}

export interface ProviderTestResult {
  ok: boolean;
  providerId: ProviderId;
  model: string;
  latencyMs: number;
  message: string;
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
  health?: ProviderHealthInfo;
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

export interface AppSettings extends MicSettings {
  activeMode: ExecutionModeId;
  activeProvider: ProviderId;
  autoFailover: boolean;
  verifierEnabled: boolean;
  verifierProvider: ProviderId | 'auto';
  /** 0: no limit, for the user's own tasks. */
  maxAgentSteps: number;
  verbosity: VerbosityLevel;
  skillHubUrl: string;
  /** When on (default), Chute asks to share newly created or learned skills to Skill Hub (after scrubbing personal details). */
  shareLearnedSkills?: boolean;
  dryRun: boolean;
  /** How free Chute is. God mode is not a setting: it ends by itself. */
  level: SavedLevel;
  /** Remember the steps of tasks that worked, and use them again. */
  learnTasks: boolean;
  /** Hybrid mode screenshots: adaptive (skip/shrink when the node list is rich), always, or never. */
  screenshotPolicy: 'adaptive' | 'always' | 'never';
  /** Run literal open/search asks without a model round trip (rules/approvals still apply). */
  deterministicShortcuts: boolean;
  /** Send only relevant memories/skills/tools, compressed history and node diffs. */
  promptDiet: boolean;
  /** Send only the controls that changed since the last step. Off: the full list every step. */
  snapshotDiff: boolean;
  /** Reuse a page read moments ago instead of fetching it again. */
  fetchCache: boolean;
  /** Prefer reading public pages directly over opening and scrolling them. */
  fetchFirst: boolean;
  /** Warn "I'm working" when the user touches mouse/keyboard while Chute controls the PC. */
  controlWarning: boolean;
  /** After the user takes control: ask about background work, always do it, or never. */
  backgroundWork: 'ask' | 'always' | 'never';
  /** How clearly the screen shows that Chute is controlling the PC. */
  controlIndicator: 'clear' | 'subtle';
  /** Native helper processes that only look at the screen, in parallel. 1 is the older serial way. */
  readWorkers: number;
  /** The first-run check of permissions, microphone and model has been completed or skipped. */
  setupDone: boolean;
  /** new: show the tour; news: one line on what changed; done: neither. */
  tour: 'new' | 'news' | 'done';
  /** Questions answered with "Not now"; they are not asked again. */
  askedLater: string[];
  voiceFeedback: boolean;
  liveCaptionsEnabled: boolean;
  hudLevel: HudDisplayLevel;
  orbStyle: OrbStyleId;
  /** How large the bar, its panels and the orb are. */
  size: ChuteSize;
  /** Roll up into the orb during a task. */
  autoOrbMode: boolean;
  /** null: the top centre. */
  barPosition: BarPosition | null;
  ttsProvider: TtsProviderId;
  ttsVoice: string;
  ttsRate: number;
  ttsVolume: number;
  ttsPitch: number;
  ttsLocalBaseUrl: string;
  ttsPiperBaseUrl: string;
  ttsStreamSentences: boolean;
  voiceConversationMode: boolean;
  voiceBargeIn: boolean;
  /** Higher hears softer voices; see voiceFloor. */
  voiceVadSensitivity: number;
  voiceSilenceMs: number;
  voiceLanguage: string;
  voiceSttEngine: SttProviderId;
  voiceLocalSttBaseUrl: string;
  voiceChimesEnabled: boolean;
  /** Show the words Chute hears while you are still talking. */
  voiceLiveTranscript: boolean;
  /** Chute recognizes voices. Off: nothing of it runs. */
  voiceRecognition: boolean;
  /** Members whose voice Chute follows, while it recognizes voices. */
  voiceListenTo: 'everyone' | string[];
  /** Chute gets better at a voice while it is used. */
  voiceLearning: boolean;
  /** Take the voice of somebody Chute listens to out of others that talk through it. */
  voiceSeparation: boolean;
  /** Chute wakes up when it hears its name. Off: the microphone stays closed until it is needed. */
  wakeWord: boolean;
  /** Waiting for the name is paused. */
  wakeWordPaused: boolean;
  /** The microphone while it waits: "auto", or the name of one. */
  wakeMicrophone: string;
  /** The language Chute translates into, when it is not named. */
  translateTo: string;
  /** Chute speaks its translations. */
  translateAloud: boolean;
  /** The mixer: how loud the computer plays on while Chute speaks a translation, and how loud that translation is. From 0 to 1. */
  mixOriginal: number;
  mixTranslation: number;
  targetFps: number;
  globalHotkey: string;
  modeCycleHotkey: string;
  autoUpdateEnabled: boolean;
  analyticsEnabled: boolean;
  launchAtStartup: boolean;
  /** Keep the screen on while plugged in. */
  stayAwake: boolean;
  mcpServerEnabled: boolean;
  mcpServerPort: number;
  /** The vault locks after this many minutes without use. */
  vaultLockMinutes: number;
  /** False between getting a recovery code and showing that it was written down. */
  vaultCodeKept: boolean;
  /** The vault opened an older copy, from then, and the user has not looked yet. */
  vaultRestoredFrom: number | null;
}

export type UpdateStatusKind =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error'
  | 'dev-mode';

export interface UpdateState {
  status: UpdateStatusKind;
  currentVersion: string;
  availableVersion?: string;
  releaseNotes?: string;
  percent?: number;
  message?: string;
  checkedAt?: number;
}

export interface InstallSummaryInfo {
  installedAt: string;
  version: string;
  installerType: 'nsis' | 'in-app-shortcut' | 'dmg' | 'linux-desktop' | 'portable';
  startMenuShortcut: boolean;
  desktopShortcut: boolean;
  arch: string;
  platform: string;
}

export interface SystemIntegrationStatus {
  platform: OSPlatform;
  appVersion: string;
  isPackaged: boolean;
  launchAtStartup: boolean;
  startMenuInstalled: boolean;
  desktopShortcutInstalled: boolean;
  installSummary?: InstallSummaryInfo;
}

export interface StoredActionRecord {
  id: string;
  interactionId: string;
  type: string;
  payload: ComputerAction;
  status: string;
  durationMs: number;
  error?: string;
  createdAt: number;
}

export interface SessionRecord {
  id: string;
  title: string;
  fullPrompt?: string;
  mode: ExecutionModeId;
  provider: ProviderId;
  /** The name of who asked, when that was not the owner. */
  askedBy?: string;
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
  pendingQuestion?: AgentQuestion | null;
  /** Control handover state, when the event comes from a run; see OverlayState.control. */
  control?: OverlayState['control'];
  promptTokens?: number;
  completionTokens?: number;
  /** What Chute is doing, in the model's words; other messages are technical progress. */
  headline?: string;
  step?: number;
  /** The app it is happening in. */
  app?: string;
  /** What `undo` can put back once this run has finished. */
  undoable?: string[];
  /** Something the user's answers have taught; shown once, with the result. */
  suggestion?: RuleSuggestion;
  /** The run was simulated. */
  dryRun?: boolean;
  /** Something to say aloud right away, while the run continues. */
  speak?: string;
  /** What Chute learned from the task of this session, or how much that helped. */
  learned?: string;
  /** News that belongs to no task. */
  news?: string;
  /** The automation this is a run of, in words. */
  automation?: string;
  timestamp: number;
}
