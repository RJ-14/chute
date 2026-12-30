import React, { useEffect, useState } from 'react';
import {
  Volume2,
  Subtitles,
  Play,
  Square,
  Mic,
  KeyRound,
  ExternalLink,
  Check,
  AlertTriangle,
  Radio,
} from 'lucide-react';
import {
  AppSettings,
  SttProviderId,
  TtsProviderId,
  TtsProviderMeta,
  TtsVoiceOption,
} from '../../shared/types';
import { VoiceCommands } from './VoiceCommands';
import { OwnSpeech } from './OwnSpeech';
import { WakeWordSetting } from './WakeWordSetting';
import { listSystemVoices, SystemVoiceOption } from '../audio/ttsPlayer';

interface VoiceTtsPanelProps {
  settings: AppSettings;
  voices: TtsVoiceOption[];
  providers?: TtsProviderMeta[];
  isSpeaking?: boolean;
  lastNotice?: { ok: boolean; text: string } | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTestVoice: (provider: TtsProviderId, voice: string, rate: number) => Promise<unknown>;
  onSaveTtsKey?: (provider: TtsProviderId, apiKey: string) => Promise<void>;
  onOpenKeyPage?: (url: string) => void;
  onStopSpeaking?: () => void;
}

const FALLBACK_LABELS: Record<TtsProviderId, { title: string; badge: string; desc: string }> = {
  'edge-neural': {
    title: 'Microsoft Edge Neural',
    badge: 'free',
    desc: 'Realistic multilingual neural voices without a key.',
  },
  'groq-orpheus': {
    title: 'Groq Orpheus (Canopy Labs)',
    badge: 'free tier',
    desc: 'Expressive conversational voices on Groq free tier — reuses your Groq key.',
  },
  'gemini-tts': {
    title: 'Google Gemini TTS',
    badge: 'free tier',
    desc: 'High-fidelity Gemini 2.5 Flash neural speech — reuses your Gemini key.',
  },
  'openai-tts': {
    title: 'OpenAI gpt-4o-mini-tts',
    badge: 'cloud',
    desc: 'Natural, expressive OpenAI speech — reuses your OpenAI key.',
  },
  'elevenlabs-tts': {
    title: 'ElevenLabs Flash v2.5',
    badge: 'paid',
    desc: 'Gold-standard ultra-realistic human prosody (~75ms TTFB).',
  },
  'cartesia-sonic': {
    title: 'Cartesia Sonic 2',
    badge: 'paid',
    desc: 'Conversational real-time voices engineered for sub-90ms turn taking.',
  },
  'deepgram-aura': {
    title: 'Deepgram Aura 2',
    badge: 'paid',
    desc: 'Crisp, fast conversational voices built for live desktop assistants.',
  },
  'local-kokoro': {
    title: 'Kokoro-82M (Local Neural)',
    badge: 'on this computer',
    desc: 'Ultra-realistic 82M open-weights neural TTS via local Kokoro-FastAPI.',
  },
  'local-piper': {
    title: 'Piper TTS (Local Ultra-Light)',
    badge: 'on this computer',
    desc: 'Blazing-fast 15–60MB offline CPU voice server (OpenAI-compat or native HTTP).',
  },
  'system-natural': {
    title: 'OS System Voices',
    badge: 'offline',
    desc: 'Built-in operating system voices with instant zero-network playback.',
  },
};

