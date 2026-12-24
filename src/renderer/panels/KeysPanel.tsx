import React, { useEffect, useState } from 'react';
import { Check, ExternalLink, RefreshCw } from 'lucide-react';
import { ProviderId } from '../../shared/types';
import { openPage } from '../openPage';
import { useChuteStore } from '../store/useChuteStore';

/** Keys and models per service. */
export const KeysPanel: React.FC<{ initial?: ProviderId }> = ({ initial }) => {
  const {
    settings, providers, providerModels, loadingModelsFor, loadProviderModels, configureProvider, updateSettings, testProvider,
    promoteProviderToTopOfFailover,
  } = useChuteStore();
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(initial ?? settings.activeProvider);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(null);

  const activeCfg = providers.find((p) => p.id === selectedProvider);
  const selectedModels = providerModels[selectedProvider] ?? [];
  const isCustomModelInput = modelInput !== '' && !selectedModels.some((o) => o.id === modelInput);
  const freeKeyProviders = providers.filter((p) => p.isFreeTier && p.requiresApiKey);

  useEffect(() => {
    void loadProviderModels(selectedProvider);
    setTestResult(null);
  }, [loadProviderModels, selectedProvider]);

  const select = (id: ProviderId) => {
    setSelectedProvider(id);
    setModelInput(providers.find((p) => p.id === id)?.model || '');
  };

  const handleTestProvider = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      if (apiKeyInput.trim()) {
        await configureProvider(selectedProvider, apiKeyInput.trim(), modelInput.trim() || undefined);
        setApiKeyInput('');
      }
      setTestResult(await testProvider(selectedProvider, modelInput.trim() || undefined));
    } finally {
      setTesting(false);
    }
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    await configureProvider(selectedProvider, apiKeyInput.trim() || undefined, modelInput.trim() || undefined);
    await updateSettings({ activeProvider: selectedProvider });
    setApiKeyInput('');
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="panel-stack">
            <form onSubmit={handleSaveProvider} className="space-y-2 panel-group space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Service</span>
                {activeCfg?.health?.status === 'healthy' ? (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Healthy{activeCfg.health.lastLatencyMs ? ` · ${activeCfg.health.lastLatencyMs}ms` : ''}
                  </span>
                ) : activeCfg?.health?.status === 'cooldown' ? (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Cooldown
                  </span>
                ) : activeCfg?.health?.status === 'degraded' ? (
                  <span
                    title={activeCfg.health.lastError}
                    className="text-xs px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30"
                  >
                    Degraded
                  </span>
                ) : activeCfg?.health?.status === 'unconfigured' ? (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    Key needed
                  </span>
                ) : (activeCfg?.hasApiKey || (activeCfg && !activeCfg.requiresApiKey)) ? (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Ready
                  </span>
                ) : null}
              </div>

              <select
                aria-label="Active AI Provider"
                value={selectedProvider}
                onChange={(e) => select(e.target.value as ProviderId)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              {activeCfg?.keyHint && (
                <div className="text-xs text-slate-400 leading-snug">{activeCfg.keyHint}</div>
              )}

              {activeCfg?.apiKeyUrl && (
                <button
                  type="button"
                  onClick={() => openPage(activeCfg.apiKeyUrl)}
                  className="w-full flex items-center justify-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/30 font-medium py-1.5 rounded-lg transition-colors"
                >
                  <span>{activeCfg.isFreeTier ? 'Get Free API Key' : 'Get API Key'}</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}

              {selectedProvider !== 'demo-instant' && (
                <>
                  <div className="flex items-center gap-1">
                    <select
                      aria-label="Model"
                      value={isCustomModelInput ? '__custom__' : modelInput}
                      onChange={(e) => setModelInput(e.target.value === '__custom__' ? ' ' : e.target.value)}
                      className="min-w-0 flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                    >
                      <option value="">Default ({activeCfg?.model || 'default'})</option>
                      {selectedModels.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.featured ? '★ ' : ''}
                          {o.name}
                          {o.vision ? ' · vision' : ''}
                          {o.free ? ' · free' : ''}
                        </option>
                      ))}
                      <option value="__custom__">Custom model ID…</option>
                    </select>
                    <button
                      type="button"
                      title="Refresh available models from provider"
                      onClick={() => void loadProviderModels(selectedProvider, true)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingModelsFor === selectedProvider ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                  {isCustomModelInput && (
                    <input
                      type="text"
                      placeholder="Custom model ID"
                      value={modelInput.trim() === '' ? '' : modelInput}
                      onChange={(e) => setModelInput(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                    />
                  )}
                  {activeCfg?.requiresApiKey && (
                    <input
                      type="password"
                      placeholder={activeCfg?.hasApiKey ? 'A key is saved' : 'Paste your key; it is stored encrypted'}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                    />
                  )}
                </>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="flex-1 flex items-center justify-center gap-1.5 bg-sky-500 hover:bg-sky-400 text-white font-semibold py-1.5 rounded-lg transition-colors"
                >
                  {savedNotice ? <Check className="w-3.5 h-3.5" /> : null}
                  {savedNotice ? 'Saved' : 'Save'}
                </button>
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTestProvider()}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 font-medium border border-slate-700"
                >
                  {testing ? 'Testing…' : 'Test'}
                </button>
              </div>
              {testResult && (
                <div
                  className={`text-xs leading-snug px-2 py-1 rounded-lg border ${
                    testResult.ok
                      ? 'bg-slate-800 text-emerald-300 border-transparent'
                      : 'bg-slate-800 text-rose-300 border-transparent'
                  }`}
                >
                  {testResult.ok ? `✓ OK (${testResult.latencyMs}ms) — ` : '✗ '}
                  {testResult.message}
                </div>
              )}
              {activeCfg?.hasApiKey && selectedProvider !== 'demo-instant' && (
                <button
                  type="button"
                  onClick={() =>
                    void promoteProviderToTopOfFailover(selectedProvider, modelInput.trim() || activeCfg.model)
                  }
                  className="w-full flex items-center justify-center gap-1.5 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border border-sky-400/35 font-medium py-1.5 rounded-lg transition-colors"
                >
                  Use this model first
                </button>
              )}
            </form>
              {/* Free keys Launchpad */}
              <div className="panel-group space-y-2.5">
                <div className="font-semibold text-slate-200 flex items-center justify-between">
                  <span>Free keys</span>
                  <span className="text-xs font-mono text-emerald-300">
                    {freeKeyProviders.filter((p) => p.hasApiKey).length}/{freeKeyProviders.length} ready
                  </span>
                </div>
                {freeKeyProviders.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => select(p.id)}
                      className="text-left truncate text-slate-200 hover:text-sky-300 font-medium"
                    >
                      {p.name.replace(/\s*\(.*?\)/g, '')}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {p.hasApiKey ? (
                        <span className="text-xs font-mono text-emerald-300 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30">
                          Saved
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            select(p.id);
                            openPage(p.apiKeyUrl);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30"
                        >
                          Get key
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
    </div>
  );
};
