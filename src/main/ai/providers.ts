import {
  A11ySnapshot,
  ChuteSkill,
  ComputerAction,
  ExecutionModeId,
  FailoverAttempt,
  FailoverChainEntry,
  McpToolDefinition,
  MemoryItem,
  ProviderConfig,
  ProviderId,
} from '../../shared/types';
import { SecretVault } from '../security/vault';
import { LocalStore } from '../db/store';

export interface PlanRequest {
  prompt: string;
  mode: ExecutionModeId;
  a11y?: A11ySnapshot;
  screenshotBase64?: string;
  stepNumber?: number;
  previousSteps?: string[];
  verifierFeedback?: string;
  liveSteering?: string[];
  memories?: MemoryItem[];
  activeSkills?: ChuteSkill[];
  mcpTools?: McpToolDefinition[];
  signal: AbortSignal;
}

export interface VerifyRequest {
  goal: string;
  claimedSummary: string;
  claimedAnswer?: string;
  previousSteps: string[];
  a11y?: A11ySnapshot;
  screenshotBase64?: string;
  primaryProviderId?: ProviderId;
  verifierProvider: ProviderId | 'auto';
  signal: AbortSignal;
}

export interface VerifyResponse {
  achieved: boolean;
  confidence: number;
  answer?: string;
  steering?: string;
  verifierProviderId?: ProviderId;
  verifierModelLabel?: string;
  skipped?: boolean;
}

export interface PlanResponse {
  summary: string;
  answer?: string;
  actions: ComputerAction[];
  done?: boolean;
  tokensEst: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  tokensEstimated?: boolean;
}

export interface FailoverPlanResult extends PlanResponse {
  usedProviderId: ProviderId;
  usedModel: string;
  usedModelLabel: string;
  failoverUsed: boolean;
  attempts: FailoverAttempt[];
}

interface ProviderMeta {
  id: ProviderId;
  name: string;
  defaultModel: string;
  defaultBaseUrl?: string;
  apiKeyUrl?: string;
  keyHint?: string;
  isFreeTier: boolean;
  requiresApiKey: boolean;
  supportsLiveAudioVideo: boolean;
  supportsFastPath: boolean;
}

