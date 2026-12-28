import React, { useState } from 'react';
import { Member, OWNER } from '../../shared/people';
import { languageName, LANGUAGES } from '../../shared/sentences';
import { recognizes } from '../../shared/voice';
import { useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';
import { factStop, ownOf } from './facts';
import { listenLabel, listeningNote, useListenPhrase } from './listening';
import { usePeople } from './people';
import { Phrase, Sentence } from './Sentence';
import { Sure } from './Sure';
import { VoiceProfile, voiceNote } from './VoiceProfile';

type Store = ReturnType<typeof useChuteStore.getState>;
const SPEEDS: Array<[number, string]> = [[0.8, 'slowly'], [1, 'calmly'], [1.05, 'at a normal pace'], [1.25, 'fast'], [1.5, 'very fast']];
const nearest = (rate: number) => SPEEDS.reduce((a, b) => (Math.abs(b[0] - rate) < Math.abs(a[0] - rate) ? b : a));
const called = (m: Member) => m.name || 'You';

const Identities: React.FC<{ onPick: (identity?: { id: string; label: string }) => void }> = ({ onPick }) => {
  const [list] = usePeople();
  const { vault, openAt } = useChuteStore();
  if (vault.status !== 'open') {
    return (
      <p className="flex items-center gap-2 text-[15px]">
        These are in your vault, which is not open.
        <button type="button" className="btn" onClick={() => openAt('accounts')}>Open Accounts</button>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {list?.map((p) => <button key={p.id} type="button" className="choice" onClick={() => onPick({ id: p.id, label: p.label })}>{p.label}</button>)}
      <button type="button" className="choice" onClick={() => onPick(undefined)}>the identity you choose then</button>
    </div>
  );
};

const Page: React.FC<{ member: Member }> = ({ member: m }) => {
  const s = useChuteStore();
  const { settings, savePerson, updateSettings, byHand } = s;
  const own = m.id === OWNER;
  const [name, setName] = useState(m.name);
  const [problem, setProblem] = useState<string>();
  const save = (part: Partial<Member>) => void savePerson({ id: m.id, ...part }).then(setProblem);

  const language = (own ? undefined : m.language) ?? settings.voiceLanguage;
  const speaks: Phrase = {
    name: 'Language', label: languageName(language), value: language, choices: LANGUAGES,
    onChange: (v) => (own ? void updateSettings({ voiceLanguage: v }) : save({ language: v })),
  };
  const fits = s.ttsVoices.filter((v) => v.provider === settings.ttsProvider && (v.locale.startsWith(language.slice(0, 2)) || /multi/i.test(v.locale)));
  const chosen = s.ttsVoices.find((v) => v.id === m.ttsVoice);
  const voice: Phrase = own
    ? { name: 'Voice', label: s.ttsVoices.find((v) => v.id === settings.ttsVoice)?.name.replace(/\s*\(.*\)$/, '') ?? 'this voice', onOpen: () => s.openAt('thinking', ['voice']) }
    : {
        name: 'Voice', label: chosen?.name.replace(/\s*\(.*\)$/, '') ?? 'the same voice as you', value: m.ttsVoice ?? '',
        choices: [{ value: '', label: 'the same voice as you' }, ...fits.map((v) => ({ value: v.id, label: v.name.replace(/\s*\(.*\)$/, ''), note: v.style }))],
        onChange: (v) => save({ ttsVoice: v || undefined, ttsProvider: v ? settings.ttsProvider : undefined }),
      };
  const rate = nearest((own ? undefined : m.ttsRate) ?? settings.ttsRate);
  const pace: Phrase = {
    name: 'Speed', label: rate[1], value: String(rate[0]), choices: SPEEDS.map(([v, label]) => ({ value: String(v), label })),
    onChange: (v) => (own ? void updateSettings({ ttsRate: Number(v) }) : save({ ttsRate: Number(v) })),
  };
  const identity: Phrase = { name: 'Identity for sites', label: m.identity?.label ?? 'the identity you choose then', body: (close) => <Identities onPick={(i) => (save({ identity: i }), close())} /> };

  return (
    <div className="max-w-xl space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save({ name });
        }}
      >
        <input type="text" aria-label="Name" placeholder={own ? 'Your name' : 'Name'} maxLength={40} autoComplete="off" className="field min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} />
        {name.trim() !== m.name && <button type="submit" className="btn-primary">Save</button>}
      </form>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      <Sentence parts={['Speaks ', speaks, '. Chute answers with ', voice, ', ', pace, '. New accounts are made as ', identity, '.']} />
      {!own && (
        <>
          <p className="text-[13px] leading-relaxed text-slate-400">
            {`${m.name} has memories, a language and a voice apart from yours. Your logins and permissions stay yours: for those Chute asks for a yes on the screen, each time. This is one account on one computer, so whoever sits at it can read here what Chute did and knows.`}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className="btn" onClick={() => void s.choosePerson(byHand === m.id ? null : m.id)}>
              {byHand === m.id ? `Stop typing as ${m.name}` : `Type as ${m.name}`}
            </button>
            <Sure button={`Remove ${m.name}`} question="The voice and memories go too, for good." onYes={() => void s.removePerson(m.id).then((p) => (p ? setProblem(p) : s.setHeight('people', [])))} />
          </div>
          {byHand === m.id && <p className="text-[13px] text-slate-400">{`What is typed now is from ${m.name}, until the screen locks or Chute stops.`}</p>}
        </>
      )}
    </div>
  );
};

