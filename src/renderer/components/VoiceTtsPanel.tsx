import React, { useState } from 'react';
import { Volume2, Subtitles, Play, Sparkles } from 'lucide-react';
import { AppSettings, TtsProviderId, TtsVoiceOption } from '../../shared/types';

interface VoiceTtsPanelProps {
  settings: AppSettings;
  voices: TtsVoiceOption[];
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTestVoice: (provider: TtsProviderId, voice: string, rate: number) => Promise<void>;
}

const PROVIDER_LABELS: Record<TtsProviderId, { title: string; badge: string; desc: string }> = {
  'edge-neural': {
    title: 'Edge Neural Voices',
    badge: 'FREE CLOUD',
    desc: 'Realistic, warm neural voices (English, Dutch & multilingual) with zero API key required.',
  },
  'local-kokoro': {
    title: 'Kokoro / Local TTS',
    badge: 'FREE LOCAL',
    desc: 'Lifelike offline neural speech via local Kokoro-FastAPI or Piper OpenAI-compatible server.',
  },
  'system-natural': {
    title: 'OS Natural Voice',
    badge: 'OFFLINE',
    desc: 'Built-in operating system natural voice with instant zero-network playback.',
  },
  'openai-tts': {
    title: 'OpenAI TTS',
    badge: 'BYOK',
    desc: 'Studio-grade gpt-4o-mini-tts using your OpenAI key.',
  },
};

export const VoiceTtsPanel: React.FC<VoiceTtsPanelProps> = ({
  settings,
  voices,
  onUpdateSettings,
  onTestVoice,
}) => {
  const [testing, setTesting] = useState(false);

  const filteredVoices = voices.filter((v) => v.provider === settings.ttsProvider);
  const providerMeta = PROVIDER_LABELS[settings.ttsProvider];

  const handleProviderChange = (nextProvider: TtsProviderId) => {
    const firstVoice = voices.find((v) => v.provider === nextProvider)?.id || 'auto-natural';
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

  return (
    <div className="grid grid-cols-2 gap-3 text-xs">
      {/* Left: Voice Engine & Realistic Voice Picker */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-sky-400" />
            TTS Voice Engine
          </span>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
            {providerMeta.badge}
          </span>
        </div>

        <select
          aria-label="TTS Engine"
          value={settings.ttsProvider}
          onChange={(e) => handleProviderChange(e.target.value as TtsProviderId)}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
        >
          {(Object.keys(PROVIDER_LABELS) as TtsProviderId[]).map((pid) => (
            <option key={pid} value={pid}>
              {PROVIDER_LABELS[pid].title} ({PROVIDER_LABELS[pid].badge})
            </option>
          ))}
        </select>

        <div className="text-[10px] text-slate-400 leading-snug">{providerMeta.desc}</div>

        <select
          aria-label="TTS Voice"
          value={settings.ttsVoice}
          onChange={(e) => onUpdateSettings({ ttsVoice: e.target.value })}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
        >
          {filteredVoices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} — {v.style}
            </option>
          ))}
        </select>

        {settings.ttsProvider === 'local-kokoro' && (
          <input
            type="text"
            value={settings.ttsLocalBaseUrl}
            onChange={(e) => onUpdateSettings({ ttsLocalBaseUrl: e.target.value })}
            placeholder="http://localhost:8880/v1"
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-[11px]"
          />
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Speaking Speed</span>
            <span className="font-mono text-sky-300">{settings.ttsRate.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min="0.75"
            max="1.4"
            step="0.05"
            value={settings.ttsRate}
            onChange={(e) => onUpdateSettings({ ttsRate: parseFloat(e.target.value) })}
            className="w-full accent-sky-400"
          />
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={handleTest}
          className="w-full flex items-center justify-center gap-1.5 bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold py-1.5 rounded-lg transition-colors"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {testing ? 'Synthesizing Preview...' : 'Preview Voice & Live Caption'}
        </button>
      </div>

      {/* Right: Live Captions & HUD Appearance */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2.5">
        <div className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Subtitles className="w-3.5 h-3.5 text-violet-400" />
          Live Captions & Speech
        </div>

        <label className="flex items-center justify-between cursor-pointer text-slate-300 bg-slate-950/60 px-2.5 py-2 rounded-lg border border-slate-800">
          <div>
            <div className="font-medium text-slate-200">Stylish Live Captions</div>
            <div className="text-[10px] text-slate-400">
              Show textual answers & analytics results in a minimalist floating caption bar.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.liveCaptionsEnabled}
            onChange={(e) => onUpdateSettings({ liveCaptionsEnabled: e.target.checked })}
            className="accent-violet-400 ml-2"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer text-slate-300 bg-slate-950/60 px-2.5 py-2 rounded-lg border border-slate-800">
          <div>
            <div className="font-medium text-slate-200">Spoken Voice Feedback</div>
            <div className="text-[10px] text-slate-400">
              Read answers aloud using your selected realistic voice (auto-falls back offline).
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.voiceFeedback}
            onChange={(e) => onUpdateSettings({ voiceFeedback: e.target.checked })}
            className="accent-sky-400 ml-2"
          />
        </label>

        <div className="bg-slate-950/70 border border-slate-800/80 rounded-lg p-2.5 text-[10px] text-slate-400 space-y-1">
          <div className="text-slate-200 font-medium flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-amber-400" />
            Tip: Minimalist HUD Levels
          </div>
          <div>
            Use the collapse buttons in the top-right of the HUD to switch between{' '}
            <span className="text-slate-200">Full HUD</span> →{' '}
            <span className="text-slate-200">Compact Bar</span> →{' '}
            <span className="text-slate-200">Side Screen Indicator</span> (click the side pill anytime to reopen).
          </div>
        </div>
      </div>
    </div>
  );
};
