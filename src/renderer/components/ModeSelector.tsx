import React from 'react';
import { Zap, Video, Network } from 'lucide-react';
import { EXECUTION_MODES, MODE_ORDER } from '../../shared/modes';
import { ExecutionModeId, ModeLatencySummary } from '../../shared/types';

interface ModeSelectorProps {
  activeMode: ExecutionModeId;
  metrics: ModeLatencySummary[];
  onSelect: (mode: ExecutionModeId) => void;
}

const MODE_ICONS: Record<ExecutionModeId, React.ReactNode> = {
  hybrid: <Zap className="w-3.5 h-3.5" />,
  'live-stream': <Video className="w-3.5 h-3.5" />,
  'fast-path': <Network className="w-3.5 h-3.5" />,
};


export const ModeSelector: React.FC<ModeSelectorProps> = ({ activeMode, metrics, onSelect }) => {
  return (
    <div
      role="radiogroup"
      aria-label="Execution Mode Selector"
      className="no-drag inline-flex items-center gap-1 rounded-xl bg-slate-900 p-1"
    >
      {MODE_ORDER.map((modeId) => {
        const def = EXECUTION_MODES[modeId];
        const isActive = activeMode === modeId;
        const stat = metrics.find((m) => m.mode === modeId);
        const latencyLabel = stat && stat.runs > 0 ? `${stat.avgTtfaMs}ms` : null;

        return (
          <button
            key={modeId}
            type="button"
            role="radio"
            aria-checked={isActive}
            title={`${def.name}: ${def.tagline} (${def.shortcut})`}
            onClick={() => onSelect(modeId)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[13px] font-medium border whitespace-nowrap shrink-0 transition-all duration-150 ${
              isActive
                ? 'border-transparent bg-slate-800 text-slate-50'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {MODE_ICONS[modeId]}
            <span>{def.shortName}</span>
            {latencyLabel && (<span
              className={`font-mono text-xs px-1 rounded ${
                isActive ? 'bg-black/30 text-current' : 'text-slate-400'
              }`}
            >
              {latencyLabel}
            </span>)}
          </button>
        );
      })}
    </div>
  );
};
