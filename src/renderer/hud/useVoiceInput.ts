import { useCallback, useEffect, useRef } from 'react';
import { isStopPhrase } from '../../shared/speech';
import { useChuteStore } from '../store/useChuteStore';
import { AudioClipRecorder, Heard, playVoiceChime, voiceFloor, VoiceBargeInMonitor } from '../audio/voicePipeline';
import { stopSpeechPlayback } from '../audio/ttsPlayer';

const isBusy = (status: string) => status === 'thinking' || status === 'acting' || status === 'question';

/** Everything between the microphone and a command: live words, barge-in and hands-free turns. */
export function useVoiceInput(): { toggleVoice: () => void; cancelVoice: () => void } {
  const { settings, status, isSpeaking, isListeningVoice, pendingQuestion } = useChuteStore();
  // A ref, not state: two events in the same frame must not open two microphones.
  const recorderRef = useRef<AudioClipRecorder | null>(null);
  const monitorRef = useRef<VoiceBargeInMonitor | null>(null);
  const wasSpeakingRef = useRef(false);

  const deliver = useCallback(async (text: string) => {
    const s = useChuteStore.getState();
    if (isStopPhrase(text)) {
      if (isBusy(s.status)) await s.interrupt();
    } else if (s.pendingQuestion?.signIn) {
      // Saying yes to a sign-in, or a password, is not for a microphone.
    } else if (s.pendingQuestion) {
      await s.answerQuestion(s.pendingQuestion.id, text);
    } else if (isBusy(s.status) && !s.run?.automation) {
      await s.steerSession(text, false);
    } else {
      await s.submit(text, { spoken: true });
    }
  }, []);

  const listen = useCallback(async (heard?: Heard) => {
    if (recorderRef.current) return;
    const recorder = new AudioClipRecorder();
    recorderRef.current = recorder;
    const { settings: cfg, setVoice, setListeningVoice } = useChuteStore.getState();
    const live = cfg.voiceLiveTranscript ?? true;
    const caption = (text: string | null, subtitle?: string) => {
      if (live && cfg.liveCaptionsEnabled) void window.chute?.setCaption(text, subtitle, 'user');
    };

    stopSpeechPlayback();
    // Nobody needs to hear that Chute listens while they are talking to it.
    if (cfg.voiceChimesEnabled && !heard) playVoiceChime('listen');
    setVoice({ voiceTranscript: { text: '', final: false }, voiceNotice: null, voiceLevel: 0 });
    setListeningVoice(true);

    const result = await recorder.recordAndTranscribe({
      engine: cfg.voiceSttEngine ?? 'auto',
      language: cfg.voiceLanguage ?? 'en-US',
      silenceMs: cfg.voiceSilenceMs ?? 1300,
      vadThreshold: voiceFloor(cfg.voiceVadSensitivity),
      live,
      heard,
      onLevel: (rms) => setVoice({ voiceLevel: Math.min(1, rms * 8) }),
      onPartial: (text) => {
        setVoice({ voiceTranscript: { text, final: false } });
        caption(text, 'Listening');
      },
      onStopped: () => setListeningVoice(false),
    });
    recorderRef.current = null;
    setListeningVoice(false);
    setVoice({ voiceLevel: 0 });

    if (result.outcome !== 'spoken') {
      setVoice({
        voiceTranscript: null,
        voiceNotice: result.outcome === 'failed' ? (result.error ?? 'Voice input failed.') : null,
      });
      caption(null);
      return;
    }
    const words = { text: result.text, final: true };
    setVoice({ voiceTranscript: words });
    caption(result.text, 'You said');
    setTimeout(() => {
      if (useChuteStore.getState().voiceTranscript === words) setVoice({ voiceTranscript: null });
    }, 6000);
    await deliver(result.text);
  }, [deliver]);

  const toggleVoice = useCallback(() => {
    // A second press means "I am done talking", not "forget it"; Esc does that.
    if (recorderRef.current) recorderRef.current.stop();
    else void listen();
  }, [listen]);

  const cancelVoice = useCallback(() => recorderRef.current?.cancel(), []);

  // Talking over Chute's voice interrupts the voice. During silent work the microphone stays closed: any
  // noise in the room used to abort the run there.
  useEffect(() => {
    if (!settings.voiceBargeIn || !isSpeaking || isListeningVoice) return undefined;
    const monitor = new VoiceBargeInMonitor();
    monitorRef.current = monitor;
    void monitor.start({
      floor: voiceFloor(settings.voiceVadSensitivity),
      onBargeIn: (heard) => void listen(heard),
    });
    return () => monitor.stop();
  }, [settings.voiceBargeIn, settings.voiceVadSensitivity, isSpeaking, isListeningVoice, listen]);

  // Hands-free conversation: listen again once Chute has finished its answer.
  useEffect(() => {
    const finished = wasSpeakingRef.current && !isSpeaking;
    wasSpeakingRef.current = isSpeaking;
    if (!finished || !settings.voiceConversationMode || isBusy(status) || pendingQuestion) return undefined;
    const timer = setTimeout(() => void listen(), 280);
    return () => clearTimeout(timer);
    // Only the end of speech starts a new turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSpeaking]);

  useEffect(
    () => () => {
      monitorRef.current?.stop();
      recorderRef.current?.cancel();
    },
    [],
  );

  return { toggleVoice, cancelVoice };
}
