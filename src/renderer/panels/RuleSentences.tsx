import React, { useState } from 'react';
import { X } from 'lucide-react';
import { ABILITIES, Ability, AppRule, HIDDEN_BY_DEFAULT, isSite, RuleAnswer, ruleWords, sameTarget } from '../../shared/rules';
import { useChuteStore } from '../store/useChuteStore';
import { About, NewPermission, PermissionList } from './Permissions';
import { Sentence } from './Sentence';

const ABOUT: Record<Ability, string> = {
  look: 'Looking at it', act: 'Clicking and typing', send: 'Sending', change: 'Changing and deleting', pay: 'Paying', signin: 'Signing in',
};
/** Only answers the engine honours: paying and signing in are never done without asking. */
const ANSWERS: Record<Ability, RuleAnswer[]> = {
  look: ['never', 'yes'], act: ['never', 'ask', 'yes'], send: ['never', 'ask', 'yes'], change: ['never', 'ask', 'yes'], pay: ['never', 'ask'], signin: ['never', 'ask'],
};
const note = (ability: Ability, answer: RuleAnswer) =>
  answer !== 'yes' ? undefined : ability === 'send' ? 'Someone new is still asked about first.' : ability === 'change' ? 'Deleting for good is still asked about.' : undefined;
const choices = (r: Pick<AppRule, 'ability' | 'recipient'>) =>
  ANSWERS[r.ability].map((answer) => ({ value: answer, label: ruleWords({ ...r, answer }), note: note(r.ability, answer) }));

const ABOUTS: Array<[About | 'app', string]> = [['app', 'An app or website'], ['folder', 'A folder'], ['file', 'A file'], ['feature', 'A feature'], ['device', 'A device']];

/** One place for every kind of rule. */
const NewRule: React.FC<{ dropped?: string; onDone: () => void }> = ({ dropped, onDone }) => {
  const [about, setAbout] = useState<About | 'app'>(dropped ? 'folder' : 'app');
  return (
    <div className="space-y-3 pt-2">
      <div className="flex gap-2">
        <select aria-label="Rule about" className="field" value={dropped ? 'folder' : about} onChange={(e) => setAbout(e.target.value as About | 'app')} disabled={Boolean(dropped)}>
          {ABOUTS.map(([value, label]) => (
            <option key={value} value={value}>
              {dropped ? 'What you dropped' : label}
            </option>
          ))}
        </select>
        <button type="button" className="btn-quiet" onClick={onDone}>
          Cancel
        </button>
      </div>
      {about === 'app' && !dropped ? <NewAppRule onDone={onDone} /> : <NewPermission about={dropped ? 'folder' : (about as About)} dropped={dropped} onDone={onDone} />}
    </div>
  );
};

const NewAppRule: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { saveRule } = useChuteStore();
  const [target, setTarget] = useState('');
  const [ability, setAbility] = useState<Ability>('look');
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input type="text" autoFocus aria-label="App or website" placeholder="App or website" className="field w-56" value={target} onChange={(e) => setTarget(e.target.value)} />
        <select aria-label="What it is about" className="field" value={ability} onChange={(e) => setAbility(e.target.value as Ability)}>
          {ABILITIES.map((a) => (
            <option key={a} value={a}>
              {ABOUT[a]}
            </option>
          ))}
        </select>
      </div>
      {target.trim() && (
        <div role="radiogroup" aria-label={`Rule for ${target.trim()}`} className="flex flex-wrap gap-2">
          {choices({ ability }).map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={false}
              aria-label={c.label}
              className="choice max-w-64"
              onClick={() => {
                void saveRule({ target: target.trim(), ability, answer: c.value as RuleAnswer });
                onDone();
              }}
            >
              <span>{c.label}</span>
              {c.note && <span className="text-[13px] leading-snug text-slate-400">{c.note}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** "In Mail it asks before sending." The user's own rules, what Chute learned, and what is hidden from the start. */
export const RuleSentences: React.FC<{ openPhrase?: string }> = ({ openPhrase }) => {
  const { rules, saveRule, removeRule } = useChuteStore();
  const [adding, setAdding] = useState(openPhrase === 'Add a rule');
  const [dropped, setDropped] = useState<string>();
  const drop = (e: React.DragEvent) => {
    const file = e.dataTransfer.files[0];
    const where = file && window.chute?.pathOf(file);
    if (!where) return;
    e.preventDefault();
    setDropped(where);
    setAdding(true);
  };
  const hidden = HIDDEN_BY_DEFAULT.filter((d) => !rules.some((r) => r.ability === 'look' && !r.recipient && sameTarget(r.target, d.target)));
  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <PermissionList />
      {rules.map((r) => (
        <Sentence
          key={r.id}
          parts={[
            `${isSite(r.target) ? 'On' : 'In'} ${r.target} it `,
            {
              name: r.target,
              label: ruleWords(r),
              value: r.answer,
              choices: choices(r),
              onChange: (answer) => void saveRule({ target: r.target, ability: r.ability, answer: answer as RuleAnswer, recipient: r.recipient }),
            },
            '.',
          ]}
          after={
            <>
              {r.source === 'learned' && <span className="ml-2 text-[13px] text-slate-400">learned</span>}
              <button type="button" className="ml-1 rounded-lg p-1 align-middle text-slate-400 hover:text-slate-50" aria-label={`Remove the rule for ${r.target}`} title="Remove this rule" onClick={() => void removeRule(r.id)}>
                <X className="h-4 w-4" />
              </button>
            </>
          }
        />
      ))}
      <Sentence
        openName={openPhrase}
        parts={[
          'It never looks at ',
          {
            name: 'Hidden from the start',
            label: 'password managers and banks',
            body: (
              <div className="space-y-2">
                <p className="text-[13px] text-slate-400">Choose one to let Chute look there. The model you use then sees it too.</p>
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {hidden.map((d) => (
                    <button key={d.id} type="button" className="rounded-lg bg-slate-800 px-2.5 py-1 text-[13px] hover:bg-slate-700" onClick={() => void saveRule({ target: d.target, ability: 'look', answer: 'yes' })}>
                      {d.target}
                    </button>
                  ))}
                </div>
              </div>
            ),
          },
          '.',
        ]}
      />
      {adding ? (
        <NewRule
          key={dropped}
          dropped={dropped}
          onDone={() => {
            setAdding(false);
            setDropped(undefined);
          }}
        />
      ) : (
        <button type="button" className="btn-quiet -ml-3" onClick={() => setAdding(true)}>
          Add a rule
        </button>
      )}
    </div>
  );
};
