import React from 'react';
import { useChuteStore } from '../store/useChuteStore';

/** Shows the microphone level and the words Chute hears, while they are being spoken. */
export const VoiceTranscript: React.FC = () => {
  const { isListeningVoice, voiceTranscript, voiceLevel, voiceNotice, settings } = useChuteStore();

  if (voiceNotice) {
    return (
      <p role="alert" className="no-drag mt-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
        {voiceNotice}
      </p>
    );
  }
  if (!isListeningVoice && !voiceTranscript) return null;

  const words = settings.voiceLiveTranscript !== false || voiceTranscript?.final ? voiceTranscript?.text : '';
  return (
    <div className="no-drag mt-2 flex items-center gap-3 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2">
      <div className="flex h-5 shrink-0 items-center gap-[3px]" aria-hidden="true">
        {[0.5, 0.8, 1, 0.8, 0.5].map((weight, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full bg-rose-400 transition-[height] duration-75"
            style={{ height: `${isListeningVoice ? 4 + voiceLevel * weight * 16 : 4}px` }}
          />
        ))}
      </div>
      <p
        aria-live="polite"
        data-testid="voice-transcript"
        className={`min-w-0 flex-1 break-words text-sm ${voiceTranscript?.final ? 'text-slate-50' : 'text-slate-300'}`}
      >
        {words || (isListeningVoice ? 'Listening...' : 'Transcribing...')}
      </p>
      {isListeningVoice && <span className="shrink-0 text-[10px] text-slate-500">Esc cancels</span>}
    </div>
  );
};
