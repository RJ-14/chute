import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanTranscript, isOwnVoice, isStopPhrase } from '../../shared/speech';
import { afterWake } from '../../shared/wake';
import { useChuteStore } from '../store/useChuteStore';
import { mayAnswer, nameOf, OWNER, speechOf, UNKNOWN } from '../../shared/people';
import { recognizes } from '../../shared/voice';
import { Recognition } from '../audio/recognizer';
import { AudioClipRecorder, Heard, playVoiceChime, VoiceCaptureResult, voiceFloor, VoiceBargeInMonitor } from '../audio/voicePipeline';
import { OwnVoice } from '../audio/ownVoice';
import { useWakeWord } from './useWakeWord';
import { commandFor, SPEECH_HINT } from '../../shared/commands';
import { firstCard } from './EventCard';
import { obey, phraseNames, stopFollowing } from './following';
import { holdSpeech, onOwnVoice, playingLevel, releaseSpeech, speechText, stopSpeechPlayback } from '../audio/ttsPlayer';

const isBusy = (status: string) => status === 'thinking' || status === 'acting' || status === 'question';

/** Everything between the microphone and a command: live words, barge-in and hands-free turns. */
/** Asked "was that you?", the user has this long. */
export const DOUBT_MS = 8000;
const OTHER_SHOWN_MS = 2500;
/** A television that was heard this short ago is probably still on. */
const OTHERS_MS = 60_000;
/** After this many times Chute's voice is no longer paused before it is sure who talks. */
const FALSE_PAUSES = 2;

/** Brings the bar in view for somebody who called Chute. Gives back how to put it away, when nothing came of it. */
function bringUp(): (keep: boolean) => void {
  const { settings, setHudLevel } = useChuteStore.getState();
  const before = settings.hudLevel;
  const orb = before === 'edge-pill';
  const hidden = Promise.resolve(window.chute?.wakeShow?.(true)).catch(() => false);
  if (orb) void setHudLevel('full');
  return (keep) => {
    if (keep) return;
    if (orb) void setHudLevel(before);
    void hidden.then((was) => was && window.chute?.wakeShow(false));
  };
}

