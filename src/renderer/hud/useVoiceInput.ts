import { useCallback, useEffect, useRef, useState } from 'react';
import { isOwnVoice, isStopPhrase } from '../../shared/speech';
import { useChuteStore } from '../store/useChuteStore';
import { AudioClipRecorder, Heard, playVoiceChime, VoiceCaptureResult, voiceFloor, VoiceBargeInMonitor } from '../audio/voicePipeline';
import { OwnVoice } from '../audio/ownVoice';
import { holdSpeech, playingLevel, releaseSpeech, speechText, stopSpeechPlayback } from '../audio/ttsPlayer';

const isBusy = (status: string) => status === 'thinking' || status === 'acting' || status === 'question';

/** Everything between the microphone and a command: live words, barge-in and hands-free turns. */
export function useVoiceInput(): { toggleVoice: () => void; cancelVoice: () => void } {
  const { settings, status, isSpeaking, isListeningVoice, pendingQuestion } = useChuteStore();
  // A ref, not state: two events in the same frame must not open two microphones.
  const recorderRef = useRef<AudioClipRecorder | null>(null);
  const monitorRef = useRef<VoiceBargeInMonitor | null>(null);
  const wasSpeakingRef = useRef(false);
  const ownVoiceRef = useRef(new OwnVoice());
  /** From the first sound until it is known what was said. */
  const [inTurn, setInTurn] = useState(false);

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
    if (recorderRef.current) {
      heard?.mic.close();
      return;
    }
    const recorder = new AudioClipRecorder();
    recorderRef.current = recorder;
    setInTurn(true);
    const { settings: cfg, setVoice, setListeningVoice } = useChuteStore.getState();
    const live = cfg.voiceLiveTranscript ?? true;
    const caption = (text: string | null, subtitle?: string) => {
      if (live && cfg.liveCaptionsEnabled) void window.chute?.setCaption(text, subtitle, 'user');
    };

    // Talked over, Chute only pauses until it is sure that it was not its own voice.
    if (!heard) stopSpeechPlayback();
    holdSpeech();
    const mine = (text: string) => Boolean(heard) && isOwnVoice(text, speechText());
    // Nobody needs to hear that Chute listens while they are talking to it.
    if (cfg.voiceChimesEnabled && !heard) playVoiceChime('listen');
    setVoice({ voiceTranscript: { text: '', final: false }, voiceNotice: null, voiceLevel: 0 });
    setListeningVoice(true);

    const result = await recorder.recordAndTranscribe({
      mic: cfg,
      engine: cfg.voiceSttEngine ?? 'auto',
      language: cfg.voiceLanguage ?? 'en-US',
      silenceMs: cfg.voiceSilenceMs ?? 1300,
      vadThreshold: voiceFloor(cfg.voiceVadSensitivity),
      live,
      heard,
      onLevel: (rms) => setVoice({ voiceLevel: Math.min(1, rms * 8) }),
      onPartial: (text) => {
        if (mine(text)) return;
        setVoice({ voiceTranscript: { text, final: false } });
        caption(text, 'Listening');
      },
      onStopped: () => setListeningVoice(false),
    }).catch((err: unknown): VoiceCaptureResult => ({ outcome: 'failed', text: '', error: err instanceof Error ? err.message : String(err) }));
    recorderRef.current = null;
    const wasMe = heard && (result.outcome === 'silent' || (result.outcome === 'spoken' && !result.wentOn && mine(result.text)));
    if (wasMe) ownVoiceRef.current.wasMe(heard.echo);
    else if (heard && result.outcome !== 'failed') {
      // Stopped by the user, so it is no end after which Chute listens again.
      wasSpeakingRef.current = false;
      stopSpeechPlayback();
    }
    setListeningVoice(false);
    setInTurn(false);
    releaseSpeech();
    setVoice({ voiceLevel: 0 });

    if (result.outcome !== 'spoken' || wasMe) {
      setVoice({
        voiceTranscript: null,
        voiceNotice: result.outcome === 'failed' ? (result.error ?? 'Voice input failed.') : null,
      });
      caption(null);
      return;
    }
    const words = { text: result.text, final: true };
    setVoice({ voiceTranscript: words, ...(result.unfiltered && { voiceNotice: 'The microphone filter could not start, so Chute hears you without it.' }) });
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
    if (!settings.voiceBargeIn || !isSpeaking || isListeningVoice || inTurn) return undefined;
    const monitor = new VoiceBargeInMonitor();
    monitorRef.current = monitor;
    void monitor.start({
      mic: useChuteStore.getState().settings,
      floor: voiceFloor(settings.voiceVadSensitivity),
      own: ownVoiceRef.current,
      playing: playingLevel,
      onBargeIn: (heard) => void listen(heard),
    });
    return () => monitor.stop();
  }, [settings.voiceBargeIn, settings.voiceVadSensitivity, isSpeaking, isListeningVoice, inTurn, listen]);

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
      releaseSpeech();
    },
    [],
  );

  return { toggleVoice, cancelVoice };
}
