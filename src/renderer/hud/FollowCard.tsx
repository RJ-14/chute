import React, { useEffect, useRef, useState } from 'react';
import { Languages, Monitor, Mic, NotebookPen } from 'lucide-react';
import { clock, FollowLine } from '../../shared/follow';
import { LANGUAGES, translationName } from '../../shared/languages';
import { nameOf } from '../../shared/people';
import { useChuteStore } from '../store/useChuteStore';
import { closeFollowing, saveFollowing, setAloud, setLanguage, setMix, startFollowing, stopFollowing } from './following';

const length = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

const Slider: React.FC<{ name: string; value: number; onChange: (to: number) => void }> = ({ name, value, onChange }) => (
  <label className="flex items-center gap-3 text-[13px] text-slate-300">
    <span className="w-24 shrink-0">{name}</span>
    <input type="range" min="0" max="1" step="0.05" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={`Volume of the ${name.toLowerCase()}`} className="min-w-0 flex-1" />
    <span className="w-10 text-right tabular-nums text-slate-400">{`${Math.round(value * 100)}%`}</span>
  </label>
);

const Line: React.FC<{ line: FollowLine; translates: boolean; who?: string }> = ({ line, translates, who }) => (
  <li className="text-[15px] leading-snug">
    <span className="mr-2 text-[12px] tabular-nums text-slate-500">{clock(line.at).slice(0, 5)}</span>
    {who && <span className="mr-1 font-medium text-sky-300">{`${who}:`}</span>}
    {translates && line.translated ? line.translated : line.text}
    {translates && line.translated && line.translated !== line.text && <span className="block text-[13px] text-slate-400">{line.text}</span>}
    {translates && line.translated === null && <span className="block text-[13px] text-amber-300">Not translated</span>}
  </li>
);

/** What Chute writes down or translates, while it does so and afterwards. */
export const FollowCard: React.FC = () => {
  const { follow, settings, members } = useChuteStore();
  const [can, setCan] = useState(false);
  const [now, setNow] = useState(Date.now());
  const list = useRef<HTMLUListElement>(null);
  const on = Boolean(follow && !follow.endedAt);
  useEffect(() => void window.chute?.computerSound?.().then(setCan, () => undefined), []);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  const last = follow?.lines.at(-1);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last?.id, last?.translated]);
  if (!follow) return null;

  const translates = follow.mode === 'translate';
  const computer = follow.source === 'computer';
  const text = follow.lines.map((l) => (translates ? (l.translated ?? l.text) : l.text)).join('\n');
  const title = translates ? `${on ? 'Translating' : 'Translated'} to ${translationName(follow.to)}` : on ? 'Writing down what is said' : 'Written down';
  const other = () => void startFollowing(follow.mode, { to: follow.to, aloud: follow.aloud, source: computer ? 'microphone' : 'computer' });

  return (
    <section aria-label={title} className="chute-card no-drag space-y-3">
      <div className="flex items-center gap-3">
        {translates ? <Languages aria-hidden="true" className="h-5 w-5 shrink-0 text-sky-300" /> : <NotebookPen aria-hidden="true" className="h-5 w-5 shrink-0 text-sky-300" />}
        <div className="min-w-0 flex-1">
          <p className="text-[17px]">{title}</p>
          <p className="text-[13px] text-slate-400">
            {on
              ? `${length(Math.max(0, now - follow.startedAt))}. ${computer ? 'From this computer.' : 'From the microphone.'} It goes to your speech engine${translates ? ' and a model' : ''}.`
              : `${follow.silent ? 'It stopped because nothing was said. ' : ''}${follow.saved ? 'Saved in Documents, in the folder Chute.' : follow.lines.length === 0 ? 'Nothing was said.' : 'Not saved yet.'}`}
          </p>
        </div>
        {on && (
          <button type="button" className="btn" onClick={() => stopFollowing()} title="Or say: Chute, stop">
            Stop
          </button>
        )}
      </div>

      {follow.lines.length > 0 && (
        <ul ref={list} aria-live="polite" className="max-h-56 space-y-2 overflow-y-auto">
          {follow.lines.slice(-200).map((l) => <Line key={l.id} line={l} translates={translates} who={l.who && nameOf(members, l.who)} />)}
        </ul>
      )}
      {on && follow.lines.length === 0 && !follow.problem && (
        <p className="text-[13px] text-slate-400">
          {computer && now - follow.startedAt > 10_000 ? 'Nothing heard yet. Is something playing? The first time macOS asks whether Chute may record the sound of this computer.' : 'The first words come after the first pause.'}
        </p>
      )}
      {follow.problem && <p role="alert" className="text-[13px] text-amber-300">{follow.problem}</p>}

      {on && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {can && (
              <button type="button" className="btn" onClick={other} title={computer ? 'Listen to the room instead' : 'Listen to videos and calls instead'}>
                {computer ? <Mic aria-hidden="true" className="h-4 w-4" /> : <Monitor aria-hidden="true" className="h-4 w-4" />}
                {computer ? 'Use the microphone' : 'Use the sound of this computer'}
              </button>
            )}
            {translates && (
              <>
                <select aria-label="Translate to" value={follow.to} onChange={(e) => setLanguage(e.target.value)} className="field">
                  {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
                <label className="flex cursor-pointer items-center gap-2 text-[14px]">
                  <input type="checkbox" role="switch" className="switch" checked={follow.aloud} onChange={(e) => setAloud(e.target.checked)} />
                  Speak it
                </label>
              </>
            )}
          </div>
          {(computer || follow.aloud) && (
            <div className="space-y-1.5" role="group" aria-label="Volume">
              {computer && <Slider name="Original" value={follow.original} onChange={(to) => setMix('original', to)} />}
              {follow.aloud && <Slider name="Translation" value={settings.mixTranslation} onChange={(to) => setMix('translation', to)} />}
            </div>
          )}
        </div>
      )}
      {!on && (
        <div className="flex justify-end gap-2">
          {follow.lines.length > 0 && (
            <>
              <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(text)}>Copy</button>
              {follow.saved ? (
                <button type="button" className="btn" onClick={() => void window.chute?.openFollow()}>Open</button>
              ) : (
                <button type="button" className="btn" onClick={() => void saveFollowing()}>Save</button>
              )}
            </>
          )}
          <button type="button" className="btn-primary" onClick={closeFollowing}>Done</button>
        </div>
      )}
    </section>
  );
};