export function useVoiceInput(): { toggleVoice: () => void; cancelVoice: () => void } {
  const { settings, status, isSpeaking, isListeningVoice, pendingQuestion } = useChuteStore();
  /** Chute writes along or translates. From a microphone, that has it. */
  const following = useChuteStore((s) => (s.follow && !s.follow.endedAt ? s.follow.source : undefined));
  // A ref, not state: two events in the same frame must not open two microphones.
  const recorderRef = useRef<AudioClipRecorder | null>(null);
  const monitorRef = useRef<VoiceBargeInMonitor | null>(null);
  const wasSpeakingRef = useRef(false);
  /** Said once, not after every sentence. */
  const toldRef = useRef(new Set<string>());
  const ownVoiceRef = useRef(new OwnVoice());
  /** Whose voice was recognized last. */
  const lastRef = useRef<{ who: string; at: number } | undefined>(undefined);
  /** When somebody was heard whom Chute does not listen to. */
  const othersRef = useRef(0);
  /** How often this answer was paused for somebody Chute does not listen to. */
  const pausesRef = useRef(0);
  /** From the first sound until it is known what was said. */
  const [inTurn, setInTurn] = useState(false);

  /** Undefined without anything to recognize: then the microphone is used as it always was. */
  const recognition = useCallback((): Recognition | undefined => {
    const { voices, settings: cfg } = useChuteStore.getState();
    if (!recognizes(voices)) return undefined;
    const chosen = cfg.voiceListenTo === 'everyone' ? [] : cfg.voiceListenTo.filter((id) => id in voices.profiles);
    return new Recognition({
      listenTo: chosen.length > 0 ? chosen : 'everyone',
      last: () => lastRef.current && { who: lastRef.current.who, ago: Date.now() - lastRef.current.at },
      separates: cfg.voiceSeparation && voices.separator === 'ready',
      othersLately: Date.now() - othersRef.current < OTHERS_MS,
    });
  }, []);

  /** `named`: it began with Chute's name, which is no longer in the text. */
  const deliver = useCallback(async (text: string, who?: string, named = false) => {
    const s = useChuteStore.getState();
    const said = commandFor(text, phraseNames(), named);
    const command = said?.command;
    // While a question waits, only stopping goes before the answer.
    if (command && (!s.pendingQuestion || command.do === 'stop' || command.do === 'stopListening')) {
      await obey(command, who, said?.more);
    } else if (isStopPhrase(text)) {
      if (isBusy(s.status)) await s.interrupt();
    } else if (s.pendingQuestion?.signIn) {
      // Saying yes to a sign-in, or a password, is not for a microphone.
    } else if (s.pendingQuestion) {
      if (mayAnswer(s.pendingQuestion, who)) await s.answerQuestion(s.pendingQuestion.id, text, { who });
      else s.setVoice({ voiceNotice: s.pendingQuestion.leave ? 'Answer this on the screen.' : 'This question is for somebody else.' });
    } else if (firstCard(s.cards)?.kind === 'question') {
      const card = firstCard(s.cards)!;
      await s.answerCard(card.id, text);
    } else if (isBusy(s.status) && !s.run?.automation) {
      await s.steerSession(text, false, undefined, who);
    } else {
      await s.submit(text, { spoken: true, who });
    }
  }, []);

  const listen = useCallback(async (heard?: Heard) => {
    if (recorderRef.current) {
      heard?.mic.close();
      return;
    }
    const recorder = new AudioClipRecorder();
    recorderRef.current = recorder;
    /** Somebody talked over Chute. Woken by its name is as good as the button. */
    const over = heard && !heard.woken ? heard : undefined;
    const { wake } = useChuteStore.getState();
    // Whoever is used to saying it also says it where it is not needed.
    const command = (text: string) => (useChuteStore.getState().settings.wakeWord && wake.phrase ? afterWake(text, wake.phrase) : undefined);
    const bare = (text: string) => command(text) ?? text;
    const putAway = heard?.woken ? bringUp() : undefined;
    setInTurn(true);
    const { settings: cfg, setVoice, setListeningVoice, members, byHand } = useChuteStore.getState();
    // Taken for the user twice already: Chute talks on, and nothing shows, until it is sure.
    let waiting = Boolean(over?.recognition) && pausesRef.current >= FALSE_PAUSES;
    const languageOf = (who?: string) => speechOf(cfg, members, who).voiceLanguage;
    // Most often the same person goes on.
    const expected = lastRef.current?.who ?? byHand ?? OWNER;
    const live = cfg.voiceLiveTranscript ?? true;
    const caption = (text: string | null, subtitle?: string) => {
      if (live && cfg.liveCaptionsEnabled) void window.chute?.setCaption(text, subtitle, 'user');
    };

    // Talked over, Chute only pauses until it is sure that it was not its own voice.
    if (!over) stopSpeechPlayback();
    const mine = (text: string) => Boolean(over) && isOwnVoice(text, speechText());
    const show = () => {
      waiting = false;
      holdSpeech();
      setVoice({ voiceTranscript: { text: '', final: false }, voiceNotice: null, voiceLevel: 0, doubt: null, otherVoice: false });
      setListeningVoice(true);
    };
    if (!waiting) show();
    // Nobody needs to hear that Chute listens while they are talking to it.
    if (cfg.voiceChimesEnabled && !over) playVoiceChime('listen');

    const result = await recorder.recordAndTranscribe({
      mic: cfg,
      engine: cfg.voiceSttEngine ?? 'auto',
      recognition: heard ? undefined : recognition(),
      language: languageOf(expected) ?? 'en-US',
      languageOf,
      bare,
      hint: SPEECH_HINT,
      canStop: () => Boolean(over) || isBusy(useChuteStore.getState().status),
      onSure: () => waiting && show(),
      silenceMs: cfg.voiceSilenceMs ?? 1300,
      vadThreshold: voiceFloor(cfg.voiceVadSensitivity),
      live,
      heard,
      onLevel: (rms) => !waiting && setVoice({ voiceLevel: Math.min(1, rms * 8) }),
      onPartial: (text) => {
        if (mine(text) || waiting) return;
        setVoice({ voiceTranscript: { text: bare(text), final: false } });
        caption(bare(text), 'Listening');
      },
      onStopped: () => setListeningVoice(false),
      onWait: (ms) => !waiting && setVoice({ voiceNotice: `The speech engine is full for a moment. Chute tries again in ${Math.ceil(ms / 1000)} seconds.` }),
    }).catch((err: unknown): VoiceCaptureResult => ({ outcome: 'failed', text: '', error: err instanceof Error ? err.message : String(err) }));
    recorderRef.current = null;
    const wasMe = over && (result.outcome === 'silent' || (result.outcome === 'spoken' && !result.wentOn && mine(result.text)) || (result.outcome === 'doubt' && mine(result.text)));
    const other = result.outcome === 'other';
    if (other || result.others) othersRef.current = Date.now();
    if (other && over) pausesRef.current++;
    if (result.sure && result.who) lastRef.current = { who: result.who, at: Date.now() };
    if (wasMe) ownVoiceRef.current.wasMe(over.echo);
    // Somebody Chute does not listen to: it goes on where it was.
    else if (over && !other && result.outcome !== 'failed') {
      // Stopped by the user, so it is no end after which Chute listens again.
      wasSpeakingRef.current = false;
      stopSpeechPlayback();
    }
    setListeningVoice(false);
    setInTurn(false);
    releaseSpeech();
    setVoice({ voiceLevel: 0 });

    if (heard?.woken && result.text && command(result.text) === undefined) {
      // It sounded like the waking words and was not. In doubt about the voice as well, it was hardly the user.
      const offered = result.outcome === 'spoken' ? result.text : null;
      setVoice({ voiceTranscript: null, offered });
      putAway?.(offered !== null);
      caption(null);
      return;
    }
    const named = Boolean(result.text) && command(result.text) !== undefined;
    if (result.text) {
      result.text = cleanTranscript(bare(result.text));
      // Only the waking words.
      if (!result.text) result.outcome = 'silent';
    }
    putAway?.(['spoken', 'doubt', 'failed'].includes(result.outcome));

    if (other) {
      setVoice({ voiceTranscript: null, otherVoice: true });
      setTimeout(() => useChuteStore.getState().setVoice({ otherVoice: false }), OTHER_SHOWN_MS);
      caption(null);
      return;
    }
    // Not sure enough to interrupt for, so not to ask about either.
    if (result.outcome === 'doubt' && waiting) return;
    if (result.outcome === 'doubt' && !wasMe) {
      setVoice({
        voiceTranscript: null,
        doubt: { text: result.text, who: result.who ?? (cfg.voiceListenTo === 'everyone' ? OWNER : (cfg.voiceListenTo[0] ?? OWNER)), until: Date.now() + DOUBT_MS, teach: result.teach },
        ...(result.broken && { voiceNotice: 'Chute cannot tell voices apart right now, so it asks.' }),
      });
      caption(null);
      return;
    }
    if (result.outcome !== 'spoken' || wasMe) {
      setVoice({
        voiceTranscript: null,
        voiceNotice: result.outcome === 'failed' ? (result.error ?? 'Voice input failed.') : null,
      });
      caption(null);
      return;
    }
    const words = { text: result.text, final: true };
    setVoice({ voiceTranscript: words, voiceNotice: result.unfiltered ? 'The microphone filter could not start, so Chute hears you without it.' : (result.instead && !toldRef.current.has(result.instead) ? result.instead : null) });
    if (result.instead) toldRef.current.add(result.instead);
    // With more people it matters who Chute thinks it was.
    const name = result.who && members.length > 1 ? (result.who === UNKNOWN ? 'Somebody' : nameOf(members, result.who)) : 'You';
    caption(result.text, `${name[0].toUpperCase()}${name.slice(1)} said`);
    setTimeout(() => {
      if (useChuteStore.getState().voiceTranscript === words) setVoice({ voiceTranscript: null });
    }, 6000);
    await deliver(result.text, result.who, named);
  }, [deliver, recognition]);

  const woke = useCallback((heard: Heard) => void listen({ ...heard, recognition: recognition() }), [listen, recognition]);
  // Talked over, the other monitor has the microphone.
  useWakeWord({ free: !isListeningVoice && !inTurn && following !== 'microphone' && !(isSpeaking && settings.voiceBargeIn && !following), woke });

  /** The button "That was me", or its opposite. */
  const doubt = useChuteStore((s) => s.doubt);
  useEffect(() => {
    if (!doubt) return undefined;
    const gone = () => useChuteStore.getState().doubt === doubt && useChuteStore.getState().setVoice({ doubt: null });
    if (doubt.answer === undefined) {
      const timer = setTimeout(gone, Math.max(0, doubt.until - Date.now()));
      return () => clearTimeout(timer);
    }
    gone();
    if (!doubt.answer) return undefined;
    lastRef.current = { who: doubt.who, at: Date.now() };
    if (doubt.teach) void window.chute?.voices({ do: 'agreed', turn: doubt.teach }).catch(() => undefined);
    void deliver(doubt.text, doubt.who);
    return undefined;
  }, [doubt, deliver]);

  // What Chute itself sounds like, for when its voice comes back from the loudspeaker.
  const active = useChuteStore((s) => recognizes(s.voices));
  useEffect(() => {
    onOwnVoice(active ? (voice, samples) => void window.chute?.voices?.({ do: 'own', voice, samples }).catch(() => undefined) : undefined);
    return () => onOwnVoice(undefined);
  }, [active]);

  // Every answer starts with a clean slate.
  useEffect(() => {
    if (isSpeaking) pausesRef.current = 0;
  }, [isSpeaking]);

  const toggleVoice = useCallback(() => {
    if (following === 'microphone') return stopFollowing();
    // A second press means "I am done talking", not "forget it"; Esc does that.
    if (recorderRef.current) recorderRef.current.stop();
    else void listen();
  }, [listen, following]);

  const cancelVoice = useCallback(() => recorderRef.current?.cancel(), []);

  // Talking over Chute's voice interrupts the voice. During silent work the microphone stays closed: any
  // noise in the room used to abort the run there.
  useEffect(() => {
    if (!settings.voiceBargeIn || !isSpeaking || isListeningVoice || inTurn || following) return undefined;
    const monitor = new VoiceBargeInMonitor();
    monitorRef.current = monitor;
    void monitor.start({
      recognition: recognition(),
      mic: useChuteStore.getState().settings,
      floor: voiceFloor(settings.voiceVadSensitivity),
      own: ownVoiceRef.current,
      playing: playingLevel,
      onBargeIn: (heard) => void listen(heard),
    });
    return () => monitor.stop();
  }, [settings.voiceBargeIn, settings.voiceVadSensitivity, isSpeaking, isListeningVoice, inTurn, following, listen, recognition]);

  // Hands-free conversation: listen again once Chute has finished its answer or spoken a question.
  useEffect(() => {
    const finished = wasSpeakingRef.current && !isSpeaking;
    wasSpeakingRef.current = isSpeaking;
    const askingOpenQuestion = Boolean(pendingQuestion && !pendingQuestion.signIn);
    if (!finished || !settings.voiceConversationMode || following) return undefined;
    if (pendingQuestion?.signIn) return undefined;
    if (!askingOpenQuestion && isBusy(status)) return undefined;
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
