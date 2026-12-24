import React from 'react';
import { useChuteStore } from '../store/useChuteStore';

/** Shows the microphone level and the words Chute hears, while they are being spoken. */
export const VoiceTranscript: React.FC = () => {
  const { isListeningVoice, voiceTranscript, voiceLevel, voiceNotice, settings, setVoice } = useChuteStore();

  if (voiceNotice) {
    return (
      <button type="button" role="alert" title="Dismiss" onClick={() => setVoice({ voiceNotice: null })} className="no-drag min-w-0 flex-1 text-left text-[15px] text-amber-300">
        {voiceNotice}
      </button>
    );
  }
  if (!isListeningVoice && !voiceTranscript) return null;

  const words = settings.voiceLiveTranscript !== false || voiceTranscript?.final ? voiceTranscript?.text : '';
  return (
    <div className="no-drag flex min-w-0 flex-1 items-center gap-3">
      <div className="flex h-6 shrink-0 items-center gap-[3px]" aria-hidden="true">
        {[0.5, 0.8, 1, 0.8, 0.5].map((weight, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full bg-sky-300 transition-[height] duration-75"
            style={{ height: `${isListeningVoice ? 4 + voiceLevel * weight * 20 : 4}px` }}
          />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <p aria-live="polite" data-testid="voice-transcript" className={`break-words text-[17px] leading-snug ${words ? 'text-slate-50' : 'text-slate-400'}`}>
          {words || (isListeningVoice ? 'Listening...' : 'Transcribing...')}
        </p>
        {isListeningVoice && <p className="text-[13px] text-slate-400">Pause to send, or press Esc to cancel.</p>}
      </div>
    </div>
  );
};
