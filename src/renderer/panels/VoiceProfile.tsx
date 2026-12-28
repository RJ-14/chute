import React, { useEffect, useRef, useState } from 'react';
import { Member, OWNER } from '../../shared/people';
import { languageName, sentencesFor } from '../../shared/sentences';
import { KnownVoice, Sample, SITUATION_SENTENCES, SITUATIONS, Trouble, TROUBLE, VoiceReply, VoiceRequest } from '../../shared/voice';
import { NOT, SURE } from '../../shared/voiceTurn';
import { Microphone, openMicrophone } from '../audio/microphone';
import { Reading } from '../audio/reading';
import { Recognition } from '../audio/recognizer';
import { stopSpeechPlayback } from '../audio/ttsPlayer';
import { useChuteStore } from '../store/useChuteStore';
import { day } from './facts';
import { useListenChoices } from './listening';
import { Sure } from './Sure';

async function voices(request: VoiceRequest): Promise<Extract<VoiceReply, { ok: true }>> {
  const reply = await window.chute!.voices(request);
  if (!reply.ok) throw new Error(reply.error);
  if (reply.state) useChuteStore.getState().applyVoices(reply.state);
  return reply;
}
const sorry = (err: unknown): string =>
  err instanceof DOMException && err.name === 'NotAllowedError' ? 'Chute may not use the microphone. Allow it in your system settings.' : err instanceof Error ? err.message : 'That did not work.';

const Bar: React.FC<{ value: number; label: string }> = ({ value, label }) => (
  <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} className="h-2 max-w-xl overflow-hidden rounded-full bg-slate-800">
    <div className="h-full rounded-full bg-sky-300 transition-[width] duration-150" style={{ width: `${Math.round(value * 100)}%` }} />
  </div>
);

/** Talking freely, while Chute says how sure it is. */
export const Meter: React.FC<{ member: Member }> = ({ member }) => {
  const [seen, setSeen] = useState<number>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let here = true;
    let mic: Microphone | undefined;
    const recognition = new Recognition({ listenTo: [member.id] });
    void openMicrophone(useChuteStore.getState().settings).then(
      (opened) => {
        mic = opened;
        if (here) void recognition.open(opened, true);
        else opened.close();
      },
      (err: unknown) => here && setProblem(sorry(err)),
    );
    const timer = setInterval(() => {
      if (recognition.broken) setProblem('Chute cannot tell voices apart right now.');
      setSeen(recognition.turn.latest(member.id));
    }, 200);
    return () => {
      here = false;
      clearInterval(timer);
      recognition.close();
      mic?.close();
    };
  }, [member.id]);
  const name = member.id === OWNER ? 'you' : member.name;
  return (
    <div className="space-y-2">
      <p role="status" className="text-[17px]">
        {seen === undefined ? 'Say anything' : seen >= SURE ? `This is ${name}` : seen >= NOT ? `This may be ${name}` : 'This is somebody else'}
      </p>
      <Bar value={Math.max(0, Math.min(1, (seen ?? 0) / 0.75))} label="How sure Chute is" />
      <p className="text-[13px] text-slate-400">Turn on a television or let somebody else talk, and see the difference.</p>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
    </div>
  );
};

const languageOf = (member: Member, fallback: string): string => (member.id === OWNER ? undefined : member.language) ?? fallback;