const Add: React.FC = () => {
  const { savePerson, setHeight } = useChuteStore();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string>();
  return (
    <form
      className="max-w-xl space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void savePerson({ name }).then((p) => {
          setProblem(p);
          const made = useChuteStore.getState().members.find((m) => m.name === name.trim());
          if (!p && made) setHeight('people', [made.id]);
        });
      }}
    >
      <p className="text-[15px]">Somebody else who talks to Chute gets their own memories, language and voice.</p>
      <div className="flex gap-2">
        <input type="text" aria-label="Name" placeholder="Name" maxLength={40} autoComplete="off" className="field min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={!name.trim()}>Add</button>
      </div>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
    </form>
  );
};

/** Off, it only cuts others out where they talk by themselves. */
const Separating: React.FC = () => {
  const { settings, voices, updateSettings, applyVoices } = useChuteStore();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { separator, percent } = voices;
  const turn = async (on: boolean) => {
    setProblem(undefined);
    setBusy(true);
    try {
      if (on && separator !== 'ready') {
        const reply = await window.chute!.voices({ do: 'getSeparator' });
        if (!reply.ok) return setProblem(reply.error);
        if (reply.state) applyVoices(reply.state);
      }
      await updateSettings({ voiceSeparation: on });
    } finally {
      setBusy(false);
    }
    return undefined;
  };
  return (
    <div className="space-y-1">
      <label className="flex cursor-pointer items-start gap-3 text-[15px]">
        <input type="checkbox" role="switch" className="switch mt-0.5" disabled={separator === 'cannot' || busy} checked={settings.voiceSeparation && separator === 'ready'} onChange={(e) => void turn(e.target.checked)} />
        <span>
          It takes your voice out of others that talk through it
          <span className="block text-[13px] leading-relaxed text-slate-400">
            {separator === 'cannot'
              ? 'This does not run on this computer.'
              : separator === 'getting' || busy
                ? `Downloading ${percent ?? 0}%`
                : `For a television or people talking at the same time as you. ${separator === 'ready' ? 'It only works, and only takes some of the processor, when others are heard.' : 'Chute downloads 78 MB for it once. After that it works without internet.'}`}
          </span>
        </span>
      </label>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
    </div>
  );
};

