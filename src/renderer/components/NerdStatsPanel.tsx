import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Cpu,
  Gauge,
  Hash,
  ShieldCheck,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { EXECUTION_MODES } from '../../shared/modes';
import { ModeLatencySummary, NerdStatsSummary, OSCapabilities } from '../../shared/types';

interface NerdStatsPanelProps {
  nerdStats: NerdStatsSummary | null;
  metrics: ModeLatencySummary[];
  capabilities: OSCapabilities | null;
  onRefresh: () => Promise<void>;
}

export const NerdStatsPanel: React.FC<NerdStatsPanelProps> = ({
  nerdStats,
  metrics,
  capabilities,
  onRefresh,
}) => {
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);

  const fmtNum = (n: number) => n.toLocaleString();

  return (
    <div className="space-y-2.5 text-xs">
      {/* Header + Refresh */}
      <div className="flex items-center justify-between">
        <div className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-amber-400" />
          Nerd Stats &amp; Execution Telemetry
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-4 gap-1.5">
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2">
          <div className="text-[10px] text-slate-400 flex items-center gap-1">
            <Hash className="w-3 h-3 text-sky-400" />
            Tokens (In / Out)
          </div>
          <div className="mt-1 font-mono text-xs font-semibold text-slate-100">
            {fmtNum(nerdStats?.totalTokens ?? 0)}
          </div>
          <div className="text-[9px] font-mono text-slate-400">
            {fmtNum(nerdStats?.totalPromptTokens ?? 0)} in · {fmtNum(nerdStats?.totalCompletionTokens ?? 0)} out
          </div>
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2">
          <div className="text-[10px] text-slate-400 flex items-center gap-1">
            <Gauge className="w-3 h-3 text-emerald-400" />
            TTFA (Avg / P95)
          </div>
          <div className="mt-1 font-mono text-xs font-semibold text-emerald-300">
            {nerdStats && nerdStats.totalRuns > 0 ? `${nerdStats.avgTtfaMs}ms` : '—'}
          </div>
          <div className="text-[9px] font-mono text-slate-400">
            P95: {nerdStats && nerdStats.totalRuns > 0 ? `${nerdStats.p95TtfaMs}ms` : '—'}
          </div>
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2">
          <div className="text-[10px] text-slate-400 flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-violet-400" />
            Throughput
          </div>
          <div className="mt-1 font-mono text-xs font-semibold text-violet-300">
            {nerdStats && nerdStats.totalRuns > 0 ? `${nerdStats.avgTokensPerSec} tok/s` : '—'}
          </div>
          <div className="text-[9px] font-mono text-slate-400">
            {nerdStats?.totalRuns ?? 0} logged runs
          </div>
        </div>

        <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2">
          <div className="text-[10px] text-slate-400 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-amber-400" />
            Verified / Failover
          </div>
          <div className="mt-1 font-mono text-xs font-semibold text-amber-300">
            {nerdStats && nerdStats.totalRuns > 0 ? `${nerdStats.verifiedRate}%` : '—'}
          </div>
          <div className="text-[9px] font-mono text-slate-400">
            Failover: {nerdStats?.failoverRate ?? 0}%
          </div>
        </div>
      </div>

      {/* Per-Provider Breakdown */}
      {nerdStats && nerdStats.byProvider.length > 0 && (
        <div className="bg-slate-900/70 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-200">Provider Latency &amp; Token Breakdown</div>
          <div className="space-y-1">
            {nerdStats.byProvider.map((p) => (
              <div
                key={p.providerId}
                className="flex items-center justify-between bg-slate-950/70 px-2.5 py-1.5 rounded-lg border border-slate-800/80 font-mono text-[10px]"
              >
                <span className="text-slate-200 font-semibold">{p.providerId}</span>
                <div className="flex items-center gap-3 text-slate-400">
                  <span>{p.runs} runs</span>
                  <span className="text-sky-300">{p.avgTtfaMs}ms</span>
                  <span className="text-violet-300">{p.avgTokensPerSec} tok/s</span>
                  <span className="text-slate-300">{fmtNum(p.totalTokens)} tok</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Mode Latency */}
      <div className="bg-slate-900/70 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
        <div className="text-[11px] font-semibold text-slate-200">Speed-of-Thought by Mode</div>
        {(['hybrid', 'live-stream', 'fast-path'] as const).map((m) => {
          const stat = metrics.find((x) => x.mode === m);
          const def = EXECUTION_MODES[m];
          return (
            <div
              key={m}
              className="flex items-center justify-between bg-slate-950/70 px-2.5 py-1.5 rounded-lg border border-slate-800/80"
            >
              <div>
                <div className="font-medium text-slate-200 text-[11px]">{def.name}</div>
                <div className="text-[10px] text-slate-400">{def.tagline}</div>
              </div>
              <div className="text-right font-mono text-[10px]">
                <div className="text-sky-300">
                  {stat && stat.runs > 0 ? `${stat.avgTtfaMs}ms avg · ${stat.p95TtfaMs}ms p95` : '—'}
                </div>
                <div className="text-slate-500">{stat ? `${stat.runs} runs` : '0 runs'}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Expandable Reasoning & Step Trace History */}
      <div className="bg-slate-900/70 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
        <div className="text-[11px] font-semibold text-slate-200">
          Recent Run Traces (Reasoning, Tokens &amp; Executed Steps)
        </div>
        {!nerdStats || nerdStats.recentRuns.length === 0 ? (
          <div className="text-[10px] text-slate-500 py-2">
            Run a command to capture live token counts, latency, and step-by-step reasoning traces.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
            {nerdStats.recentRuns.map((run) => {
              const isOpen = expandedRunId === run.id;
              return (
                <div
                  key={run.id}
                  className="bg-slate-950/80 rounded-lg border border-slate-800/90 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedRunId(isOpen ? null : run.id)}
                    className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-900/70"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                      )}
                      <span className="text-[11px] text-slate-200 truncate">{run.prompt}</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[9px] shrink-0">
                      <span className="text-sky-300">{run.ttfaMs}ms</span>
                      <span className="text-violet-300">
                        {run.promptTokens}→{run.completionTokens}t{run.tokensEstimated ? '~' : ''}
                      </span>
                      <span className="text-slate-400">{run.stepsCount}s/{run.actionsCount}a</span>
                      {run.verified && <span className="text-emerald-400">✓</span>}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-2.5 pb-2 pt-1 border-t border-slate-800/80 space-y-1.5 text-[10px]">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[9px] text-slate-400">
                        <span>provider: <strong className="text-slate-200">{run.providerId}</strong></span>
                        <span>model: <strong className="text-slate-200">{run.model}</strong></span>
                        <span>total: <strong className="text-slate-200">{run.totalMs}ms</strong></span>
                        <span>speed: <strong className="text-violet-300">{run.tokensPerSec} tok/s</strong></span>
                        {run.failoverUsed && <span className="text-amber-300">failover</span>}
                      </div>

                      {run.reasoningTrace.map((st) => (
                        <div
                          key={`${run.id}-st-${st.step}`}
                          className="bg-slate-900/80 rounded-lg p-2 border border-slate-800/70 space-y-1"
                        >
                          <div className="flex items-center justify-between font-mono text-[9px] text-slate-400">
                            <span className="text-sky-300 font-semibold">Step {st.step} · {st.modelLabel}</span>
                            <span>
                              {st.latencyMs}ms · {st.promptTokens} in / {st.completionTokens} out
                            </span>
                          </div>
                          <div className="text-slate-200 leading-snug">{st.summary}</div>
                          {st.actions.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {st.actions.map((act, idx) => (
                                <span
                                  key={idx}
                                  className={`px-1.5 py-0.5 rounded font-mono text-[9px] border ${
                                    act.status === 'executed'
                                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                      : act.status === 'simulated'
                                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                        : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                  }`}
                                >
                                  {act.type}
                                  {act.label ? `: ${act.label.slice(0, 24)}` : ''} ({act.durationMs}ms)
                                </span>
                              ))}
                            </div>
                          )}
                          {st.verifierNote && (
                            <div className="text-[9px] text-amber-300/90 italic">{st.verifierNote}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* OS Driver */}
      <div className="bg-slate-900/70 p-2.5 rounded-xl border border-slate-800 space-y-1">
        <div className="font-semibold text-slate-200 text-[11px] flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-emerald-400" />
          OS Driver ({capabilities?.platform || 'preview'})
        </div>
        <div className="text-slate-300 text-[11px]">{capabilities?.driverName || 'Browser Preview Mode'}</div>
        <div className="text-[10px] text-slate-400 leading-relaxed">
          {capabilities?.notes || 'Run in Electron desktop mode for live OS UIA & input automation.'}
        </div>
      </div>
    </div>
  );
};