/** Six sentences, or two for a situation. Each is judged at once, and read again when it is no good. */
const Read: React.FC<{ member: Member; about?: string; onDone: () => void; onStop: () => void }> = ({ member, about, onDone, onStop }) => {
  const language = languageOf(member, useChuteStore((s) => s.settings.voiceLanguage));
  // Other ones for each situation, so that it is the voice that is the same and not the words.
  const [sentences] = useState(() => {
    const all = sentencesFor(language);
    const from = SITUATIONS.findIndex((s) => s.id === about) * SITUATION_SENTENCES;
    return about === undefined ? all : Array.from({ length: SITUATION_SENTENCES }, (_, i) => all[(from + i) % all.length]);
  });
  const [at, setAt] = useState(0);
  const [level, setLevel] = useState(0);
  const [trouble, setTrouble] = useState<Trouble>();
  const [busy, setBusy] = useState<'listening' | 'judging' | 'saving'>('listening');
  const [problem, setProblem] = useState<string>();
  const reading = useRef<Reading | undefined>(undefined);

  useEffect(() => {
    let here = true;
    stopSpeechPlayback();
    const r = new Reading(useChuteStore.getState().settings, (l) => here && setLevel(l));
    reading.current = r;
    void (async () => {
      await r.open();
      const good: Sample[] = [];
      while (here && good.length < sentences.length) {
        setBusy('listening');
        const sample = await r.sentence();
        if (!sample || !here) return;
        setBusy('judging');
        const { trouble: found } = await voices({ do: 'examine', sample, earlier: good.slice(-2), ...(about !== undefined && { adding: member.id }) });
        if (!here) return;
        setTrouble(found);
        if (found) continue;
        good.push(sample);
        setAt(Math.min(good.length, sentences.length - 1));
      }
      if (!here) return;
      setBusy('saving');
      r.close();
      await voices(about === undefined ? { do: 'save', member: member.id, samples: good } : { do: 'addSample', member: member.id, about, samples: good });
      if (here) onDone();
    })().catch((err: unknown) => here && setProblem(sorry(err)));
    return () => {
      here = false;
      r.close();
    };
    // Once for each time this page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-slate-400">{`${about === undefined ? 'Read this aloud, as you normally talk.' : `Read this aloud ${SITUATIONS.find((s) => s.id === about)!.title.toLowerCase()}.`} Sentence ${at + 1} of ${sentences.length}.`}</p>
      <p className="max-w-xl text-[19px] leading-relaxed" lang={language}>{sentences[at]}</p>
      <Bar value={busy === 'listening' ? level : 0} label="How loud it is" />
      <p role="status" className={`text-[15px] ${trouble && busy === 'listening' ? 'text-amber-300' : 'text-slate-300'}`}>
        {busy === 'saving' ? 'Learning your voice' : busy === 'judging' ? 'One moment' : trouble ? `${TROUBLE[trouble]} Read it once more.` : 'Chute listens until you are done.'}
      </p>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      <div className="flex gap-1">
        {busy === 'listening' && !problem && <button type="button" className="btn" onClick={() => reading.current?.enough()}>I have read it</button>}
        <button type="button" className="btn-quiet" onClick={onStop}>Stop</button>
      </div>
    </div>
  );
};

/** From nothing to a voice Chute knows. Nothing is recorded before the person has agreed. */
const Make: React.FC<{ member: Member; onEnd: () => void }> = ({ member, onEnd }) => {
  const { settings, voices: state, updateSettings } = useChuteStore();
  const again = member.id in state.profiles;
  const [step, setStep] = useState<'agree' | 'read' | 'try'>('agree');
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const choices = useListenChoices(member.id);
  const own = member.id === OWNER;
  const language = languageOf(member, settings.voiceLanguage);

  if (step === 'read') return <Read member={member} onDone={() => setStep('try')} onStop={onEnd} />;
  if (step === 'try') {
    return (
      <div className="space-y-5">
        <Meter member={member} />
        <div className="space-y-2">
          <p className="text-[15px]">Whom should Chute listen to from now on?</p>
          <div className="flex flex-wrap gap-2">
            {choices.map((c, i) => (
              <button key={c.label} type="button" className={i === 0 ? 'btn-primary' : 'btn'} onClick={() => void updateSettings({ voiceRecognition: true, voiceListenTo: c.listenTo }).then(onEnd)}>
                {c.label[0].toUpperCase() + c.label.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="max-w-xl space-y-4">
      <p className="text-[15px] leading-relaxed">
        {`${own ? 'You read' : `${member.name} reads`} six sentences in ${languageName(language)}, half a minute in all. Chute keeps them, and what it learns from them, encrypted on this computer. Nothing of it is sent anywhere, and you can remove it at any moment.`}
      </p>
      {again && <p className="text-[15px] text-slate-300">This starts over: added samples and what was learned from talking go.</p>}
      {state.model !== 'ready' && <p className="text-[13px] text-slate-400">Before the first time Chute downloads what it needs for this, 30 MB. After that it works without internet.</p>}
      <p className="text-[13px] text-slate-400">Somebody can play a recording of a voice. So a voice that Chute knows opens no vault, and gives nobody more rights than without it.</p>
      <label className="flex items-start gap-3 text-[15px]">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {own ? 'This is my own voice, and I agree.' : `${member.name} is here and agrees.`}
      </label>
      {state.model === 'getting' && <Bar value={(state.percent ?? 0) / 100} label="Download" />}
      {(problem ?? state.problem) && <p role="alert" className="text-[13px] text-amber-300">{problem ?? state.problem}</p>}
      <div className="flex gap-1">
        <button
          type="button"
          className="btn-primary"
          disabled={!agreed || busy || !state.canKeep}
          onClick={() => {
            setBusy(true);
            setProblem(undefined);
            void voices({ do: 'getModel' }).then(() => setStep('read'), (err: unknown) => setProblem(sorry(err))).finally(() => setBusy(false));
          }}
        >
          {busy ? `Downloading ${state.percent ?? 0}%` : 'Start reading'}
        </button>
        <button type="button" className="btn-quiet" onClick={onEnd}>Not now</button>
      </div>
      {!state.canKeep && <p className="text-[13px] text-amber-300">This system does not encrypt what programs keep, so Chute keeps no voices here.</p>}
    </div>
  );
};

const times = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** In a list: how well it is known. */
export function voiceNote(v?: KnownVoice): string {
  if (!v) return 'Chute does not know it yet';
  const more = [v.samples?.length && times(v.samples.length, 'sample', 'samples'), v.learned && times(v.learned, 'moment learned', 'moments learned')].filter(Boolean);
  return [`Chute knows it`, ...more].join(', ');
}

/** Another situation in which the voice sounds different. */
const AddSample: React.FC<{ member: Member; known: KnownVoice; onEnd: () => void }> = ({ member, known, onEnd }) => {
  const [about, setAbout] = useState<string>();
  const [reading, setReading] = useState(false);
  const chosen = SITUATIONS.find((s) => s.id === about);
  if (chosen && reading) return <Read member={member} about={chosen.id} onDone={onEnd} onStop={onEnd} />;
  return (
    <div className="max-w-xl space-y-4">
      <p className="text-[15px]">When does Chute not recognize {member.id === OWNER ? 'you' : member.name}? Two sentences like that help.</p>
      <div role="radiogroup" aria-label="Situation" className="flex flex-wrap gap-2">
        {SITUATIONS.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={s.id === about} className="choice" onClick={() => setAbout(s.id)}>
            <span>{s.title}</span>
            {known.samples?.includes(s.id) && <span className="text-[13px] text-slate-400">Added; this replaces it</span>}
          </button>
        ))}
      </div>
      {chosen && <p className="text-[13px] text-slate-400">{chosen.hint}</p>}
      <div className="flex gap-1">
        <button type="button" className="btn-primary" disabled={!chosen} onClick={() => setReading(true)}>Start reading</button>
        <button type="button" className="btn-quiet" onClick={onEnd}>Not now</button>
      </div>
    </div>
  );
};

export const VoiceProfile: React.FC<{ member: Member }> = ({ member }) => {
  const { voices: state, settings } = useChuteStore();
  const [doing, setDoing] = useState<'making' | 'trying' | 'adding'>();
  const [problem, setProblem] = useState<string>();
  const known = state.profiles[member.id];
  if (doing === 'making') return <Make member={member} onEnd={() => setDoing(undefined)} />;
  if (!known) return <Empty member={member} onStart={() => setDoing('making')} />;
  if (doing === 'adding') return <AddSample member={member} known={known} onEnd={() => setDoing(undefined)} />;
  const request = (r: VoiceRequest) => void voices(r).then(() => setProblem(undefined), (err: unknown) => setProblem(sorry(err)));
  const samples = SITUATIONS.filter((s) => known.samples?.includes(s.id)).map((s) => s.title.toLowerCase());
  return (
    <div className="space-y-4">
      <p className="max-w-xl text-[15px] leading-relaxed">
        {`Chute knows this voice${known.madeAt ? `, from ${known.seconds} seconds read aloud on ${day(known.madeAt)}` : ''}.`}
        {samples.length > 0 && ` Also ${samples.join(', ')}.`}
        {known.learned ? ` Since then it learned from ${times(known.learned, 'moment', 'moments')} of talking.` : ''}
        {!settings.voiceRecognition && ' Recognizing voices is off now.'}
      </p>
      {doing === 'trying' && <Meter member={member} />}
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn" onClick={() => setDoing(doing === 'trying' ? undefined : 'trying')}>{doing === 'trying' ? 'Stop trying' : 'Try it'}</button>
        <button type="button" className="btn" onClick={() => setDoing('adding')}>Add a sample</button>
        <button type="button" className="btn-quiet" onClick={() => setDoing('making')}>Read the sentences again</button>
      </div>
      <div className="flex flex-wrap gap-1">
        {Boolean(known.learned) && <button type="button" className="btn-quiet" onClick={() => request({ do: 'forgetLearned', member: member.id })}>Forget what it learned from talking</button>}
        <Sure button="Remove this voice" question="For good." onYes={() => request({ do: 'forget', member: member.id })} />
      </div>
    </div>
  );
};

const Empty: React.FC<{ member: Member; onStart: () => void }> = ({ member, onStart }) => (
  <div className="space-y-3">
    <p className="text-[15px]">{`Chute does not know ${member.id === OWNER ? 'your voice' : `the voice of ${member.name}`} yet.`}</p>
    <button type="button" className="btn" onClick={onStart}>Let Chute learn it</button>
  </div>
);
