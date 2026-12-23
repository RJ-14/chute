import React, { useState } from 'react';
import { ArrowUp, ArrowDown, Trash2, Plus, RotateCcw, Layers, ExternalLink, RefreshCw } from 'lucide-react';
import { FailoverChainEntry, ProviderConfig, ProviderId, ProviderModelOption } from '../../shared/types';

interface FailoverChainPanelProps {
  chain: FailoverChainEntry[];
  providers: ProviderConfig[];
  autoFailover: boolean;
  onToggleAutoFailover: (enabled: boolean) => void;
  onUpdateChain: (chain: FailoverChainEntry[]) => void;
  onResetChain: () => void;
  onGetKey?: (providerId: ProviderId, url?: string) => void;
  providerModels?: Record<string, ProviderModelOption[]>;
  loadingModelsFor?: ProviderId | null;
  onLoadModels?: (providerId: ProviderId, forceRefresh?: boolean) => void;
}

const HEALTH_DOT: Record<string, string> = {
  healthy: 'bg-emerald-400',
  degraded: 'bg-amber-400',
  cooldown: 'bg-orange-400',
  unconfigured: 'bg-rose-400',
  idle: 'bg-slate-500',
};

const TIER_BADGES: Record<FailoverChainEntry['tier'], { label: string; cls: string }> = {
  'free-cloud': { label: 'FREE CLOUD', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  local: { label: 'LOCAL', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  heuristic: { label: 'OFFLINE', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  paid: { label: 'PAID', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
};

export const FailoverChainPanel: React.FC<FailoverChainPanelProps> = ({
  chain,
  providers,
  autoFailover,
  onToggleAutoFailover,
  onUpdateChain,
  onResetChain,
  onGetKey,
  providerModels,
  loadingModelsFor,
  onLoadModels,
}) => {
  const [newProviderId, setNewProviderId] = useState<ProviderId>('openrouter-free');
  const [newModel, setNewModel] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const providerMap = new Map(providers.map((p) => [p.id, p]));
  const modelOptions = providerModels?.[newProviderId] ?? [];
  const hasModelList = modelOptions.length > 0;
  const isCustomModel = newModel !== '' && !modelOptions.some((o) => o.id === newModel);

  React.useEffect(() => {
    onLoadModels?.(newProviderId);
    setNewModel('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newProviderId]);

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= chain.length) return;
    const copy = [...chain];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onUpdateChain(copy);
  };

  const toggleItem = (id: string) => {
    onUpdateChain(chain.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item)));
  };

  const removeItem = (id: string) => {
    onUpdateChain(chain.filter((item) => item.id !== id));
  };

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const cfg = providerMap.get(newProviderId);
    const model = newModel.trim() || cfg?.model || 'default';
    const pickedOption = modelOptions.find((o) => o.id === model);
    const label = newLabel.trim() || `${pickedOption?.name || model} · ${cfg?.name?.replace(/\s*\(.*?\)/g, '') || newProviderId}`;
    const tier: FailoverChainEntry['tier'] =
      newProviderId === 'ollama-local'
        ? 'local'
        : newProviderId === 'demo-instant'
          ? 'heuristic'
          : cfg?.isFreeTier
            ? 'free-cloud'
            : 'paid';

    onUpdateChain([
      ...chain,
      {
        id: `custom-${Date.now()}`,
        providerId: newProviderId,
        model,
        label,
        tier,
        competenceRank: chain.length + 1,
        enabled: true,
      },
    ]);
    setNewModel('');
    setNewLabel('');
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between bg-slate-900/70 px-3 py-2 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-sky-400" />
          <div>
            <div className="font-semibold text-slate-200">Automatic Free-Model Failover</div>
            <div className="text-[10px] text-slate-400">
              Tries enabled models top-to-bottom (most competent → least competent) on errors or rate limits.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetChain}
            title="Reset to default free model ladder"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <input
            type="checkbox"
            aria-label="Enable Automatic Failover"
            checked={autoFailover}
            onChange={(e) => onToggleAutoFailover(e.target.checked)}
            className="accent-sky-400 w-4 h-4 cursor-pointer"
          />
        </div>
      </div>

      {/* Ordered Failover List */}
      <div className="space-y-1.5">
        {chain.map((entry, idx) => {
          const cfg = providerMap.get(entry.providerId);
          const badge = TIER_BADGES[entry.tier];
          const needsKey = Boolean(cfg?.requiresApiKey && !cfg.hasApiKey);

          return (
            <div
              key={entry.id}
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border transition-opacity ${
                entry.enabled
                  ? 'bg-slate-900/80 border-slate-800'
                  : 'bg-slate-950/50 border-slate-900 opacity-55'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[10px] text-slate-400 w-5 text-center">#{idx + 1}</span>
                <input
                  type="checkbox"
                  aria-label={`Enable ${entry.label}`}
                  checked={entry.enabled}
                  onChange={() => toggleItem(entry.id)}
                  className="accent-sky-400 cursor-pointer"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      title={`Provider health: ${cfg?.health?.status || 'idle'}${
                        cfg?.health?.lastLatencyMs ? ` · ${cfg.health.lastLatencyMs}ms` : ''
                      }${cfg?.health?.lastError ? ` · ${cfg.health.lastError}` : ''}`}
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        HEALTH_DOT[cfg?.health?.status || 'idle']
                      }`}
                    />
                    <span className="font-medium text-slate-200 truncate">{entry.label}</span>
                    <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {needsKey && (
                      <button
                        type="button"
                        onClick={() => onGetKey?.(entry.providerId, cfg?.apiKeyUrl)}
                        title={cfg?.keyHint || 'Open provider page to get an API key'}
                        className="inline-flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition-colors"
                      >
                        Get Key
                        <ExternalLink className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">
                    {entry.providerId} · {entry.model}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Move ${entry.label} up`}
                  disabled={idx === 0}
                  onClick={() => moveItem(idx, -1)}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-300"
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${entry.label} down`}
                  disabled={idx === chain.length - 1}
                  onClick={() => moveItem(idx, 1)}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-slate-300"
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${entry.label}`}
                  onClick={() => removeItem(entry.id)}
                  className="p-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Custom Model to Chain */}
      <form onSubmit={handleAddCustom} className="grid grid-cols-12 gap-1.5 bg-slate-900/60 p-2 rounded-xl border border-slate-800">
        <select
          aria-label="Add model provider"
          value={newProviderId}
          onChange={(e) => setNewProviderId(e.target.value as ProviderId)}
          className="col-span-4 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100"
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <div className="col-span-4 flex items-center gap-1 min-w-0">
          {hasModelList ? (
            <select
              aria-label="Add model"
              value={isCustomModel ? '__custom__' : newModel}
              onChange={(e) => setNewModel(e.target.value === '__custom__' ? ' ' : e.target.value)}
              className="min-w-0 flex-1 bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-1 text-slate-100"
            >
              <option value="">Default ({providerMap.get(newProviderId)?.model})</option>
              {modelOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.featured ? '★ ' : ''}
                  {o.name}
                  {o.vision ? ' · vision' : ''}
                </option>
              ))}
              <option value="__custom__">Custom model ID…</option>
            </select>
          ) : (
            <input
              type="text"
              placeholder="Model ID (e.g. llama3.2:3b)"
              value={newModel}
              onChange={(e) => setNewModel(e.target.value)}
              className="min-w-0 flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 placeholder:text-slate-500"
            />
          )}
          {onLoadModels && (
            <button
              type="button"
              title="Refresh available models"
              onClick={() => onLoadModels(newProviderId, true)}
              className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
            >
              <RefreshCw className={`w-3 h-3 ${loadingModelsFor === newProviderId ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
        {isCustomModel && hasModelList && (
          <input
            type="text"
            placeholder="Custom model ID"
            value={newModel.trim() === '' ? '' : newModel}
            onChange={(e) => setNewModel(e.target.value)}
            className="col-span-12 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 placeholder:text-slate-500"
          />
        )}
        <input
          type="text"
          placeholder="Label (optional)"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          className="col-span-3 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 placeholder:text-slate-500"
        />
        <button
          type="submit"
          title="Add model to failover chain"
          className="col-span-1 flex items-center justify-center bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-lg font-semibold"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
