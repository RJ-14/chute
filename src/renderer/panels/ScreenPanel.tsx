import React, { useEffect } from 'react';
import { useChuteStore } from '../store/useChuteStore';

/** Shows which controls Chute can name in the window in front; choosing one points it out on screen. */
export const ScreenPanel: React.FC = () => {
  const { a11ySnapshot, inspectA11y, clearOverlay, sendCommand } = useChuteStore();
  useEffect(() => void inspectA11y(), [inspectA11y]);
  return (
    <section className="panel-group">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-[13px] font-medium text-slate-400">
          {a11ySnapshot ? `${a11ySnapshot.nodes.length} controls in ${a11ySnapshot.windowTitle || a11ySnapshot.processName}` : 'Looking at the screen'}
        </h3>
        <span className="flex shrink-0 gap-1">
          <button type="button" className="btn-quiet" title="Clear Screen Annotations" onClick={() => void clearOverlay()}>
            Clear marks
          </button>
          <button type="button" className="btn-quiet" onClick={() => void inspectA11y()}>
            Look again
          </button>
        </span>
      </div>
      {a11ySnapshot && a11ySnapshot.nodes.length === 0 && <p className="py-3 text-sm text-slate-400">This window does not describe its controls.</p>}
      <div className="grid grid-cols-2 gap-x-4">
        {a11ySnapshot?.nodes.slice(0, 40).map((n) => (
          <button key={n.id} type="button" onClick={() => void sendCommand(`highlight ${n.name}`)} className="truncate py-1.5 text-left text-[13px] hover:text-white">
            {n.name || 'Unnamed'} <span className="text-slate-400">{n.role}</span>
          </button>
        ))}
      </div>
    </section>
  );
};
