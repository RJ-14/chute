import React, { useEffect, useRef, useState } from 'react';
import { allFilters, chooseFilter, filterFor, FilterShape, MicFilter, OwnFilter, startOf } from '../../shared/micFilters';
import { microphoneName, openMicrophone, Microphone } from '../audio/microphone';
import { audioType } from '../audio/voicePipeline';
import { useChuteStore } from '../store/useChuteStore';
import { Phrase, Sentence } from './Sentence';

/** The microphone in use, also when another one is plugged in. */
function useMicrophoneName(): string | undefined {
  const [name, setName] = useState<string>();
  useEffect(() => {
    let here = true;
    const look = () => void microphoneName().then((n) => here && setName(n));
    look();
    navigator.mediaDevices?.addEventListener?.('devicechange', look);
    return () => {
      here = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', look);
    };
  }, []);
  return name;
}

export function useMicFilter() {
  const { settings, updateSettings } = useChuteStore();
  const microphone = useMicrophoneName();
  const filter = filterFor(settings, microphone);
  const choose = (id: string) => void updateSettings(chooseFilter(settings, id, microphone));
  const phrase: Phrase = {
    name: 'Microphone filter', label: filter.name, value: filter.id,
    choices: allFilters(settings).map((f) => ({ value: f.id, label: f.name, note: f.note })),
    onChange: choose,
  };
  return { settings, updateSettings, microphone, filter, choose, phrase };
}

const SLIDERS: Array<{ key: Exclude<keyof FilterShape, 'echo'>; name: string; low: string; high: string; min: number; max: number; step: number }> = [
  { key: 'background', name: 'Background between words', low: 'Stays', high: 'Turned down', min: 0, max: 1, step: 0.05 },
  { key: 'noise', name: 'Noise removal', low: 'Off', high: 'Strong', min: 0, max: 1, step: 0.05 },
  { key: 'rumble', name: 'Low rumble', low: 'Stays', high: 'Taken out', min: 0, max: 200, step: 10 },
  { key: 'clarity', name: 'Sharpness', low: 'As it is', high: 'Clearer words', min: 0, max: 1, step: 0.05 },
  { key: 'hiss', name: 'Hissing s', low: 'As it is', high: 'Softer', min: 0, max: 1, step: 0.05 },
  { key: 'evenness', name: 'Soft and loud', low: 'Differ', high: 'Even', min: 0, max: 1, step: 0.05 },
  { key: 'volume', name: 'Volume', low: 'Softer', high: 'Louder', min: -6, max: 18, step: 1 },
];