export const VoiceTtsPanel: React.FC<VoiceTtsPanelProps> = ({
  settings,
  voices,
  providers = [],
  isSpeaking = false,
  lastNotice = null,
  onUpdateSettings,
  onTestVoice,
  onSaveTtsKey,
  onOpenKeyPage,
  onStopSpeaking,
}) => {
  const [testing, setTesting] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [savedKeyOk, setSavedKeyOk] = useState(false);
  const [systemVoices, setSystemVoices] = useState<SystemVoiceOption[]>([]);

  useEffect(() => {
    const load = () => setSystemVoices(listSystemVoices());
    load();
    if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
      window.speechSynthesis.addEventListener?.('voiceschanged', load);
      return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load);
    }
    return undefined;
  }, []);

  const activeProviderMeta = providers.find((p) => p.id === settings.ttsProvider);
  const labelMeta = FALLBACK_LABELS[settings.ttsProvider] || FALLBACK_LABELS['edge-neural'];

  const filteredVoices = voices.filter((v) => v.provider === settings.ttsProvider);
  const displayTitle = activeProviderMeta?.name || labelMeta.title;
  const displayBadge = activeProviderMeta?.badge || labelMeta.badge;
  const displayDesc = activeProviderMeta?.description || labelMeta.desc;

  const handleProviderChange = (nextProvider: TtsProviderId) => {
    const firstVoice =
      nextProvider === 'system-natural'
        ? 'auto-natural'
        : voices.find((v) => v.provider === nextProvider)?.id || 'auto-natural';
    setApiKeyDraft('');
    setSavedKeyOk(false);
    onUpdateSettings({ ttsProvider: nextProvider, ttsVoice: firstVoice });
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await onTestVoice(settings.ttsProvider, settings.ttsVoice, settings.ttsRate);
    } finally {
      setTesting(false);
    }
  };

  const handleSaveKey = async () => {
    if (!onSaveTtsKey || !apiKeyDraft.trim()) return;
    await onSaveTtsKey(settings.ttsProvider, apiKeyDraft.trim());
    setApiKeyDraft('');
    setSavedKeyOk(true);
    setTimeout(() => setSavedKeyOk(false), 1800);
  };

  return (
    <div className="panel-stack">
      {/* Left: Chute's voice & Parameters */}
      <div className="panel-group space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-slate-400" />
            Chute's voice
          </span>
          <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
            {displayBadge}
          </span>
        </div>

        <select
          aria-label="TTS Engine"
          value={settings.ttsProvider}
          onChange={(e) => handleProviderChange(e.target.value as TtsProviderId)}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
        >
          <optgroup label="Free">
            <option value="edge-neural">Microsoft Edge Neural (free)</option>
            <option value="groq-orpheus">Groq Orpheus — Canopy Labs (free tier)</option>
            <option value="gemini-tts">Google Gemini 2.5 Flash TTS (free tier)</option>
          </optgroup>
          <optgroup label="Paid">
            <option value="elevenlabs-tts">ElevenLabs Flash v2.5</option>
            <option value="cartesia-sonic">Cartesia Sonic 2</option>
            <option value="deepgram-aura">Deepgram Aura 2</option>
            <option value="openai-tts">OpenAI gpt-4o-mini-tts</option>
          </optgroup>
          <optgroup label="On this computer">
            <option value="local-kokoro">Kokoro-82M Neural</option>
            <option value="local-piper">Piper TTS</option>
            <option value="system-natural">Voices of this computer</option>
          </optgroup>
        </select>

        <div className="text-xs text-slate-400 leading-snug">{displayDesc}</div>

        <select
          aria-label="TTS Voice"
          value={settings.ttsVoice}
          onChange={(e) => onUpdateSettings({ ttsVoice: e.target.value })}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
        >
          {settings.ttsProvider === 'system-natural' ? (
            <>
              <option value="auto-natural">Best available</option>
              {systemVoices.map((sv) => (
                <option key={sv.id} value={sv.id}>
                  {sv.name} ({sv.lang})
                </option>
              ))}
            </>
          ) : (
            filteredVoices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} — {v.style}
              </option>
            ))
          )}
        </select>

        {/* Cloud API Key status / input for keyed TTS engines */}
        {(activeProviderMeta?.requiresKey ||
          ['elevenlabs-tts', 'cartesia-sonic', 'deepgram-aura', 'groq-orpheus', 'gemini-tts', 'openai-tts'].includes(
            settings.ttsProvider,
          )) && (
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-2 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1 text-slate-300 font-medium">
                <KeyRound className="w-3 h-3 text-slate-400" />
                {activeProviderMeta?.hasKey
                  ? activeProviderMeta.reusesAiProviderKey
                    ? 'Key ready (shared or dedicated)'
                    : 'Dedicated key saved'
                  : `API key needed for ${displayTitle}`}
              </span>
              {activeProviderMeta?.apiKeyUrl && onOpenKeyPage && (
                <button
                  type="button"
                  onClick={() => onOpenKeyPage(activeProviderMeta.apiKeyUrl!)}
                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
                >
                  Get Key
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <input
                type="password"
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder={
                  activeProviderMeta?.hasKey ? 'Optional override key…' : 'Paste TTS API key…'
                }
                className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => void handleSaveKey()}
                className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/30 text-xs font-medium"
              >
                {savedKeyOk ? <Check className="w-3 h-3" /> : 'Save'}
              </button>
            </div>
          </div>
        )}

        {settings.ttsProvider === 'local-kokoro' && (
          <input
            type="text"
            aria-label="Kokoro Base URL"
            value={settings.ttsLocalBaseUrl}
            onChange={(e) => onUpdateSettings({ ttsLocalBaseUrl: e.target.value })}
            placeholder="http://localhost:8880/v1"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-[13px]"
          />
        )}

        {settings.ttsProvider === 'local-piper' && (
          <input
            type="text"
            aria-label="Piper Base URL"
            value={settings.ttsPiperBaseUrl ?? 'http://localhost:5000'}
            onChange={(e) => onUpdateSettings({ ttsPiperBaseUrl: e.target.value })}
            placeholder="http://localhost:5000"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-[13px]"
          />
        )}

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Speed</span>
              <span className="font-mono text-sky-300">{settings.ttsRate.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min="0.75"
              max="1.4"
              step="0.05"
              value={settings.ttsRate}
              onChange={(e) => onUpdateSettings({ ttsRate: parseFloat(e.target.value) })}
              className="w-full accent-sky-500"
            />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Volume</span>
              <span className="font-mono text-sky-300">
                {Math.round((settings.ttsVolume ?? 0.95) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0.1"
              max="1"
              step="0.05"
              value={settings.ttsVolume ?? 0.95}
              onChange={(e) => onUpdateSettings({ ttsVolume: parseFloat(e.target.value) })}
              className="w-full accent-sky-500"
            />
          </div>
        </div>

        {(settings.ttsProvider === 'edge-neural' || settings.ttsProvider === 'system-natural') && (
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Pitch</span>
              <span className="font-mono text-sky-300">{(settings.ttsPitch ?? 1.0).toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min="0.8"
              max="1.25"
              step="0.05"
              value={settings.ttsPitch ?? 1.0}
              onChange={(e) => onUpdateSettings({ ttsPitch: parseFloat(e.target.value) })}
              className="w-full accent-sky-500"
            />
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="flex-1 flex items-center justify-center gap-1.5 bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-white font-semibold py-1.5 rounded-lg transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {testing ? 'Synthesizing…' : 'Try this voice'}
          </button>
          {isSpeaking && onStopSpeaking && (
            <button
              type="button"
              onClick={onStopSpeaking}
              title="Stop speaking"
              className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          )}
        </div>

        {lastNotice && (
          <div
            className={`text-xs leading-snug px-2 py-1.5 rounded-lg border flex items-start gap-1.5 ${
              lastNotice.ok
                ? 'bg-slate-800 text-emerald-300 border-transparent'
                : 'bg-amber-500/10 text-amber-200 border-amber-500/30'
            }`}
          >
            {lastNotice.ok ? (
              <Check className="w-3 h-3 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
            )}
            <span>{lastNotice.text}</span>
          </div>
        )}
      </div>

      {/* Right: Conversational Audio Pipeline, Barge-In & STT */}
      <div className="panel-group space-y-2.5">
        <div className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 text-slate-400" />
          Listening
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <select
            aria-label="STT Engine"
            value={settings.voiceSttEngine === 'browser-webspeech' ? 'auto' : (settings.voiceSttEngine ?? 'auto')}
            onChange={(e) => onUpdateSettings({ voiceSttEngine: e.target.value as SttProviderId })}
            className="col-span-2 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[13px] text-slate-100"
          >
            <option value="auto">Automatic</option>
            <option value="local-moonshine">On this computer: Moonshine (English)</option>
            <option value="local-parakeet">On this computer: Parakeet (25 languages)</option>
            <option value="groq-whisper">Groq Whisper Turbo (Free)</option>
            <option value="openai-whisper">OpenAI Whisper</option>
            <option value="local-whisper">Local Whisper Server</option>
          </select>
          <select
            aria-label="Voice Language"
            value={settings.voiceLanguage ?? 'en-US'}
            onChange={(e) => onUpdateSettings({ voiceLanguage: e.target.value })}
            className="bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-1.5 text-[13px] text-slate-100"
          >
            <option value="en-US">EN-US</option>
            <option value="en-GB">EN-GB</option>
            <option value="nl-NL">NL-NL</option>
            <option value="de-DE">DE-DE</option>
            <option value="fr-FR">FR-FR</option>
            <option value="es-ES">ES-ES</option>
          </select>
        </div>

        {settings.voiceSttEngine === 'local-whisper' && (
          <input
            type="text"
            aria-label="Local Whisper URL"
            value={settings.voiceLocalSttBaseUrl ?? 'http://localhost:8000/v1'}
            onChange={(e) => onUpdateSettings({ voiceLocalSttBaseUrl: e.target.value })}
            placeholder="http://localhost:8000/v1"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-100 font-mono text-xs"
          />
        )}

        <OwnSpeech />
        <WakeWordSetting />
        <VoiceCommands />

        <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5">
          <div>
            <div className="font-medium text-slate-200 flex items-center gap-1">
              <Mic className="w-3 h-3 text-slate-400" />
              Interrupt by talking
            </div>
            <div className="text-xs text-slate-400">
              Chute stops speaking when you start.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.voiceBargeIn ?? true}
            onChange={(e) => onUpdateSettings({ voiceBargeIn: e.target.checked })}
            className="accent-sky-500 ml-2"
          />
        </label>

        {(settings.voiceBargeIn ?? true) && (
          <div className="space-y-0.5 px-1">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Microphone sensitivity</span>
            </div>
            <input
              type="range"
              min="0.015"
              max="0.12"
              step="0.005"
              value={settings.voiceVadSensitivity ?? 0.045}
              aria-label="Microphone sensitivity"
              onChange={(e) => onUpdateSettings({ voiceVadSensitivity: parseFloat(e.target.value) })}
              className="w-full accent-sky-500"
            />
            <div className="flex justify-between text-xs text-slate-400">
              <span>Only a loud voice</span>
              <span>Also a soft voice</span>
            </div>
          </div>
        )}

        <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5">
          <div>
            <div className="font-medium text-slate-200">Keep the conversation going</div>
            <div className="text-xs text-slate-400">
              Listens again after each answer.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.voiceConversationMode ?? false}
            onChange={(e) => onUpdateSettings({ voiceConversationMode: e.target.checked })}
            className="accent-sky-500 ml-2"
          />
        </label>

        <div className="space-y-0.5 px-1">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Pause before sending</span>
            <span className="font-mono text-sky-300">{settings.voiceSilenceMs ?? 1300}ms</span>
          </div>
          <input
            type="range"
            min="700"
            max="2500"
            step="100"
            value={settings.voiceSilenceMs ?? 1300}
            onChange={(e) => onUpdateSettings({ voiceSilenceMs: parseInt(e.target.value, 10) })}
            className="w-full accent-sky-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5 text-xs">
            <span>Speak while writing</span>
            <input
              type="checkbox"
              checked={settings.ttsStreamSentences ?? true}
              onChange={(e) => onUpdateSettings({ ttsStreamSentences: e.target.checked })}
              className="accent-sky-500"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5 text-xs">
            <span>Sounds</span>
            <input
              type="checkbox"
              checked={settings.voiceChimesEnabled ?? true}
              onChange={(e) => onUpdateSettings({ voiceChimesEnabled: e.target.checked })}
              className="accent-sky-500"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5 text-xs">
            <span className="flex items-center gap-1">
              <Subtitles className="w-3 h-3 text-slate-400" />
              Answers on screen
            </span>
            <input
              type="checkbox"
              checked={settings.liveCaptionsEnabled}
              onChange={(e) => onUpdateSettings({ liveCaptionsEnabled: e.target.checked })}
              className="accent-sky-500"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5 text-xs">
            <span>Show what I say</span>
            <input
              type="checkbox"
              checked={settings.voiceLiveTranscript ?? true}
              onChange={(e) => onUpdateSettings({ voiceLiveTranscript: e.target.checked })}
              className="accent-rose-400"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5 text-xs">
            <span>Speak answers</span>
            <input
              type="checkbox"
              checked={settings.voiceFeedback}
              onChange={(e) => onUpdateSettings({ voiceFeedback: e.target.checked })}
              className="accent-sky-500"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
