import React, { useState } from 'react';
import { AutomationRun, AutomationView, JournalEntry, momentText } from '../../shared/automation';
import { AutomationSentence, nextText } from '../hud/AutomationSentence';
import { useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';

type Store = ReturnType<typeof useChuteStore.getState>;

const ENDED: Record<AutomationRun['state'], string> = { waiting: 'Waiting', running: 'Busy', done: 'Done', failed: 'It did not work', skipped: 'Skipped', 'needs-you': 'Needed you' };

const Detail: React.FC<{ automation: AutomationView }> = ({ automation: a }) => {
  const { changeAutomation, automationAction } = useChuteStore();
  const [problem, setProblem] = useState<string>();
  const over = a.state === 'done';
  return (
    <div className="space-y-3">
      {over ? <p className="sentence">{a.sentence}</p> : <AutomationSentence draft={a} onChange={(d) => void changeAutomation(a.id, d).then(setProblem)} />}
      <p className="text-[13px] text-slate-400">{a.state === 'paused' ? (a.reason ?? 'Paused.') : over ? 'This is over.' : a.nextAt ? `Next: ${nextText(a.nextAt)}.` : 'Waiting for it to happen.'}</p>
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn" onClick={() => void automationAction(a.id, 'run')}>
          Run now
        </button>
        {!over && (
          <button type="button" className="btn-quiet" onClick={() => void automationAction(a.id, a.state === 'on' ? 'paused' : 'on')}>
            {a.state === 'on' ? 'Pause' : 'Switch on'}
          </button>
        )}
        <button type="button" className="btn-quiet" onClick={() => void automationAction(a.id, 'remove')}>
          Remove
        </button>
      </div>
    </div>
  );
};

const past = (r: AutomationRun): Stop => ({
  id: r.id,
  title: momentText(r.startedAt, new Date()),
  note: r.note ?? ENDED[r.state],
  problem: r.state === 'failed' || r.state === 'needs-you',
  body: (
    <div className="space-y-2 text-[15px]">
      <p>{`${ENDED[r.state]}.${r.note && r.note !== ENDED[r.state] ? ` ${r.note}` : ''}`}</p>
      <p className="text-[13px] text-slate-400">{`Set off by: ${r.trigger}`}</p>
      {r.results.length > 0 && (
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {r.results.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ol>
      )}
    </div>
  ),
});

export function automationStops(s: Store): Stop[] {
  const order = { on: 0, paused: 1, done: 2 };
  return [...s.automations]
    .sort((a, b) => order[a.state] - order[b.state] || (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity))
    .map((a) => ({
      id: a.id,
      title: a.sentence,
      note: a.state === 'paused' ? 'Paused' : a.state === 'done' ? 'Over' : a.nextAt ? momentText(a.nextAt, new Date()) : undefined,
      problem: a.state === 'paused' && Boolean(a.reason),
      body: <Detail key={a.id} automation={a} />,
      items: a.runs.length ? a.runs.map(past) : undefined,
    }));
}

/** "3 on, next today at 20:00" */
export function automationNote(s: Pick<Store, 'automations'>): string {
  const on = s.automations.filter((a) => a.state === 'on');
  if (on.length === 0) return s.automations.some((a) => a.state === 'paused') ? 'Paused' : 'None yet';
  const next = Math.min(...on.map((a) => a.nextAt ?? Infinity));
  return `${on.length} on${Number.isFinite(next) ? `, next ${nextText(next)}` : ''}`;
}

/** The user's answers, by question. */
export function answerStops(s: Store): Stop[] {
  const by = new Map<string, JournalEntry[]>();
  for (const e of s.answers) by.set(e.question, [...(by.get(e.question) ?? []), e]);
  if (by.size === 0) return [];
  const questions = [...by].map(([question, entries]): Stop => ({
    id: question,
    title: question,
    note: `${entries.length} ${entries.length === 1 ? 'answer' : 'answers'}`,
    body: (
      <button type="button" className="btn-quiet -ml-3" onClick={() => void s.removeAnswers(entries.map((e) => e.id))}>
        Remove all
      </button>
    ),
    items: entries.map((e) => ({
      id: e.id,
      title: e.answer,
      note: momentText(e.at, new Date()),
      body: (
        <div className="space-y-3">
          <p className="whitespace-pre-wrap break-words text-[15px]">{e.answer}</p>
          <p className="text-[13px] text-slate-400">{`${momentText(e.at, new Date())}. Kept on this computer. A model only gets it when you ask about it.`}</p>
          <button type="button" className="btn" onClick={() => void s.removeAnswers([e.id])}>
            Remove
          </button>
        </div>
      ),
    })),
  }));
  return [{ id: 'answers', title: 'Your answers', note: 'To questions you asked Chute to ask', items: questions }];
}
