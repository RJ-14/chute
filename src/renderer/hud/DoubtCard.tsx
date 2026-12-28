import React from 'react';
import { nameOf, OWNER } from '../../shared/people';
import { useChuteStore } from '../store/useChuteStore';

/** Words of which Chute is not sure who said them. Without an answer nothing happens. */
export const DoubtCard: React.FC = () => {
  const { doubt, members, settleDoubt } = useChuteStore();
  if (!doubt) return null;
  const who = doubt.who === OWNER || members.length < 2 ? 'me' : nameOf(members, doubt.who);
  return (
    <section role="dialog" aria-label="Was that you?" className="chute-card no-drag chute-question-fade space-y-3">
      <div>
        <p className="text-[17px] leading-snug">{`“${doubt.text}”`}</p>
        <p className="text-[13px] text-slate-400">Chute is not sure whose voice this was. Without an answer it does nothing.</p>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" onClick={() => settleDoubt(false)}>Not me</button>
        <button type="button" className="btn-primary" onClick={() => settleDoubt(true)}>{`That was ${who}`}</button>
      </div>
    </section>
  );
};
