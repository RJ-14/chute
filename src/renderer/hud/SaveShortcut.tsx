import React, { useState } from 'react';
import { useChuteStore } from '../store/useChuteStore';

/** Keeps a task under a name; saying or typing that name runs it again. */
export const SaveShortcut: React.FC<{ run: { sessionId: string; prompt: string } }> = ({ run }) => {
  const saveShortcut = useChuteStore((s) => s.saveShortcut);
  const [state, setState] = useState<'idle' | 'naming' | 'saved'>('idle');
  const [name, setName] = useState('');

  if (state === 'saved') return <span role="status" className="px-3 text-[13px] text-slate-300">Saved. Say “{name}” to run it.</span>;
  if (state === 'idle') {
    return (
      <button
        type="button"
        className="btn-quiet"
        onClick={() => {
          setName(run.prompt.split(/\s+/).slice(0, 5).join(' ').replace(/[.,!?]+$/, ''));
          setState('naming');
        }}
      >
        Save as shortcut
      </button>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        void saveShortcut(name.trim(), run).then(() => setState('saved'));
      }}
    >
      <input autoFocus aria-label="Shortcut name" className="field w-52" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="btn">
        Save
      </button>
    </form>
  );
};
