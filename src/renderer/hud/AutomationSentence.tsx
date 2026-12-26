import React, { useState } from 'react';
import { conditionText, contentOf, daysText, Draft, inSentence, MINUTE, minutesText, momentText, POWER_TEXT, PowerAction, Step, Trigger, triggerText } from '../../shared/automation';
import { Phrase, Sentence } from '../panels/Sentence';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n: number) => String(n).padStart(2, '0');
const local = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** Another wording, time or number; kept with OK. */
const Edit: React.FC<{ name: string; type: 'text' | 'time' | 'datetime-local'; value: string; min?: string; onSave: (value: string) => void }> = ({ name, type, value, min, onSave }) => {
  const [text, setText] = useState(value);
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSave(text.trim());
      }}
    >
      <input type={type} min={min} autoFocus aria-label={name} className={`field ${type === 'text' ? 'min-w-0 flex-1' : ''}`} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="btn" disabled={!text.trim()}>
        OK
      </button>
    </form>
  );
};

const Days: React.FC<{ value: number[]; onSave: (days: number[]) => void }> = ({ value, onSave }) => (
  <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
    {[1, 2, 3, 4, 5, 6, 0].map((d) => {
      const on = value.includes(d);
      return (
        <button
          key={d}
          type="button"
          aria-pressed={on}
          className={on ? 'btn-primary' : 'btn'}
          onClick={() => {
            const next = on ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => a - b);
            if (next.length) onSave(next);
          }}
        >
          {DAYS[d]}
        </button>
      );
    })}
  </div>
);

/** An automation to read, and to change where it is underlined. */
export const AutomationSentence: React.FC<{ draft: Draft; onChange: (draft: Draft) => void }> = ({ draft, onChange }) => {
  const [turn, setTurn] = useState(0);
  const { trigger: t, steps, conditions, oneTime, sendTo } = draft;
  // A new sentence, so what was unfolded folds up.
  const change = (patch: Partial<Draft>, stay = false) => {
    onChange({ ...draft, ...patch });
    if (!stay) setTurn((n) => n + 1);
  };
  const when = (trigger: Trigger, stay?: boolean) => change({ trigger }, stay);
  const step = (i: number, next: Step) => change({ steps: steps.map((s, at) => (at === i ? next : s)) });

  const time = (value: string, save: (time: string) => void): Phrase => ({ name: 'Time', label: value, body: <Edit name="Time" type="time" value={value} onSave={save} /> });
  const minutes = (name: string, value: number, options: number[], save: (n: number) => void): Phrase => ({
    name,
    label: minutesText(value),
    value: String(value),
    choices: [...new Set([...options, value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: minutesText(n) })),
    onChange: (n) => save(Number(n)),
  });

  const start: Array<string | Phrase> =
    t.kind === 'once'
      ? [{ name: 'Moment', label: momentText(t.at, new Date()), body: <Edit name="Moment" type="datetime-local" value={local(t.at)} min={local(Date.now() + MINUTE)} onSave={(v) => new Date(v).getTime() > Date.now() && when({ kind: 'once', at: new Date(v).getTime() })} /> }]
      : t.kind === 'daily'
        ? ['Every day at ', time(t.time, (v) => when({ ...t, time: v }))]
        : t.kind === 'weekly'
          ? ['Every ', { name: 'Days', label: daysText(t.days), body: <Days value={t.days} onSave={(days) => when({ ...t, days }, true)} /> }, ' at ', time(t.time, (v) => when({ ...t, time: v }))]
          : t.kind === 'monthly'
            ? [`${triggerText({ ...t, time: '' }, false, new Date())}`, time(t.time, (v) => when({ ...t, time: v }))]
            : t.kind === 'every'
              ? ['Every ', minutes('How often', t.minutes, [5, 15, 30, 60, 120, 240], (n) => when({ ...t, minutes: n }))]
              : t.kind === 'idle'
                ? [`${oneTime ? 'When' : 'Every time'} nothing has happened for `, minutes('How long', t.minutes, [5, 10, 15, 30, 60, 120], (n) => when({ ...t, minutes: n }))]
                : [triggerText(t, oneTime, new Date())];

  const does = (s: Step, i: number): Array<string | Phrase> => {
    const name = steps.length > 1 ? `Step ${i + 1}` : 'What it does';
    const after: Array<string | Phrase> = s.afterMinutes ? [minutes(`Wait before step ${i + 1}`, s.afterMinutes, [1, 5, 10, 30, 60], (n) => step(i, { ...s, afterMinutes: n })), ' later '] : [];
    if (s.do === 'power') {
      return [...after, { name, label: POWER_TEXT[s.what], value: s.what, choices: Object.entries(POWER_TEXT).map(([value, label]) => ({ value, label })), onChange: (what) => step(i, { ...s, what: what as PowerAction }) }];
    }
    const say = { remind: 'remind you: ', ask: 'ask ', task: 'do ', open: 'open ' }[s.do];
    const key = { remind: 'text', ask: 'question', task: 'prompt', open: 'target' }[s.do];
    const text = contentOf(s);
    return [...after, say, { name, label: s.do === 'ask' || s.do === 'task' ? `“${text}”` : text, body: <Edit name={name} type="text" value={text} onSave={(v) => step(i, { ...s, [key]: v } as Step)} /> }];
  };

  return (
    <div>
      <Sentence
        key={turn}
        parts={[
          ...start,
          ...conditions.flatMap((c, i): Array<string | Phrase> => [
            i === 0 ? ', only ' : ' and ',
            {
              name: `Condition ${i + 1}`,
              label: conditionText(c),
              value: 'keep',
              choices: [{ value: 'keep', label: `Only ${conditionText(c)}` }, { value: 'drop', label: 'Always' }],
              onChange: () => change({ conditions: conditions.filter((x) => x !== c) }),
            },
          ]),
          ', ',
          ...steps.flatMap((s, i) => [...(i === 0 ? [] : [i === steps.length - 1 ? ' and ' : ', ']), ...does(s, i)]),
          '.',
        ]}
      />
      {t.kind === 'idle' && (
        <Sentence
          key={`awake${turn}`}
          parts={[
            'While a video or another app keeps the screen on, it ',
            {
              name: 'When an app keeps the screen on',
              label: t.evenIfAwake ? 'goes ahead anyway' : 'waits',
              value: t.evenIfAwake ? 'go' : 'wait',
              choices: [{ value: 'wait', label: 'waits' }, { value: 'go', label: 'goes ahead anyway', note: 'Also during a film.' }],
              onChange: (v) => when({ kind: 'idle', minutes: t.minutes, ...(v === 'go' ? { evenIfAwake: true } : {}) }),
            },
            '.',
          ]}
        />
      )}
      {sendTo.length > 0 && (
        <Sentence
          key={`to${turn}`}
          parts={[
            'It writes to ',
            ...sendTo.flatMap((name, i): Array<string | Phrase> => [
              ...(i === 0 ? [] : [i === sendTo.length - 1 ? ' and ' : ', ']),
              { name: `Writing to ${name}`, label: name, value: 'yes', choices: [{ value: 'yes', label: 'without asking' }, { value: 'ask', label: 'asks first' }], onChange: () => change({ sendTo: sendTo.filter((n) => n !== name) }) },
            ]),
            ' without asking.',
          ]}
        />
      )}
    </div>
  );
};

export const nextText = (nextAt: number | undefined): string | undefined => (nextAt === undefined ? undefined : nextAt - Date.now() < MINUTE ? 'in less than a minute' : inSentence(momentText(nextAt, new Date())));