const Recognizing: React.FC = () => {
  const { settings, voices, members, updateSettings, applyVoices, setHeight } = useChuteStore();
  const listening = useListenPhrase();
  const some = Object.keys(voices.profiles).length > 0;
  return (
    <div className="max-w-xl space-y-4">
      <label className="flex cursor-pointer items-center gap-3 text-[15px]">
        <input type="checkbox" role="switch" className="switch" checked={settings.voiceRecognition} onChange={(e) => void updateSettings({ voiceRecognition: e.target.checked })} />
        Chute recognizes voices
      </label>
      {recognizes(voices) ? (
        <>
          <Sentence parts={['Chute listens to ', listening, '.']} />
          <label className="flex cursor-pointer items-start gap-3 text-[15px]">
            <input type="checkbox" role="switch" className="switch mt-0.5" checked={settings.voiceLearning} onChange={(e) => void updateSettings({ voiceLearning: e.target.checked })} />
            <span>
              It gets to know these voices better while they talk
              <span className="block text-[13px] leading-relaxed text-slate-400">From longer sentences it is sure about. It always compares with what was read aloud, to keep it from drifting to another voice, and it keeps no sound.</span>
            </span>
          </label>
          {settings.voiceListenTo !== 'everyone' && <Separating />}
        </>
      ) : (
        <p className="text-[15px] leading-relaxed text-slate-300">
          {some
            ? 'Now Chute takes everything that is loud enough for you. The voices it learned are kept until you remove them.'
            : 'Then it can follow only you, also with a television on, and knows who else is talking. First it has to learn a voice.'}
        </p>
      )}
      {!some && members.length > 0 && <button type="button" className="btn" onClick={() => setHeight('people', [OWNER, 'voice'])}>Let Chute learn your voice</button>}
      {voices.problem && <p role="alert" className="text-[13px] text-amber-300">{voices.problem}</p>}
      <p className="text-[13px] leading-relaxed text-slate-400">
        All of this happens on this computer. Speech that is clearly from somebody Chute does not listen to is sent nowhere. A sound too short to tell, or in doubt, does go to your speech engine: it could be you, or somebody saying “stop”.
      </p>
      {(some || voices.model !== 'none') && (
        <Sure
          button="Remove all voices"
          question="Also what was downloaded for it, for good."
          onYes={() => void window.chute?.voices({ do: 'removeAll' }).then((r) => r.ok && r.state && applyVoices(r.state))}
        />
      )}
    </div>
  );
};

export function memberStops(s: Store): Stop[] {
  return [
    ...s.members.map((m): Stop => {
      const facts = ownOf(s.memories, m.id);
      return {
        id: m.id,
        title: called(m),
        note: m.id === OWNER ? 'The owner: logins, permissions and settings are yours' : m.id in s.voices.profiles ? 'Chute knows this voice' : 'No voice yet',
        words: 'person language name persoon taal',
        body: <Page key={`${m.id} ${m.name}`} member={m} />,
        items: [
          { id: 'voice', title: 'Voice', note: voiceNote(s.voices.profiles[m.id]), words: 'profile learn train improve sample stem', body: <VoiceProfile key={m.id} member={m} /> },
          m.id === OWNER
            ? { id: 'facts', title: 'Remembers', note: 'In “What Chute knows”', onOpen: () => s.openAt('known', []) }
            : { id: 'facts', title: 'Remembers', note: facts.length === 1 ? '1 thing' : `${facts.length} things`, body: facts.length === 0 ? <p className="text-[15px]">{`Nothing yet. ${m.name} can say “remember that…”.`}</p> : undefined, items: facts.map(factStop) },
        ],
      };
    }),
    { id: 'add', title: 'Add somebody', words: 'new person toevoegen', body: <Add key={s.members.length} /> },
    { id: 'voices', title: 'Recognizing voices', note: listeningNote(s.voices), words: 'voice recognition listen only me everyone television stemherkenning luisteren', body: <Recognizing /> },
  ];
}

export const peopleNote = (s: Pick<Store, 'members' | 'voices' | 'settings'>): string => {
  const who = s.members.length > 1 ? s.members.map(called).join(', ') : 'Only you';
  return recognizes(s.voices) ? `${who}. Listens to ${listenLabel(s.settings.voiceListenTo, s.members)}` : who;
};
