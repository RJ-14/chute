import React, { useState } from 'react';

/** Something that cannot be taken back takes one question. */
export const Sure: React.FC<{ button: string; question: string; onYes: () => void }> = ({ button, question, onYes }) => {
  const [asked, setAsked] = useState(false);
  if (!asked) return <button type="button" className="btn-quiet" onClick={() => setAsked(true)}>{button}</button>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span role="status" className="text-[13px] text-slate-300">{question}</span>
      <button type="button" className="btn" autoFocus onClick={onYes}>{button}</button>
      <button type="button" className="btn-quiet" onClick={() => setAsked(false)}>Keep it</button>
    </span>
  );
};
