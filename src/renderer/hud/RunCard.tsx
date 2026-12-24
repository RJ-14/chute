import React, { useState } from 'react';
import { X } from 'lucide-react';
import { RunStep, useChuteStore } from '../store/useChuteStore';
import { SaveShortcut } from './SaveShortcut';

const Mark: React.FC<{ state: 'done' | 'now' | 'problem' }> = ({ state }) => (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" className="mt-px shrink-0">
    {state === 'now' ? (
      <>
        <circle cx="10" cy="10" r="8" fill="none" stroke="#7ea2ff" strokeWidth="2.5" />
        <circle cx="10" cy="10" r="3" fill="#7ea2ff" />
      </>
    ) : (
      <>
        <circle cx="10" cy="10" r="9" fill={state === 'done' ? '#3a3f49' : '#5c4620'} />
        {state === 'done' ? <path d="M6 10.5l2.7 2.7L14 7.5" fill="none" stroke="#f4f5f7" strokeWidth="2" /> : <path d="M10 5.5v5.5M10 13.4v1.4" stroke="#ffc774" strokeWidth="2" />}
      </>
    )}
  </svg>
);

const Steps: React.FC<{ steps: RunStep[]; running: boolean }> = ({ steps, running }) => (
  <ol className="max-h-72 space-y-3 overflow-y-auto pb-1">
    {steps.map((s, i) => {
      const problem = s.actions.some((a) => a.status === 'failed' || a.status === 'blocked');
      return (
        <li key={s.step} className="flex gap-3">
          <Mark state={running && i === steps.length - 1 ? 'now' : problem ? 'problem' : 'done'} />
          <div className="min-w-0 text-sm">
            <p>{s.headline}</p>
            {s.actions.map((a) => (
              <p key={a.id} className="text-[13px] leading-snug text-slate-400">
                {a.text}
                {a.error && <span className="text-amber-300"> ({a.error})</span>}
              </p>
            ))}
          </div>
        </li>
      );
    })}
  </ol>
);

/** The steps of the current task and, when it is over, what came of it and what you can do with it. */
export const RunCard: React.FC<{ showSteps: boolean }> = ({ showSteps }) => {
  const { run, undoLastRun, dismissRun, updateSettings, sendCommand } = useChuteStore();
  const [stepsOpen, setStepsOpen] = useState(false);
  if (!run) return null;
  const { outcome, steps } = run;
  const visible = steps.length > 0 && (outcome ? stepsOpen : showSteps);
  if (!outcome && !visible) return null;

  return (
    <section aria-label={outcome ? 'Result' : 'Steps'} className="chute-card no-drag space-y-3">
      {outcome && (
        <div className="flex items-start gap-3">
          <p role="status" className="max-h-48 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words text-[17px] leading-relaxed">
            {outcome.text}
          </p>
          <button type="button" className="btn-icon -mr-2 -mt-1" aria-label="Dismiss result" onClick={dismissRun}>
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
      {visible && <Steps steps={steps} running={!outcome} />}
      {outcome && (outcome.dryRun || outcome.undoable.length > 0 || steps.length > 0) && (
        <div className="-ml-3 flex flex-wrap items-center gap-1">
          {outcome.dryRun && (
            <button
              type="button"
              className="btn-primary ml-3"
              onClick={() => void updateSettings({ dryRun: false }).then(() => sendCommand(run.prompt))}
            >
              Do it for real
            </button>
          )}
          {outcome.undoable.length > 0 && (
            <button type="button" className="btn ml-3" title={outcome.undoable.join('\n')} onClick={() => void undoLastRun()}>
              Undo
            </button>
          )}
          {steps.length > 0 && (
            <button type="button" className="btn-quiet" aria-expanded={stepsOpen} onClick={() => setStepsOpen(!stepsOpen)}>
              {stepsOpen ? 'Hide steps' : 'Show steps'}
            </button>
          )}
          {outcome.ok && outcome.actionsCount > 0 && !outcome.dryRun && <SaveShortcut run={{ sessionId: outcome.sessionId, prompt: run.prompt }} />}
        </div>
      )}
    </section>
  );
};
