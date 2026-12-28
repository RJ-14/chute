import React, { useState } from 'react';
import { acts, Proposal } from '../../shared/automation';
import { useChuteStore } from '../store/useChuteStore';
import { AutomationSentence } from './AutomationSentence';

/** What will happen, in full, before anything that acts may start. */
export const AutomationCard: React.FC<{ proposal: Proposal }> = ({ proposal }) => {
  const { acceptProposal, refuseProposal, settings } = useChuteStore();
  const [draft, setDraft] = useState(proposal.draft);
  const [problem, setProblem] = useState<string>();
  const works = draft.steps.some((s) => s.do === 'task');
  const notes = proposal.notes.filter((n) => !(draft.trigger.kind === 'idle' && draft.trigger.evenIfAwake && n.startsWith('Another app')));
  return (
    <section role="dialog" aria-label="Start this automation?" className="chute-card no-drag space-y-3">
      <p className="text-[13px] text-slate-400">{proposal.replaces ? 'Change it to this?' : proposal.fromProgram ? 'Another program asks for this. Start it?' : proposal.askedBy ? `${proposal.askedBy} asks for this. Start it?` : 'Start this?'}</p>
      <AutomationSentence draft={draft} onChange={setDraft} />
      {(notes.length > 0 || works) && (
        <div className="space-y-1 text-[13px] text-slate-400">
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          {works && <p>{`It still asks before ${draft.sendTo.length ? 'writing to anyone else, ' : 'writing to someone, '}paying or deleting for good.`}</p>}
        </div>
      )}
      {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-quiet" onClick={() => void refuseProposal(proposal.id)}>
          Not now
        </button>
        <button type="button" className="btn-primary" onClick={() => void acceptProposal(proposal.id, draft).then(setProblem)}>
          {settings.dryRun && acts(draft) ? 'Start it and let Chute click and type' : proposal.replaces ? 'Change it' : 'Start it'}
        </button>
      </div>
    </section>
  );
};
