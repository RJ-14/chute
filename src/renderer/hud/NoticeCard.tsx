import React from 'react';
import { X } from 'lucide-react';
import { useChuteStore } from '../store/useChuteStore';

/** Says what a typed setting has changed, with the way back. */
export const NoticeCard: React.FC<{ text: string; undo?: () => void; choices?: Array<{ label: string; go: () => void }> }> = ({ text, undo, choices }) => (
  <div className="chute-card no-drag flex items-center gap-2 text-[15px]">
    <p role="status" className="min-w-0 flex-1">
      {text}
    </p>
    {choices?.map((c) => (
      <button key={c.label} type="button" className="btn" onClick={c.go}>
        {c.label}
      </button>
    ))}
    {undo && (
      <button type="button" className="btn" onClick={undo}>
        Undo
      </button>
    )}
    <button type="button" className="btn-icon" aria-label="Close message" onClick={() => useChuteStore.setState({ notice: null })}>
      <X className="h-5 w-5" />
    </button>
  </div>
);