const PROVIDER_CATALOG: ProviderMeta[] = [
  {
    id: 'gemini-live',
    name: 'Google Gemini (Free Tier / Live)',
    defaultModel: 'gemini-3-flash-preview',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKeyUrl: 'https://aistudio.google.com/apikey',
    keyHint: 'Free tier in Google AI Studio — no credit card required.',
    isFreeTier: true,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'groq-free',
    name: 'Groq (Free Tier Ultra-Fast)',
    defaultModel: 'openai/gpt-oss-120b',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    apiKeyUrl: 'https://console.groq.com/keys',
    keyHint: 'Free tier in GroqCloud Console — ultra-fast GPT-OSS 120B & Qwen.',
    isFreeTier: true,
    requiresApiKey: true,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'github-free',
    name: 'GitHub Models (Free Tier)',
    defaultModel: 'openai/gpt-4o-mini',
    defaultBaseUrl: 'https://models.github.ai/inference',
    apiKeyUrl: 'https://github.com/settings/tokens',
    keyHint: 'Free with any GitHub account — create a PAT with models:read.',
    isFreeTier: true,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'openrouter-free',
    name: 'OpenRouter (Free Models Router)',
    defaultModel: 'openrouter/free',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    apiKeyUrl: 'https://openrouter.ai/settings/keys',
    keyHint: 'Free account gives access to openrouter/free & :free models.',
    isFreeTier: true,
    requiresApiKey: true,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'ollama-local',
    name: 'Local Ollama (Free / Offline)',
    defaultModel: 'qwen2.5:7b',
    defaultBaseUrl: 'http://localhost:11434/v1',
    apiKeyUrl: 'https://ollama.com/download',
    keyHint: '100% free & offline — no API key needed, just install Ollama.',
    isFreeTier: true,
    requiresApiKey: false,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'demo-instant',
    name: 'Chute Instant (Zero-Dep Heuristic)',
    defaultModel: 'local-fast-router-v1',
    keyHint: 'Built-in zero-config local router — no key or downloads required.',
    isFreeTier: true,
    requiresApiKey: false,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'openai-realtime',
    name: 'OpenAI Pro (GPT-4o / o4-mini)',
    defaultModel: 'gpt-4o',
    defaultBaseUrl: 'https://api.openai.com/v1',
    apiKeyUrl: 'https://platform.openai.com/api-keys',
    keyHint: 'OpenAI API key — supports GPT-4o, GPT-4.1, and o4-mini.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude Pro (Sonnet 4 / Opus 4)',
    defaultModel: 'claude-sonnet-4-20250514',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    apiKeyUrl: 'https://console.anthropic.com/settings/keys',
    keyHint: 'Anthropic Console key — top-tier computer use & reasoning.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'gemini-pro',
    name: 'Google Gemini Pro (3.1 Pro Preview)',
    defaultModel: 'gemini-3.1-pro-preview',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKeyUrl: 'https://aistudio.google.com/apikey',
    keyHint: 'Google AI Studio Pro / Paid tier — maximum multimodal reasoning.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek (V3 / R1)',
    defaultModel: 'deepseek-chat',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys',
    keyHint: 'DeepSeek API key — ultra-low-cost frontier reasoning.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'xai-grok',
    name: 'xAI Grok (Grok 3 / Vision)',
    defaultModel: 'grok-3',
    defaultBaseUrl: 'https://api.x.ai/v1',
    apiKeyUrl: 'https://console.x.ai/',
    keyHint: 'xAI Console key — fast Grok 3 & vision models.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'mistral',
    name: 'Mistral AI (Mistral Large / Pixtral)',
    defaultModel: 'mistral-large-latest',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    apiKeyUrl: 'https://console.mistral.ai/api-keys/',
    keyHint: 'Mistral La Plateforme API key (free experimentation & Pro tiers).',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'perplexity',
    name: 'Perplexity (Sonar Pro)',
    defaultModel: 'sonar-pro',
    defaultBaseUrl: 'https://api.perplexity.ai',
    apiKeyUrl: 'https://www.perplexity.ai/settings/api',
    keyHint: 'Perplexity API key — live web-grounded answers & research.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'together',
    name: 'Together AI (Llama 4 / Qwen)',
    defaultModel: 'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    apiKeyUrl: 'https://api.together.xyz/settings/api-keys',
    keyHint: 'Together AI key — fast hosted open-weight frontier models.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'cerebras',
    name: 'Cerebras Inference (Free Tier — 2,000+ tok/s)',
    defaultModel: 'llama-3.3-70b',
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    apiKeyUrl: 'https://cloud.cerebras.ai/platform',
    keyHint: 'Free wafer-scale API tier — arguably the fastest LLM inference on Earth.',
    isFreeTier: true,
    requiresApiKey: true,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'sambanova',
    name: 'SambaNova Cloud (Free Tier — Ultra-Fast RDU)',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    defaultBaseUrl: 'https://api.sambanova.ai/v1',
    apiKeyUrl: 'https://cloud.sambanova.ai/apis',
    keyHint: 'Free tier on custom RDU silicon — ultra-low latency Llama & Qwen.',
    isFreeTier: true,
    requiresApiKey: true,
    supportsLiveAudioVideo: false,
    supportsFastPath: true,
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI (Serverless Qwen2.5-VL / DeepSeek)',
    defaultModel: 'accounts/fireworks/models/qwen2p5-vl-32b-instruct',
    defaultBaseUrl: 'https://api.fireworks.ai/inference/v1',
    apiKeyUrl: 'https://fireworks.ai/account/api-keys',
    keyHint: 'Fast serverless vision & reasoning models with generous starter credits.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'hyperbolic',
    name: 'Hyperbolic (Decentralized GPU — Qwen2.5-VL 72B)',
    defaultModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
    defaultBaseUrl: 'https://api.hyperbolic.xyz/v1',
    apiKeyUrl: 'https://app.hyperbolic.xyz/settings',
    keyHint: 'Lesser-known decentralized GPU cloud — strong 72B vision at low cost.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'novita',
    name: 'Novita AI (Fast Vision & Open-Weight Cloud)',
    defaultModel: 'qwen/qwen2.5-vl-72b-instruct',
    defaultBaseUrl: 'https://api.novita.ai/v3/openai',
    apiKeyUrl: 'https://novita.ai/settings/key-management',
    keyHint: 'Indie low-cost OpenAI-compatible API with fast vision & Llama/Qwen models.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'deepinfra',
    name: 'DeepInfra (Serverless Qwen / Llama / Vision)',
    defaultModel: 'Qwen/Qwen2.5-VL-32B-Instruct',
    defaultBaseUrl: 'https://api.deepinfra.com/v1/openai',
    apiKeyUrl: 'https://deepinfra.com/dash/api_keys',
    keyHint: 'No-frills pay-per-token serverless inference for open-weight vision models.',
    isFreeTier: false,
    requiresApiKey: true,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
  {
    id: 'custom-openai',
    name: 'Custom OpenAI-Compatible (Pro Proxy / LiteLLM)',
    defaultModel: 'gpt-4o',
    defaultBaseUrl: 'http://localhost:4000/v1',
    keyHint: 'Any OpenAI-compatible endpoint (LiteLLM, Azure, vLLM, LM Studio, or Pro proxy).',
    isFreeTier: false,
    requiresApiKey: false,
    supportsLiveAudioVideo: true,
    supportsFastPath: true,
  },
];

/**
 * Default ordered free-model failover chain, ranked from most competent to least competent.
 * Users can reorder, toggle, edit, or add custom models at any time.
 */
export const DEFAULT_FREE_FAILOVER_CHAIN: FailoverChainEntry[] = [
  {
    id: 'free-1-gemini-flash',
    providerId: 'gemini-live',
    model: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash (Free Tier)',
    tier: 'free-cloud',
    competenceRank: 1,
    enabled: true,
  },
  {
    id: 'free-2-groq-gptoss',
    providerId: 'groq-free',
    model: 'openai/gpt-oss-120b',
    label: 'Groq GPT-OSS 120B (Free Tier)',
    tier: 'free-cloud',
    competenceRank: 2,
    enabled: true,
  },
  {
    id: 'free-3-github-4omini',
    providerId: 'github-free',
    model: 'openai/gpt-4o-mini',
    label: 'GitHub Models GPT-4o-mini (Free)',
    tier: 'free-cloud',
    competenceRank: 3,
    enabled: true,
  },
  {
    id: 'free-4-openrouter-free',
    providerId: 'openrouter-free',
    model: 'openrouter/free',
    label: 'OpenRouter Free Auto-Router',
    tier: 'free-cloud',
    competenceRank: 4,
    enabled: true,
  },
  {
    id: 'free-5-ollama-local',
    providerId: 'ollama-local',
    model: 'qwen2.5vl:3b',
    label: 'Local Ollama (qwen2.5vl:3b)',
    tier: 'local',
    competenceRank: 5,
    enabled: true,
  },
  {
    id: 'free-6-instant-heuristic',
    providerId: 'demo-instant',
    model: 'local-fast-router-v1',
    label: 'Chute Instant Heuristic (Offline Fallback)',
    tier: 'heuristic',
    competenceRank: 6,
    enabled: true,
  },
];

const FAILOVER_STORE_KEY = 'failover_chain_v2';

const SYSTEM_PROMPT = `You are Chute, an ultra-fast, autonomous multi-step desktop computer-use assistant.
Infer the user's true goal and either answer their question directly from the screen/context OR take concrete OS actions to accomplish it.
Respond ONLY with valid JSON matching this schema:
{
  "summary": "short status or spoken summary",
  "answer": "optional clear textual answer to display in Live Captions (e.g. exact analytics numbers, summaries, or saved file path)",
  "done": true,
  "actions": [
    { "type": "focus_window", "appName": "chrome", "titleContains": "optional" },
    { "type": "open_url", "url": "https://analytics.google.com", "browser": "chrome" },
    { "type": "fetch_url", "url": "https://omnisyncfi.nl/blog", "label": "Read blog page" },
    { "type": "annotate", "bounds": { "x": 100, "y": 100, "width": 120, "height": 36 }, "label": "Target", "color": "#38bdf8" },
    { "type": "click", "x": 160, "y": 118, "button": "left", "elementId": "optional-id", "label": "Target" },
    { "type": "drag", "fromX": 200, "fromY": 400, "toX": 520, "toY": 400, "durationMs": 250, "label": "Scrub timeline" },
    { "type": "key_hold", "key": "ArrowRight", "durationMs": 300 },
    { "type": "type", "text": "hello", "pressEnter": true },
    { "type": "hotkey", "keys": ["ctrl", "l"] },
    { "type": "clipboard_write", "text": "long text to paste" },
    { "type": "save_document", "filename": "summary.md", "content": "# Summary\\n...", "format": "md", "openAfterSave": false },
    { "type": "open_file", "path": "summary.md", "label": "Open saved summary" },
    { "type": "remember", "content": "User prefers 7-day analytics window", "category": "preference", "appScope": "chrome" },
    { "type": "scroll", "x": 500, "y": 500, "deltaY": 240 },
    { "type": "wait", "ms": 300 },
    { "type": "speak", "text": "Done!" },
    { "type": "ask_user", "question": "Should I send this email now?", "context": "Ready to click Send in Gmail", "kind": "confirm", "suggestions": ["Yes, send it", "No, leave as draft"] },
    { "type": "mcp_call", "serverId": "server-id", "toolName": "tool_name", "arguments": { "key": "value" }, "label": "Call MCP tool" }
  ]
}
Rules:
- Be FAST: keep "wait" <= 500ms (avoid long 2000-3000ms waits) and batch obvious sequential actions in one step when safe.
- To read or summarize any public webpage, blog, or docs URL, prefer { "type": "fetch_url", "url": "https://..." } with "done": false — it extracts clean readable text & article links in <300ms without guessing CSS selectors or scrolling.
- To open a saved document (or when the user confirms "Yes, open it"), emit { "type": "open_file", "path": "<filename.md>" } (bare filenames resolve inside ~/Documents/Chute/).
- NEVER write template placeholders like "{{title1}}", "{{excerpt1}}", "[TBD]", or "TODO" in "save_document" or "answer". NEVER emit "save_document" in the same step as an "mcp_call" that fetches the data — first run the fetching "mcp_call" with "done": false, inspect the real returned data on the next step, and ONLY THEN call "save_document" with real extracted content.
- IMPORTANT BROWSER RULE: If the user asks to inspect, analyze, or act inside their "active", "open", or "existing" browser window (or any already-logged-in web app like Google Analytics, Matomo, Gmail, GitHub, etc.), DO NOT call Playwright MCP "browser_*" tools — Playwright opens a separate blank unauthenticated browser (about:blank). Instead, use "focus_window" on the user's real open browser (e.g. chrome, msedge, firefox) and use visual/OS A11y actions to read or click inside their logged-in window.
- If CONNECTED MCP TOOLS are provided and a tool can genuinely inspect or control the target app/process/service (e.g. Filesystem, Fetch, or Playwright for public/new-session URLs — always calling browser_navigate first, never stopping on about:blank), prefer "mcp_call" with the exact "serverId", "toolName", and "arguments" JSON key. Always include every required parameter marked with "*" in arguments(...) using the exact parameter name and type.
- If you are unsure about an ambiguous choice, need confirmation before a risky/irreversible action (deleting, sending, purchasing, overwriting), or need a quick follow-up decision, emit an "ask_user" action with a short "question", "kind" ("confirm" | "choice" | "input"), and 2-3 clickable "suggestions", and set "done": false so execution pauses for the user's reply.
- If the user asks to read/summarize information on screen or a website and save it to a document, use "save_document" with clean Markdown/TXT content and report the result in "answer".
- If Active Skills are provided for the current app (e.g., Logic Pro, Final Cut Pro, browser games), follow their shortcuts and UI hints closely.
- If Live User Steering instructions are present, prioritize them immediately without losing track of the main goal.
- If the user reveals a durable preference or recurring fact, you may emit a "remember" action.
- Set "done": false when more stages are needed after the UI updates; set "done": true once achieved.`;

const VERIFIER_SYSTEM_PROMPT = `You are Chute's independent Supervisor/Verifier model.
Your job is to inspect the CURRENT screen/Accessibility Tree and judge strictly whether the user's goal has ACTUALLY been achieved.
Respond ONLY with valid JSON matching this schema:
{
  "achieved": false,
  "confidence": 0.9,
  "answer": "optional exact textual answer if the requested data/result is already visible on screen",
  "steering": "clear, concrete next instruction for the primary agent if achieved is false (what is still missing and exactly what to click/open/check next)"
}
Rules:
- Be honest and strict: if the user asked for specific data (e.g., analytics visits for a specific site) and the screen is still on about:blank, a new empty browser, a login page, wrong property, wrong tab, or hasn't answered the question yet, set "achieved": false and give concise, actionable "steering" (for logged-in dashboards, instruct the agent to focus the user's real open Chrome/Edge window instead of Playwright).
- If the requested result IS clearly visible on screen, set "achieved": true and extract the exact answer into "answer".
- If the task was an action (like opening a site or clicking a button) and it clearly completed, set "achieved": true.`;

function buildUserContext(req: PlanRequest): string {
  const parts: string[] = [
    `Execution Mode: ${req.mode}`,
    `Step: ${req.stepNumber ?? 1}`,
    `User Goal: ${req.prompt}`,
  ];
  if (req.liveSteering && req.liveSteering.length > 0) {
    parts.push(
      `LIVE USER STEERING (FOLLOW IMMEDIATELY):\n${req.liveSteering.map((s) => `- ${s}`).join('\n')}`,
    );
  }
  if (req.verifierFeedback) {
    parts.push(`SUPERVISOR VERIFIER STEERING (IMPORTANT - FOLLOW THIS TO FINISH THE TASK):\n${req.verifierFeedback}`);
  }
  if (req.activeSkills && req.activeSkills.length > 0) {
    const skillText = req.activeSkills
      .map(
        (sk) =>
          `[${sk.name} (${sk.appName})]: ${sk.instructions}${
            sk.shortcuts.length ? ` | Shortcuts: ${sk.shortcuts.map((s) => `${s.keys}=${s.action}`).join(', ')}` : ''
          }`,
      )
      .join('\n');
    parts.push(`ACTIVE APP SKILLS:\n${skillText}`);
  }
  if (req.mcpTools && req.mcpTools.length > 0) {
    const formatSchema = (schema?: Record<string, unknown>): string => {
      if (!schema || typeof schema !== 'object') return 'arguments({})';
      const props = (schema.properties || {}) as Record<string, { type?: string; enum?: unknown[] }>;
      const reqList = Array.isArray(schema.required) ? new Set(schema.required.map(String)) : new Set<string>();
      const entries = Object.entries(props);
      if (entries.length === 0) return 'arguments({})';
      const formatted = entries.slice(0, 8).map(([k, v]) => {
        const star = reqList.has(k) ? '*' : '?';
        const typ = Array.isArray(v?.enum) ? v.enum.slice(0, 4).map(String).join('|') : v?.type || 'any';
        return `${k}${star}:${typ}`;
      });
      return `arguments({${formatted.join(', ')}})`;
    };

    const toolLines = req.mcpTools
      .slice(0, 28)
      .map(
        (t) =>
          `- [${t.serverId}] ${t.name} ${formatSchema(t.inputSchema)} — ${(t.description || '').slice(0, 64)}`,
      )
      .join('\n');
    parts.push(`CONNECTED MCP TOOLS (use "mcp_call" with serverId in [...], toolName, and "arguments"; "*"=required):\n${toolLines}`);
  }
  if (req.memories && req.memories.length > 0) {
    parts.push(
      `USER MEMORY & PREFERENCES:\n${req.memories
        .slice(0, 12)
        .map((m) => `- (${m.category}${m.appScope ? `/${m.appScope}` : ''}) ${m.content}`)
        .join('\n')}`,
    );
  }
  if (req.previousSteps && req.previousSteps.length > 0) {
    parts.push(`Completed Previous Steps:\n${req.previousSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  }
  if (req.a11y?.openWindows && req.a11y.openWindows.length > 0) {
    parts.push(
      `Open Desktop Windows: ${JSON.stringify(req.a11y.openWindows.slice(0, 12))}`,
    );
  }
  if (req.a11y && req.a11y.nodes.length > 0) {
    const compact = req.a11y.nodes.slice(0, 32).map((n) => [
      n.id,
      n.role,
      n.name.slice(0, 48),
      Math.round(n.bounds.x + n.bounds.width / 2),
      Math.round(n.bounds.y + n.bounds.height / 2),
    ]);
    parts.push(
      `Active Window: "${req.a11y.windowTitle}" (${req.a11y.processName})`,
      `UI Nodes [id,role,name,cx,cy]: ${JSON.stringify(compact)}`,
    );
  }
  return parts.join('\n');
}

function parseJsonPlan(rawText: string): PlanResponse {
  const match = rawText.match(/\{[\s\S]*\}/);
  if (!match) {
    return {
      summary: rawText.slice(0, 180) || 'Completed.',
      actions: [],
      done: true,
      tokensEst: Math.ceil(rawText.length / 4),
    };
  }
  try {
    const parsed = JSON.parse(match[0]) as {
      summary?: string;
      answer?: string;
      actions?: ComputerAction[];
      done?: boolean;
    };
    return {
      summary: parsed.summary || parsed.answer || 'Executing plan.',
      answer: parsed.answer,
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      done: parsed.done !== false,
      tokensEst: Math.ceil(rawText.length / 4),
    };
  } catch {
    return {
      summary: rawText.slice(0, 180),
      actions: [],
      done: true,
      tokensEst: Math.ceil(rawText.length / 4),
    };
  }
}

export function planWithInstantHeuristic(req: PlanRequest): PlanResponse {
  const text = req.prompt.trim();
  const lower = text.toLowerCase();
  const actions: ComputerAction[] = [];
  const nodes = req.a11y?.nodes ?? [];

  const STOP_WORDS = new Set([
    'click', 'the', 'on', 'press', 'open', 'highlight', 'annotate', 'show', 'button', 'box',
    'can', 'you', 'use', 'my', 'for', 'and', 'with', 'from', 'that', 'this', 'into', 'out',
    'check', 'checkout', 'please', 'could', 'would', 'want', 'need', 'find', 'look', 'get',
  ]);

  const findNode = (query: string) => {
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
    if (tokens.length === 0) return undefined;
    return nodes.find((n) => {
      const hay = `${n.name} ${n.role}`.toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    });
  };

  const hotkeyMatch = lower.match(/(?:press|hotkey|shortcut)\s+([a-z0-9+\-\s]+)/i);
  if (hotkeyMatch && hotkeyMatch[1].includes('+')) {
    const keys = hotkeyMatch[1]
      .trim()
      .split('+')
      .map((k) => k.trim())
      .filter(Boolean);
    if (keys.length > 0) {
      actions.push({ type: 'hotkey', keys });
      return {
        summary: `Triggered shortcut ${keys.join('+')} via ${req.mode}.`,
        actions,
        tokensEst: 24,
      };
    }
  }

  const typeMatch = text.match(/^(?:type|write|enter)\s+["']?(.+?)["']?$/i);
  if (typeMatch) {
    const payload = typeMatch[1];
    actions.push({ type: 'type', text: payload, pressEnter: lower.includes('and enter') });
    return {
      summary: `Typed "${payload}" in ${req.mode} mode.`,
      actions,
      tokensEst: 28,
    };
  }

  if (lower.includes('scroll')) {
    const down = !lower.includes('up');
    actions.push({ type: 'scroll', x: 640, y: 420, deltaY: down ? 320 : -320 });
    return {
      summary: `Scrolled ${down ? 'down' : 'up'} on the active viewport.`,
      actions,
      tokensEst: 20,
    };
  }

  // Check high-level browser / domain / analytics intents BEFORE fuzzy A11y clicking
  // (unless the user explicitly asked to click/highlight/annotate a UI control)
  const isExplicitElementCmd = /^(?:click|double\s+click|right\s+click|highlight|annotate|show)\b/i.test(text);
  const browserMatch = lower.match(/\b(chrome|google chrome|edge|firefox|brave|arc|safari)\b/);
  const browserName = browserMatch
    ? browserMatch[1].includes('chrome')
      ? 'chrome'
      : browserMatch[1]
    : undefined;
  const domainMatch = text.match(
    /\b(https?:\/\/[^\s]+|(?:[a-z0-9-]+\.)+(?:com|org|net|io|nl|dev|ai|app|co|gg|me|gov|edu|uk|de|fr|eu|xyz|tv|sh|so)(?:\/[^\s]*)?)\b/i,
  );
  const rawDomain = domainMatch?.[1];
  const wantsAnalytics = /\b(analytics|ga4|traffic|visitors|stats|search console)\b/i.test(lower);

  if (!isExplicitElementCmd && (browserName || rawDomain || wantsAnalytics)) {
    const targetBrowser = browserName || 'chrome';
    actions.push({ type: 'focus_window', appName: targetBrowser });

    if (wantsAnalytics) {
      const targetUrl = lower.includes('search console')
        ? 'https://search.google.com/search-console'
        : 'https://analytics.google.com/';
      actions.push({ type: 'open_url', url: targetUrl, browser: targetBrowser });
      return {
        summary: rawDomain
          ? `Focused ${targetBrowser} and opened Google Analytics for ${rawDomain} (offline fallback used).`
          : `Focused ${targetBrowser} and opened Google Analytics (offline fallback used).`,
        actions,
        done: true,
        tokensEst: 48,
      };
    }

    if (rawDomain) {
      const url = /^https?:\/\//i.test(rawDomain) ? rawDomain : `https://${rawDomain}`;
      actions.push({ type: 'open_url', url, browser: targetBrowser });
      return {
        summary: `Focused ${targetBrowser} and navigated to ${url}.`,
        actions,
        done: true,
        tokensEst: 44,
      };
    }

    return {
      summary: `Focused ${targetBrowser}. Add a free Gemini/Groq/OpenRouter key or local Ollama in Settings for full multi-step AI reasoning.`,
      actions,
      done: true,
      tokensEst: 36,
    };
  }

  const matched = findNode(lower);
  if (matched) {
    const cx = Math.round(matched.bounds.x + matched.bounds.width / 2);
    const cy = Math.round(matched.bounds.y + matched.bounds.height / 2);
    const annotateOnly = lower.includes('highlight') || lower.includes('annotate') || lower.includes('show');
    actions.push({
      type: 'annotate',
      bounds: matched.bounds,
      label: `${matched.role}: ${matched.name}`,
      color: req.mode === 'fast-path' ? '#34d399' : '#38bdf8',
    });
    if (!annotateOnly) {
      actions.push({
        type: 'click',
        x: cx,
        y: cy,
        button: lower.includes('double') ? 'double' : lower.includes('right') ? 'right' : 'left',
        elementId: matched.id,
        label: matched.name,
      });
    }
    return {
      summary: annotateOnly
        ? `Highlighted "${matched.name}" (${matched.role}) from OS Accessibility Tree.`
        : `Targeted and clicked "${matched.name}" (${cx}, ${cy}) using ${req.mode}.`,
      actions,
      done: true,
      tokensEst: 42,
    };
  }

  // Match any open desktop window mentioned by name (e.g. "switch to VS Code", "open Slack")
  const openWindows = req.a11y?.openWindows ?? [];
  const matchedWindow = openWindows.find((w) => {
    const p = w.processName.toLowerCase();
    const t = w.title.toLowerCase();
    return (p.length > 2 && lower.includes(p)) || lower.split(/\s+/).some((tok) => tok.length > 3 && t.includes(tok));
  });
  if (matchedWindow) {
    actions.push({ type: 'focus_window', appName: matchedWindow.processName, titleContains: matchedWindow.title });
    return {
      summary: `Focused "${matchedWindow.title}" (${matchedWindow.processName}).`,
      actions,
      done: true,
      tokensEst: 34,
    };
  }

  return {
    summary: `Offline heuristic couldn't infer a direct action for "${text.slice(0, 60)}". Add a free Gemini, Groq, or OpenRouter key (or start local Ollama) in Settings → Providers & Keys for full AI intent reasoning.`,
    actions: [],
    done: true,
    tokensEst: 32,
  };
}

export class AIProviderRegistry {
  private providerCooldownUntil = new Map<string, number>();

  constructor(
    private vault: SecretVault,
    private store: LocalStore,
    private fetchFn: typeof fetch = globalThis.fetch,
  ) {}

  listProviders(): ProviderConfig[] {
    return PROVIDER_CATALOG.map((meta) => {
      const overrides = this.store.getSettingValue<{ model?: string; baseUrl?: string }>(
        `provider:${meta.id}`,
        {},
      );
      return {
        id: meta.id,
        name: meta.name,
        model: overrides.model || meta.defaultModel,
        baseUrl: overrides.baseUrl || meta.defaultBaseUrl,
        apiKeyUrl: meta.apiKeyUrl,
        keyHint: meta.keyHint,
        hasApiKey: !meta.requiresApiKey || this.vault.hasSecret(`apiKey:${meta.id}`),
        isFreeTier: meta.isFreeTier,
        requiresApiKey: meta.requiresApiKey,
        supportsLiveAudioVideo: meta.supportsLiveAudioVideo,
        supportsFastPath: meta.supportsFastPath,
      };
    });
  }

  configureProvider(id: ProviderId, opts: { apiKey?: string; model?: string; baseUrl?: string }): ProviderConfig {
    if (typeof opts.apiKey === 'string') {
      this.vault.setSecret(`apiKey:${id}`, opts.apiKey);
    }
    const existing = this.store.getSettingValue<{ model?: string; baseUrl?: string }>(`provider:${id}`, {});
    this.store.setSettingValue(`provider:${id}`, {
      model: opts.model?.trim() || existing.model,
      baseUrl: opts.baseUrl?.trim() || existing.baseUrl,
    });
    const found = this.listProviders().find((p) => p.id === id);
    if (!found) throw new Error(`Unknown provider: ${id}`);
    return found;
  }

  getFailoverChain(): FailoverChainEntry[] {
    const saved = this.store.getSettingValue<FailoverChainEntry[] | null>(FAILOVER_STORE_KEY, null);
    if (Array.isArray(saved) && saved.length > 0) {
      return saved.map((entry, idx) => ({ ...entry, competenceRank: idx + 1 }));
    }
    return DEFAULT_FREE_FAILOVER_CHAIN.map((e) => ({ ...e }));
  }

  setFailoverChain(chain: FailoverChainEntry[]): FailoverChainEntry[] {
    const normalized = chain.map((entry, idx) => ({
      ...entry,
      competenceRank: idx + 1,
    }));
    this.store.setSettingValue(FAILOVER_STORE_KEY, normalized);
    return normalized;
  }

  resetFailoverChain(): FailoverChainEntry[] {
    const fresh = DEFAULT_FREE_FAILOVER_CHAIN.map((e) => ({ ...e }));
    this.store.setSettingValue(FAILOVER_STORE_KEY, fresh);
    return fresh;
  }

  /**
   * Executes planning across the user-ordered free/local failover chain (from highest competence to lowest),
   * or a single provider when autoFailover is disabled.
   */
  async planWithFailover(
    req: PlanRequest,
    options?: { autoFailover?: boolean; preferredProviderId?: ProviderId },
  ): Promise<FailoverPlanResult> {
    const autoFailover = options?.autoFailover ?? true;
    const preferredProviderId = options?.preferredProviderId;

    if (!autoFailover && preferredProviderId) {
      const cfg = this.listProviders().find((p) => p.id === preferredProviderId);
      const start = performance.now();
      const plan = await this.planSingle(preferredProviderId, req, cfg?.model, cfg?.baseUrl);
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      return {
        ...plan,
        usedProviderId: preferredProviderId,
        usedModel: cfg?.model || preferredProviderId,
        usedModelLabel: cfg?.name || preferredProviderId,
        failoverUsed: false,
        attempts: [
          {
            entryId: `single-${preferredProviderId}`,
            providerId: preferredProviderId,
            model: cfg?.model || preferredProviderId,
            label: cfg?.name || preferredProviderId,
            status: 'succeeded',
            latencyMs,
          },
        ],
      };
    }

    const enabledChain = this.getFailoverChain().filter((e) => e.enabled);
    if (enabledChain.length === 0) {
      throw new Error('Failover chain has no enabled models. Enable at least one model in Settings.');
    }

    const attempts: FailoverAttempt[] = [];
    const providerMap = new Map(this.listProviders().map((p) => [p.id, p]));

    for (let i = 0; i < enabledChain.length; i++) {
      if (req.signal.aborted) {
        const abortErr = new Error('Interrupted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const entry = enabledChain[i];
      const cfg = providerMap.get(entry.providerId);

      // Before falling all the way back to offline demo-instant, if a cloud provider hit a transient 429,
      // wait briefly (1.8s) and give the first rate-limited cloud provider 1 fast retry.
      if (entry.providerId === 'demo-instant') {
        const rateLimitedAttempt = attempts.find(
          (a) => a.status === 'failed' && /429|rate.?limit/i.test(a.reason || ''),
        );
        if (rateLimitedAttempt && !req.signal.aborted) {
          const retryEntry = enabledChain.find((e) => e.id === rateLimitedAttempt.entryId);
          const retryCfg = retryEntry ? providerMap.get(retryEntry.providerId) : undefined;
          if (retryEntry) {
            // Respect Groq/API "try again in X.Xs" hint when present (capped between 1.5s and 4.5s)
            const retryMatch = (rateLimitedAttempt.reason || '').match(/try again in\s+(\d+(?:\.\d+)?)\s*s/i);
            const waitMs = retryMatch
              ? Math.min(4500, Math.max(1500, Math.ceil(Number(retryMatch[1]) * 1000) + 250))
              : 2200;
            await new Promise((r) => setTimeout(r, waitMs));
            if (!req.signal.aborted) {
              const retryStart = performance.now();
              try {
                const retryPlan = await this.planSingle(
                  retryEntry.providerId,
                  req,
                  retryEntry.model,
                  retryEntry.baseUrl || retryCfg?.baseUrl,
                );
                this.providerCooldownUntil.delete(`${retryEntry.providerId}:${retryEntry.model}`);
                const retryLatency = Math.max(1, Math.round(performance.now() - retryStart));
                attempts.push({
                  entryId: retryEntry.id,
                  providerId: retryEntry.providerId,
                  model: retryEntry.model,
                  label: `${retryEntry.label} (retry)`,
                  status: 'succeeded',
                  latencyMs: retryLatency,
                });
                return {
                  ...retryPlan,
                  usedProviderId: retryEntry.providerId,
                  usedModel: retryEntry.model,
                  usedModelLabel: retryEntry.label,
                  failoverUsed: true,
                  attempts,
                };
              } catch {
                // Fall through to demo-instant cleanly
              }
            }
          }
        }
      }

      // Fast-skip cloud providers that require an API key when none is configured
      if (cfg?.requiresApiKey && !cfg.hasApiKey) {
        attempts.push({
          entryId: entry.id,
          providerId: entry.providerId,
          model: entry.model,
          label: entry.label,
          status: 'skipped',
          latencyMs: 0,
          reason: 'No API key configured',
        });
        continue;
      }

      // Fast-skip providers currently in cooldown after 429 rate-limit or timeout
      const cooldownKey = `${entry.providerId}:${entry.model}`;
      const cooldownUntil = this.providerCooldownUntil.get(cooldownKey) ?? 0;
      if (cooldownUntil > Date.now() && entry.providerId !== 'demo-instant') {
        attempts.push({
          entryId: entry.id,
          providerId: entry.providerId,
          model: entry.model,
          label: entry.label,
          status: 'skipped',
          latencyMs: 0,
          reason: 'Cooling down after recent rate-limit/timeout',
        });
        continue;
      }

      const attemptStart = performance.now();
      try {
        const plan = await this.planSingle(entry.providerId, req, entry.model, entry.baseUrl || cfg?.baseUrl);
        this.providerCooldownUntil.delete(cooldownKey);
        const latencyMs = Math.max(1, Math.round(performance.now() - attemptStart));
        attempts.push({
          entryId: entry.id,
          providerId: entry.providerId,
          model: entry.model,
          label: entry.label,
          status: 'succeeded',
          latencyMs,
        });
        return {
          ...plan,
          summary:
            entry.providerId === 'demo-instant' && attempts.some((a) => a.status === 'failed')
              ? `${plan.summary} [Upstream failed: ${attempts
                  .filter((a) => a.status === 'failed')
                  .slice(0, 2)
                  .map((a) => `${a.label}: ${a.reason?.slice(0, 60)}`)
                  .join('; ')}]`
              : plan.summary,
          usedProviderId: entry.providerId,
          usedModel: entry.model,
          usedModelLabel: entry.label,
          failoverUsed: i > 0,
          attempts,
        };
      } catch (err) {
        if (req.signal.aborted) throw err;
        const latencyMs = Math.max(1, Math.round(performance.now() - attemptStart));
        const reason = err instanceof Error ? err.message : String(err);
        if (/429|rate.?limit|quota|timed?\s*out|abort/i.test(reason)) {
          this.providerCooldownUntil.set(cooldownKey, Date.now() + 10_000);
        } else if (/401|403|404|not valid json/i.test(reason)) {
          this.providerCooldownUntil.set(cooldownKey, Date.now() + 60_000);
        }
        attempts.push({
          entryId: entry.id,
          providerId: entry.providerId,
          model: entry.model,
          label: entry.label,
          status: 'failed',
          latencyMs,
          reason,
        });
      }
    }

    const summaryReasons = attempts.map((a) => `${a.label}: ${a.reason || a.status}`).join(' | ');
    throw new Error(`All models in failover chain failed (${summaryReasons})`);
  }

  async plan(providerId: ProviderId, req: PlanRequest): Promise<PlanResponse> {
    const cfg = this.listProviders().find((p) => p.id === providerId);
    return this.planSingle(providerId, req, cfg?.model, cfg?.baseUrl);
  }

  async synthesizeSkillJson(
    prompt: string,
    screenshotBase64: string | undefined,
    autoFailover: boolean,
    preferredProviderId: ProviderId,
  ): Promise<Record<string, unknown> | null> {
    const providerMap = new Map(this.listProviders().map((p) => [p.id, p]));
    const candidates = autoFailover
      ? this.getFailoverChain()
          .filter((e) => e.enabled && e.providerId !== 'demo-instant')
          .map((e) => ({
            providerId: e.providerId,
            model: e.model,
            baseUrl: e.baseUrl || providerMap.get(e.providerId)?.baseUrl,
          }))
      : [
          {
            providerId: preferredProviderId,
            model: providerMap.get(preferredProviderId)?.model,
            baseUrl: providerMap.get(preferredProviderId)?.baseUrl,
          },
        ];

    const controller = new AbortController();
    for (const c of candidates) {
      const cfg = providerMap.get(c.providerId);
      if (!cfg || (cfg.requiresApiKey && !cfg.hasApiKey)) continue;
      try {
        const raw = await this.callModelRaw(
          c.providerId,
          'You are an expert UI analyst. Synthesize a concise, structured Chute App Skill JSON from the provided UI tree and optional screenshot. Return ONLY valid JSON.',
          prompt,
          { model: c.model, baseUrl: c.baseUrl, screenshotBase64, signal: controller.signal },
        );
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) return JSON.parse(match[0]) as Record<string, unknown>;
      } catch {
        // Try next candidate
      }
    }
    return null;
  }

  /**
   * Separate Supervisor/Verifier model that checks whether the current screen/output
   * genuinely satisfies the user's goal, and if not returns concrete steering instructions.
   */
  async verifyGoalCompletion(req: VerifyRequest): Promise<VerifyResponse> {
    const providerMap = new Map(this.listProviders().map((p) => [p.id, p]));
    const chain = this.getFailoverChain().filter((e) => e.enabled && e.providerId !== 'demo-instant');

    // Choose verifier candidate(s): prefer a distinct model from the primary Actor when 'auto'
    let candidates: Array<{ providerId: ProviderId; model: string; baseUrl?: string; label: string }> = [];

    if (req.verifierProvider !== 'auto') {
      const cfg = providerMap.get(req.verifierProvider);
      if (cfg && (!cfg.requiresApiKey || cfg.hasApiKey)) {
        candidates.push({
          providerId: cfg.id,
          model: cfg.model,
          baseUrl: cfg.baseUrl,
          label: cfg.name,
        });
      }
    } else {
      const usable = chain.filter((e) => {
        const cfg = providerMap.get(e.providerId);
        return Boolean(cfg && (!cfg.requiresApiKey || cfg.hasApiKey));
      });
      // Prefer a different provider than the primary Actor (true cross-model Critic)
      const distinct = usable.filter((e) => e.providerId !== req.primaryProviderId);
      const ordered = [...distinct, ...usable.filter((e) => e.providerId === req.primaryProviderId)];
      candidates = ordered.map((e) => ({
        providerId: e.providerId,
        model: e.model,
        baseUrl: e.baseUrl || providerMap.get(e.providerId)?.baseUrl,
        label: e.label,
      }));
    }

    if (candidates.length === 0) {
      return { achieved: true, confidence: 0.5, skipped: true };
    }

    const verifyContextParts = [
      `Original User Goal: ${req.goal}`,
      `Primary Agent Claimed Summary: ${req.claimedSummary}`,
    ];
    if (req.claimedAnswer) {
      verifyContextParts.push(`Primary Agent Claimed Answer: ${req.claimedAnswer}`);
    }
    if (req.previousSteps.length > 0) {
      verifyContextParts.push(`Steps Taken So Far:\n${req.previousSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
    }
    if (req.a11y) {
      verifyContextParts.push(`Current Active Window: "${req.a11y.windowTitle}" (${req.a11y.processName})`);
      if (req.a11y.openWindows && req.a11y.openWindows.length > 0) {
        verifyContextParts.push(`Open Windows: ${JSON.stringify(req.a11y.openWindows.slice(0, 10))}`);
      }
      if (req.a11y.nodes.length > 0) {
        const compact = req.a11y.nodes.slice(0, 35).map((n) => ({ role: n.role, name: n.name }));
        verifyContextParts.push(`Visible UI Elements: ${JSON.stringify(compact)}`);
      }
    }
    const verifyPrompt = verifyContextParts.join('\n');

    for (const cand of candidates) {
      if (req.signal.aborted) {
        const err = new Error('Interrupted');
        err.name = 'AbortError';
        throw err;
      }
      try {
        const rawText = await this.callModelRaw(
          cand.providerId,
          VERIFIER_SYSTEM_PROMPT,
          verifyPrompt,
          {
            model: cand.model,
            baseUrl: cand.baseUrl,
            screenshotBase64: req.screenshotBase64,
            signal: req.signal,
          },
        );
        const match = rawText.match(/\{[\s\S]*\}/);
        if (!match) continue;
        const parsed = JSON.parse(match[0]) as {
          achieved?: boolean;
          confidence?: number;
          answer?: string;
          steering?: string;
        };
        return {
          achieved: Boolean(parsed.achieved),
          confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.8,
          answer: parsed.answer,
          steering: parsed.steering,
          verifierProviderId: cand.providerId,
          verifierModelLabel: cand.label,
        };
      } catch (err) {
        if (req.signal.aborted) throw err;
        // Try next verifier candidate
      }
    }

    return { achieved: true, confidence: 0.5, skipped: true };
  }

  private async callModelRaw(
    providerId: ProviderId,
    systemPrompt: string,
    userPrompt: string,
    opts: {
      model?: string;
      baseUrl?: string;
      screenshotBase64?: string;
      signal: AbortSignal;
    },
  ): Promise<string> {
    const cfg = this.listProviders().find((p) => p.id === providerId);
    if (!cfg) throw new Error(`Provider not found: ${providerId}`);
    const model = opts.model || cfg.model;
    const baseUrl = (opts.baseUrl || cfg.baseUrl || '').replace(/\/+$/, '');
    const apiKey = this.vault.getSecret(`apiKey:${providerId}`);

    if (cfg.requiresApiKey && !apiKey) {
      throw new Error(`No API key configured for ${cfg.name}.`);
    }

    const includeImage = Boolean(opts.screenshotBase64) && cfg.supportsLiveAudioVideo;

    if (providerId === 'gemini-live' || providerId === 'gemini-pro') {
      const parts: Array<Record<string, unknown>> = [{ text: `${systemPrompt}\n\n${userPrompt}` }];
      if (includeImage && opts.screenshotBase64) {
        parts.push({ inline_data: { mime_type: 'image/jpeg', data: opts.screenshotBase64 } });
      }
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey!)}`;
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
        signal: opts.signal,
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return json.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }

    if (providerId === 'anthropic') {
      const content: Array<Record<string, unknown>> = [{ type: 'text', text: userPrompt }];
      if (includeImage && opts.screenshotBase64) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: 'image/jpeg', data: opts.screenshotBase64 },
        });
      }
      const res = await this.fetchFn(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey!,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          system: systemPrompt,
          messages: [{ role: 'user', content }],
        }),
        signal: opts.signal,
      });
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
      const json = (await res.json()) as { content?: Array<{ text?: string }> };
      return json.content?.map((c) => c.text || '').join('\n') || '';
    }

    const userContent: unknown =
      includeImage && opts.screenshotBase64
        ? [
            { type: 'text', text: userPrompt },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${opts.screenshotBase64}` } },
          ]
        : userPrompt;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (providerId === 'openrouter-free') {
      headers['HTTP-Referer'] = 'https://chute.app';
      headers['X-Title'] = 'Chute Desktop';
    }

    const res = await this.fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      }),
      signal: opts.signal,
    });
    if (!res.ok) throw new Error(`${cfg.name} HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content || '';
  }

  private async planSingle(
    providerId: ProviderId,
    req: PlanRequest,
    modelOverride?: string,
    baseUrlOverride?: string,
  ): Promise<PlanResponse> {
    if (providerId === 'demo-instant') {
      return planWithInstantHeuristic(req);
    }

    const cfg = this.listProviders().find((p) => p.id === providerId);
    if (!cfg) throw new Error(`Provider not found: ${providerId}`);
    const model = modelOverride || cfg.model;
    const baseUrl = (baseUrlOverride || cfg.baseUrl || '').replace(/\/+$/, '');
    const apiKey = this.vault.getSecret(`apiKey:${providerId}`);

    if (cfg.requiresApiKey && !apiKey) {
      throw new Error(`No API key configured for ${cfg.name}.`);
    }

    const userContext = buildUserContext(req);
    const includeImage = req.mode !== 'fast-path' && Boolean(req.screenshotBase64) && cfg.supportsLiveAudioVideo;

    // Enforce per-provider timeout so a stalled cloud API never blocks failover
    const timeoutMs =
      providerId === 'ollama-local' ? 25_000 : providerId === 'openrouter-free' ? 20_000 : 12_000;
    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort(new Error('Interrupted'));
    req.signal.addEventListener('abort', onParentAbort, { once: true });
    const timeoutId = setTimeout(
      () => attemptController.abort(new Error(`${cfg.name} timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
    const effectiveSignal = attemptController.signal;

    try {
    if (providerId === 'gemini-live' || providerId === 'gemini-pro') {
      const parts: Array<Record<string, unknown>> = [{ text: `${SYSTEM_PROMPT}\n\n${userContext}` }];
      if (includeImage && req.screenshotBase64) {
        parts.push({
          inline_data: { mime_type: 'image/jpeg', data: req.screenshotBase64 },
        });
      }
      const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey!)}`;
      const res = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
        signal: effectiveSignal,
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const plan = parseJsonPlan(text);
      const pTok = json.usageMetadata?.promptTokenCount;
      const cTok = json.usageMetadata?.candidatesTokenCount;
      const estimated = typeof pTok !== 'number' || typeof cTok !== 'number';
      const promptTokens = typeof pTok === 'number' ? pTok : Math.ceil((SYSTEM_PROMPT.length + userContext.length) / 4);
      const completionTokens = typeof cTok === 'number' ? cTok : Math.max(1, Math.ceil(text.length / 4));
      return {
        ...plan,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        tokensEst: promptTokens + completionTokens,
        tokensEstimated: estimated,
      };
    }

    if (providerId === 'anthropic') {
      const content: Array<Record<string, unknown>> = [{ type: 'text', text: userContext }];
      if (includeImage && req.screenshotBase64) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: 'image/jpeg', data: req.screenshotBase64 },
        });
      }
      const res = await this.fetchFn(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey!,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          system: SYSTEM_PROMPT,
          messages: [{ role: 'user', content }],
        }),
        signal: effectiveSignal,
      });
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
      const json = (await res.json()) as {
        content?: Array<{ text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = json.content?.map((c) => c.text || '').join('\n') || '';
      const plan = parseJsonPlan(text);
      const pTok = json.usage?.input_tokens;
      const cTok = json.usage?.output_tokens;
      const estimated = typeof pTok !== 'number' || typeof cTok !== 'number';
      const promptTokens = typeof pTok === 'number' ? pTok : Math.ceil((SYSTEM_PROMPT.length + userContext.length) / 4);
      const completionTokens = typeof cTok === 'number' ? cTok : Math.max(1, Math.ceil(text.length / 4));
      return {
        ...plan,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        tokensEst: promptTokens + completionTokens,
        tokensEstimated: estimated,
      };
    }

    // OpenAI-compatible path: Groq, OpenRouter, GitHub Models, OpenAI, Cerebras, SambaNova, Fireworks, Hyperbolic, Novita, DeepInfra, Local Ollama
    const userContent: unknown =
      includeImage && req.screenshotBase64
        ? [
            { type: 'text', text: userContext },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${req.screenshotBase64}` } },
          ]
        : userContext;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (providerId === 'openrouter-free') {
      headers['HTTP-Referer'] = 'https://chute.app';
      headers['X-Title'] = 'Chute Desktop';
    }

    const res = await this.fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userContent },
        ],
      }),
      signal: effectiveSignal,
    });
    if (!res.ok) throw new Error(`${cfg.name} HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content || '';
    const plan = parseJsonPlan(text);
    const pTok = json.usage?.prompt_tokens;
    const cTok = json.usage?.completion_tokens;
    const estimated = typeof pTok !== 'number' || typeof cTok !== 'number';
    const promptTokens = typeof pTok === 'number' ? pTok : Math.ceil((SYSTEM_PROMPT.length + userContext.length) / 4);
    const completionTokens = typeof cTok === 'number' ? cTok : Math.max(1, Math.ceil(text.length / 4));
    return {
      ...plan,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      tokensEst: promptTokens + completionTokens,
      tokensEstimated: estimated,
    };
    } finally {
      clearTimeout(timeoutId);
      req.signal.removeEventListener('abort', onParentAbort);
    }
  }
}
