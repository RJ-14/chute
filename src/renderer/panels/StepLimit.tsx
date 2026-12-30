import React, { useState } from 'react';

const STEPS = [6, 12, 16, 20];
export const stepsWords = (n: number): string => (n === 0 ? 'goes on without a limit' : `${n} steps`);

/** All of it has to be ticked before the limit can go. */
const CONSEQUENCES = [
  'It goes on until the task is done or I stop it, also when I walk away.',
  'Every step uses my AI credit, and nothing stops a task that goes in circles.',
  'I can stop it at any time with Esc or by saying “Chute, stop”.',
];

const NoLimitPage: React.FC<{ onYes: () => void; onDone: () => void }> = ({ onYes, onDone }) => {
  const [ticked, setTicked] = useState<boolean[]>(CONSEQUENCES.map(() => false));
  return (
    <div role="group" aria-label="Without a limit" className="space-y-3 rounded-2xl bg-slate-800/60 p-4">
      <p className="text-[15px]">Without a limit Chute can work on one task for hours. Tick what you know:</p>
      {CONSEQUENCES.map((text, i) => (
        <label key={text} className="flex items-start gap-2 text-[13px] leading-relaxed text-slate-300">
          <input type="checkbox" className="mt-1" autoFocus={i === 0} checked={ticked[i]} onChange={(e) => setTicked(ticked.map((t, j) => (j === i ? e.target.checked : t)))} />
          {text}
        </label>
      ))}
      <p className="text-[13px] leading-relaxed text-slate-400">
        Chute still asks you what it asks now. Automations, other programs and other people keep a limit of 20 steps.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={!ticked.every(Boolean)} onClick={onYes}>
          Take the limit away
        </button>
        <button type="button" className="btn-quiet" onClick={onDone}>
          Not now
        </button>
      </div>
    </div>
  );
};

export const StepsChoices: React.FC<{ steps: number; onPick: (steps: number) => void; onDone: () => void }> = ({ steps, onPick, onDone }) => {
  const [asking, setAsking] = useState(false);
  const pick = (n: number) => {
    if (n !== steps) onPick(n);
    onDone();
  };
  if (asking) return <NoLimitPage onYes={() => pick(0)} onDone={onDone} />;
  const all = [...new Set([...STEPS, ...(steps ? [steps] : [])])].sort((a, b) => a - b);
  return (
    <div role="radiogroup" aria-label="Most steps" className="flex flex-wrap gap-2">
      {[...all, 0].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={n === steps}
          tabIndex={n === steps ? 0 : -1}
          className="choice max-w-64"
          onClick={() => (n === 0 && steps !== 0 ? setAsking(true) : pick(n))}
        >
          <span>{n ? `${n} steps` : 'No limit'}</span>
          {!n && <span className="text-[13px] leading-snug text-slate-400">For long tasks and games. You tick a few boxes first.</span>}
        </button>
      ))}
    </div>
  );
};