const Mixer: React.FC<{ filter: OwnFilter; onChange: (f: OwnFilter) => void; onRemove: () => void }> = ({ filter, onChange, onRemove }) => {
  const set = (part: Partial<FilterShape>) => onChange({ ...filter, shape: { ...filter.shape, ...part } });
  return (
    <div className="max-w-xl space-y-3">
      <label className="block space-y-1">
        <span className="text-[13px] text-slate-400">Name</span>
        <input type="text" className="field w-full" maxLength={40} value={filter.name} onChange={(e) => onChange({ ...filter, name: e.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3">
        {SLIDERS.map(({ key, name, low, high, ...range }) => (
          <label key={key} className="block">
            <span className="text-[13px] text-slate-300">{name}</span>
            <input type="range" aria-label={name} className="w-full" {...range} value={filter.shape[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} />
            <span aria-hidden="true" className="flex justify-between text-xs text-slate-400"><span>{low}</span><span>{high}</span></span>
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-[15px]">
        <input type="checkbox" checked={filter.shape.echo} onChange={(e) => set({ echo: e.target.checked })} />
        Take out what the loudspeaker plays
      </label>
      <button type="button" className="btn-quiet" onClick={onRemove}>Remove this filter</button>
    </div>
  );
};

const SECONDS = 5;

function record(mic: Microphone): () => Promise<string> {
  const recorder = new MediaRecorder(mic.stream, { mimeType: audioType() });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => void chunks.push(e.data);
  recorder.start();
  return () =>
    new Promise((done) => {
      recorder.onstop = () => done(URL.createObjectURL(new Blob(chunks, { type: audioType() })));
      recorder.stop();
    });
}

/** The same words twice, side by side. Only kept while this page is open. */
const Difference: React.FC<{ filter: MicFilter }> = ({ filter }) => {
  const [left, setLeft] = useState(0);
  const [heard, setHeard] = useState<{ without: string; with: string; name: string }>();
  const [problem, setProblem] = useState<string>();
  const here = useRef(true);
  const urls = useRef<string[]>([]);
  const mics = useRef<Microphone[]>([]);
  const forget = () => urls.current.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const close = () => mics.current.splice(0).forEach((m) => m.close());
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      close();
      forget();
    };
  }, []);

  const listen = async () => {
    setHeard(undefined);
    setProblem(undefined);
    forget();
    setLeft(SECONDS);
    const { settings } = useChuteStore.getState();
    try {
      for (const id of ['none', filter.id]) {
        const mic = await openMicrophone(settings, allFilters(settings).find((f) => f.id === id));
        mics.current.push(mic);
        if (!here.current) return close();
        if (mic.failed) setProblem('This filter could not start here. Chute uses Standard instead.');
      }
      const stops = mics.current.map(record);
      for (let s = SECONDS; s > 0; s--) {
        setLeft(s);
        await new Promise((r) => setTimeout(r, 1000));
        if (!here.current) return;
      }
      const [without, filtered] = await Promise.all(stops.map((stop) => stop()));
      urls.current.push(without, filtered);
      if (here.current) setHeard({ without, with: filtered, name: filter.name });
      else forget();
    } catch {
      if (here.current) setProblem('Chute could not record. Check that it may use the microphone.');
    } finally {
      close();
      if (here.current) setLeft(0);
    }
  };

  return (
    <div className="space-y-3">
      <button type="button" className="btn" disabled={left > 0} onClick={() => void listen()}>
        {left > 0 ? `Say something, ${left} s` : 'Hear the difference'}
      </button>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      {heard && (
        <div className="grid max-w-xl grid-cols-2 gap-4">
          {([['Bare microphone', heard.without], [heard.name, heard.with]] as const).map(([name, src], i) => (
            <div key={i} className="space-y-1">
              <p className="text-[13px] text-slate-400">{name}</p>
              <audio controls src={src} aria-label={name} className="w-full" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const LIMITS: Record<string, string> = {
  none: 'Chute then also hears its own voice from the loudspeaker. Interrupting it by talking works best with headphones.',
  close: 'It goes by loudness: a television gets softer, but it cannot tell those voices from yours.',
};

export const MicFilterPanel: React.FC = () => {
  const { settings, updateSettings, microphone, filter, phrase } = useMicFilter();
  const mine = settings.ownFilters.find((f) => f.id === filter.id);

  const copy = () => {
    const taken = settings.ownFilters.map((f) => f.name);
    let name = 'My own';
    for (let i = 2; taken.includes(name); i++) name = `My own ${i}`;
    const made: OwnFilter = { id: `own-${crypto.randomUUID()}`, name, shape: startOf(filter) };
    void updateSettings({ ownFilters: [...settings.ownFilters, made], ...chooseFilter(settings, made.id, microphone) });
  };
  const remove = (id: string) =>
    void updateSettings({
      ownFilters: settings.ownFilters.filter((f) => f.id !== id),
      micFilters: Object.fromEntries(Object.entries(settings.micFilters).filter(([, f]) => f !== id)),
      ...(settings.micFilter === id && { micFilter: 'standard' }),
    });

  return (
    <div className="space-y-5 p-1">
      <div>
        <Sentence parts={['Chute hears you through ', phrase, '.']} />
        <p className="text-[13px] text-slate-400">
          {!mine && filter.note} {LIMITS[filter.id]} {microphone ? `This is for ${microphone}. Another microphone can have another filter.` : 'This is for every microphone without a choice of its own.'}
        </p>
      </div>
      <Difference key={filter.id} filter={filter} />
      {mine && <Mixer filter={mine} onChange={(f) => void updateSettings({ ownFilters: settings.ownFilters.map((o) => (o.id === f.id ? f : o)) })} onRemove={() => remove(mine.id)} />}
      <button type="button" className="btn-quiet" onClick={copy}>{mine ? 'Copy this filter' : 'Make my own from this one'}</button>
    </div>
  );
};
