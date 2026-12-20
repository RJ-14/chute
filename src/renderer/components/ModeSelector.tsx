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

const MODE_ACCENTS: Record<ExecutionModeId, string> = {
  hybrid: 'bg-sky-500/20 text-sky-300 border-sky-400/50 shadow-[0_0_16px_rgba(56,189,248,0.22)]',
  'live-stream':
    'bg-violet-500/20 text-violet-300 border-violet-400/50 shadow-[0_0_16px_rgba(167,139,250,0.22)]',
  'fast-path':
    'bg-emerald-500/20 text-emerald-300 border-emerald-400/50 shadow-[0_0_16px_rgba(52,211,153,0.22)]',
};

export const ModeSelector: React.FC<ModeSelectorProps> = ({ activeMode, metrics, onSelect }) => {
  return (
    <div
      role="radiogroup"
      aria-label="Execution Mode Selector"
      className="no-drag inline-flex items-center gap-1 rounded-xl bg-slate-950/80 p-1 border border-slate-800/80"
    >
      {MODE_ORDER.map((modeId) => {
        const def = EXECUTION_MODES[modeId];
        const isActive = activeMode === modeId;
        const stat = metrics.find((m) => m.mode === modeId);
        const latencyLabel = stat && stat.runs > 0 ? `${stat.avgTtfaMs}ms` : `~${def.estimatedTtfaMs}ms`;

        return (
          <button
            key={modeId}
            type="button"
            role="radio"
            aria-checked={isActive}
            title={`${def.name}: ${def.tagline} (${def.shortcut})`}
            onClick={() => onSelect(modeId)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-all duration-150 ${
              isActive
                ? MODE_ACCENTS[modeId]
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {MODE_ICONS[modeId]}
            <span>{def.shortName}</span>
            <span
              className={`font-mono text-[10px] px-1 rounded ${
                isActive ? 'bg-black/30 text-current' : 'text-slate-500'
              }`}
            >
              {latencyLabel}
            </span>
          </button>
        );
      })}
    </div>
  );
};
