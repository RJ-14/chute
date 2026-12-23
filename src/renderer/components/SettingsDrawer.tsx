import React, { useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Activity,
  Cpu,
  Check,
  Layers,
  HardDrive,
  ExternalLink,
  RefreshCw,
  Volume2,
  BookOpen,
  Brain,
  SlidersHorizontal,
  Plug,
} from 'lucide-react';
import { useChuteStore } from '../store/useChuteStore';
import { EXECUTION_MODES } from '../../shared/modes';
import { ProviderId, VerbosityLevel } from '../../shared/types';
import { FailoverChainPanel } from './FailoverChainPanel';
import { LocalModelsPanel } from './LocalModelsPanel';
import { VoiceTtsPanel } from './VoiceTtsPanel';
import { SkillsLibraryPanel } from './SkillsLibraryPanel';
import { MemoryPanel } from './MemoryPanel';
import { SystemUpdatesPanel } from './SystemUpdatesPanel';
import { NerdStatsPanel } from './NerdStatsPanel';
import { McpPanel } from './McpPanel';

type SettingsTab = 'failover' | 'skills' | 'mcp' | 'memory' | 'local' | 'providers' | 'voice' | 'system' | 'telemetry';

export const SettingsDrawer: React.FC = () => {
  const {
    settings,
    providers,
    failoverChain,
    memories,
    skills,
    hubSkills,
    hubLoading,
    learningApp,
    ttsVoices,
    ttsProviders,
    isSpeaking,
    lastTtsNotice,
    setTtsApiKey,
    stopSpeaking,
    localModelStatus,
    localModelCatalog,
    downloadProgress,
    capabilities,
    metrics,
    nerdStats,
    updateState,
    systemStatus,
    mcpServerStatus,
    mcpServers,
    updateSettings,
    refreshNerdStats,
    refreshMcp,
    configureMcpServer,
    addMcpServer,
    deleteMcpServer,
    connectMcpServer,
    disconnectMcpServer,
    checkForUpdates,
    downloadUpdate,
    installUpdateNow,
    refreshSystemStatus,
    setLaunchAtStartup,
    installSystemShortcuts,
    configureProvider,
    providerModels,
    loadingModelsFor,
    loadProviderModels,
    testProvider,
    promoteProviderToTopOfFailover,
    setFailoverChain,
    resetFailoverChain,
    addMemory,
    deleteMemory,
    toggleSkill,
    deleteSkill,
    learnAppSkill,
    exportSkillJson,
    importSkillJson,
    searchSkillHub,
    publishSkillToHub,
    installHubSkill,
    refreshLocalModels,
    downloadLocalModel,
    cancelLocalModelDownload,
    deleteLocalModel,
    useLocalModel,
    testVoice,
  } = useChuteStore();

  const [tab, setTab] = useState<SettingsTab>('failover');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(settings.activeProvider);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(null);

  const activeCfg = providers.find((p) => p.id === selectedProvider);
  const selectedModels = providerModels[selectedProvider] ?? [];
  const isCustomModelInput = modelInput !== '' && !selectedModels.some((o) => o.id === modelInput);

  React.useEffect(() => {
    if (tab === 'providers') {
      void loadProviderModels(selectedProvider);
      setTestResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, selectedProvider]);

  const handleTestProvider = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      if (apiKeyInput.trim()) {
        await configureProvider(selectedProvider, apiKeyInput.trim(), modelInput.trim() || undefined);
        setApiKeyInput('');
      }
      const res = await testProvider(selectedProvider, modelInput.trim() || undefined);
      setTestResult({ ok: res.ok, message: res.message, latencyMs: res.latencyMs });
    } finally {
      setTesting(false);
    }
  };
  const freeKeyProviders = providers.filter((p) => p.isFreeTier && p.requiresApiKey);

  const openProviderKeyPage = (url?: string) => {
    if (!url) return;
    if (window.chute?.openExternal) {
      window.chute.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleJumpToGetKey = (providerId: ProviderId, url?: string) => {
    setSelectedProvider(providerId);
    const found = providers.find((p) => p.id === providerId);
    setModelInput(found?.model || '');
    setTab('providers');
    openProviderKeyPage(url || found?.apiKeyUrl);
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    await configureProvider(
      selectedProvider,
      apiKeyInput.trim() || undefined,
      modelInput.trim() || undefined,
    );
    await updateSettings({ activeProvider: selectedProvider });
    setApiKeyInput('');
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'failover', label: 'Failover', icon: <Layers className="w-3 h-3" /> },
    { id: 'skills', label: 'Skills', icon: <BookOpen className="w-3 h-3" /> },
    { id: 'mcp', label: 'MCP', icon: <Plug className="w-3 h-3" /> },
    { id: 'memory', label: 'Memory', icon: <Brain className="w-3 h-3" /> },
    { id: 'local', label: 'Local AI', icon: <HardDrive className="w-3 h-3" /> },
    { id: 'providers', label: 'Keys', icon: <KeyRound className="w-3 h-3" /> },
    { id: 'voice', label: 'Voice', icon: <Volume2 className="w-3 h-3" /> },
    { id: 'system', label: 'System', icon: <SlidersHorizontal className="w-3 h-3" /> },
    { id: 'telemetry', label: 'Stats', icon: <Activity className="w-3 h-3" /> },
  ];

  return (
    <div className="no-drag mt-2.5 border-t border-slate-800/80 pt-2.5 flex flex-col gap-2.5">
      {/* Sub-tabs */}
      <div className="flex items-center gap-1 bg-slate-950/80 p-1 rounded-xl border border-slate-800/80">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              if (t.id === 'local') refreshLocalModels();
              if (t.id === 'system') refreshSystemStatus();
              if (t.id === 'telemetry') refreshNerdStats();
              if (t.id === 'mcp') refreshMcp();
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors ${
              tab === t.id
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="max-h-[420px] overflow-y-auto pr-1 space-y-2.5">
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[10px] text-amber-200/90">
          <span>
            <strong>Experimental Alpha:</strong> Chute can control your mouse, keyboard &amp; browser in LIVE mode. Use at your own risk — press <kbd className="font-mono px-1 rounded bg-black/40">Esc</kbd> anytime to stop.
          </span>
        </div>
        {tab === 'failover' && (
          <FailoverChainPanel
            chain={failoverChain}
            providers={providers}
            autoFailover={settings.autoFailover}
            onToggleAutoFailover={(autoFailover) => updateSettings({ autoFailover })}
            onUpdateChain={(chain) => setFailoverChain(chain)}
            onResetChain={() => resetFailoverChain()}
            onGetKey={(providerId, url) => handleJumpToGetKey(providerId, url)}
            providerModels={providerModels}
            loadingModelsFor={loadingModelsFor}
            onLoadModels={(pid, force) => void loadProviderModels(pid, force)}
          />
        )}

        {tab === 'skills' && (
          <SkillsLibraryPanel
            skills={skills}
            hubSkills={hubSkills}
            hubLoading={hubLoading}
            learningApp={learningApp}
            onToggleSkill={(id, enabled) => toggleSkill(id, enabled)}
            onDeleteSkill={(id) => deleteSkill(id)}
            onLearnApp={(appName, goalHint) => learnAppSkill(appName, goalHint)}
            onExportSkill={(id) => exportSkillJson(id)}
            onImportSkill={(json) => importSkillJson(json)}
            onSearchHub={(q, cat) => searchSkillHub(q, cat)}
            onPublishToHub={(id) => publishSkillToHub(id)}
            onInstallHubSkill={(sk) => installHubSkill(sk)}
          />
        )}

        {tab === 'memory' && (
          <MemoryPanel
            memories={memories}
            onAdd={(c, cat, scope) => addMemory(c, cat, scope)}
            onDelete={(id) => deleteMemory(id)}
          />
        )}

        {tab === 'local' && (
          <LocalModelsPanel
            status={localModelStatus}
            catalog={localModelCatalog}
            downloadProgress={downloadProgress}
            onRefresh={() => refreshLocalModels()}
            onDownload={(tag) => downloadLocalModel(tag)}
            onCancelDownload={(tag) => cancelLocalModelDownload(tag)}
            onDelete={(tag) => deleteLocalModel(tag)}
            onUse={(tag) => useLocalModel(tag)}
          />
        )}

        {tab === 'providers' && (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <form onSubmit={handleSaveProvider} className="space-y-2 bg-slate-900/70 p-3 rounded-xl border border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Configure Provider</span>
                {activeCfg?.health?.status === 'healthy' ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Healthy{activeCfg.health.lastLatencyMs ? ` · ${activeCfg.health.lastLatencyMs}ms` : ''}
                  </span>
                ) : activeCfg?.health?.status === 'cooldown' ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Cooldown
                  </span>
                ) : activeCfg?.health?.status === 'degraded' ? (
                  <span
                    title={activeCfg.health.lastError}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30"
                  >
                    Degraded
                  </span>
                ) : activeCfg?.health?.status === 'unconfigured' ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    Key needed
                  </span>
                ) : (activeCfg?.hasApiKey || (activeCfg && !activeCfg.requiresApiKey)) ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Ready
                  </span>
                ) : null}
              </div>

              <select
                aria-label="Active AI Provider"
                value={selectedProvider}
                onChange={(e) => {
                  const next = e.target.value as ProviderId;
                  setSelectedProvider(next);
                  const found = providers.find((p) => p.id === next);
                  setModelInput(found?.model || '');
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              {activeCfg?.keyHint && (
                <div className="text-[10px] text-slate-400 leading-snug">{activeCfg.keyHint}</div>
              )}

              {activeCfg?.apiKeyUrl && (
                <button
                  type="button"
                  onClick={() => openProviderKeyPage(activeCfg.apiKeyUrl)}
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
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                  )}
                  {activeCfg?.requiresApiKey && (
                    <input
                      type="password"
                      placeholder={activeCfg?.hasApiKey ? '•••••••• (saved in OS keychain)' : 'Paste API key here (OS keychain)'}
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                  )}
                </>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="flex-1 flex items-center justify-center gap-1.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold py-1.5 rounded-lg transition-colors"
                >
                  {savedNotice ? <Check className="w-3.5 h-3.5" /> : null}
                  {savedNotice ? 'Saved' : 'Save Key / Model'}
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
                  className={`text-[10px] leading-snug px-2 py-1 rounded-lg border ${
                    testResult.ok
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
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
                  className="w-full flex items-center justify-center gap-1.5 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 border border-violet-400/35 font-medium py-1.5 rounded-lg transition-colors"
                >
                  Put #1 in Failover Chain
                </button>
              )}
            </form>

            <div className="space-y-2.5">
              {/* Quick Free API Keys Launchpad */}
              <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-1.5">
                <div className="font-semibold text-slate-200 flex items-center justify-between">
                  <span>Quick Free API Keys</span>
                  <span className="text-[10px] font-mono text-emerald-300">
                    {freeKeyProviders.filter((p) => p.hasApiKey).length}/{freeKeyProviders.length} ready
                  </span>
                </div>
                {freeKeyProviders.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 bg-slate-950/70 px-2 py-1.5 rounded-lg border border-slate-800/80"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProvider(p.id);
                        setModelInput(p.model);
                      }}
                      className="text-left truncate text-slate-200 hover:text-sky-300 font-medium"
                    >
                      {p.name.replace(/\s*\(.*?\)/g, '')}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {p.hasApiKey ? (
                        <span className="text-[10px] font-mono text-emerald-300 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30">
                          Saved
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleJumpToGetKey(p.id, p.apiKeyUrl)}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30"
                        >
                          Get Key
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
                <div className="font-semibold text-slate-200">Supervisor Verifier & Controls</div>
                <label className="flex items-center justify-between cursor-pointer text-slate-300">
                  <span>Auto-Verify & Steer Until Done</span>
                  <input
                    type="checkbox"
                    checked={settings.verifierEnabled}
                    onChange={(e) => updateSettings({ verifierEnabled: e.target.checked })}
                    className="accent-sky-400"
                  />
                </label>
                {settings.verifierEnabled && (
                  <div className="grid grid-cols-12 gap-1.5 items-center">
                    <select
                      aria-label="Verifier Model"
                      value={settings.verifierProvider}
                      onChange={(e) =>
                        updateSettings({ verifierProvider: e.target.value as ProviderId | 'auto' })
                      }
                      className="col-span-8 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100"
                    >
                      <option value="auto">Verifier: Auto (Distinct Model)</option>
                      {providers
                        .filter((p) => p.id !== 'demo-instant')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            Verifier: {p.name.replace(/\s*\(.*?\)/g, '')}
                          </option>
                        ))}
                    </select>
                    <label className="col-span-4 flex items-center justify-end gap-1 text-[10px] text-slate-400">
                      <span>Max</span>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        value={settings.maxAgentSteps}
                        onChange={(e) =>
                          updateSettings({
                            maxAgentSteps: Math.max(2, Math.min(20, Number(e.target.value) || 12)),
                          })
                        }
                        className="w-11 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-center font-mono text-slate-100"
                      />
                    </label>
                  </div>
                )}
                <label className="flex items-center justify-between cursor-pointer text-slate-300">
                  <span>Verbosity Level</span>
                  <select
                    aria-label="Verbosity Level"
                    value={settings.verbosity}
                    onChange={(e) => updateSettings({ verbosity: e.target.value as VerbosityLevel })}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-[11px] text-slate-100"
                  >
                    <option value="minimal">Minimal</option>
                    <option value="normal">Normal</option>
                    <option value="detailed">Detailed Trace</option>
                  </select>
                </label>
                <label className="flex items-center justify-between cursor-pointer text-slate-300">
                  <span>Dry-Run Preview (no real clicks)</span>
                  <input
                    type="checkbox"
                    checked={settings.dryRun}
                    onChange={(e) => updateSettings({ dryRun: e.target.checked })}
                    className="accent-sky-400"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer text-slate-300">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Safety Guardrails
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.guardrailsEnabled}
                    onChange={(e) => updateSettings({ guardrailsEnabled: e.target.checked })}
                    className="accent-emerald-400"
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {tab === 'voice' && (
          <VoiceTtsPanel
            settings={settings}
            voices={ttsVoices}
            providers={ttsProviders}
            isSpeaking={isSpeaking}
            lastNotice={lastTtsNotice}
            onUpdateSettings={(patch) => updateSettings(patch)}
            onTestVoice={(provider, voice, rate) => testVoice(provider, voice, rate)}
            onSaveTtsKey={(provider, key) => setTtsApiKey(provider, key)}
            onOpenKeyPage={(url) => openProviderKeyPage(url)}
            onStopSpeaking={() => stopSpeaking()}
          />
        )}

        {tab === 'mcp' && (
          <McpPanel
            serverStatus={mcpServerStatus}
            servers={mcpServers}
            onConfigureServer={configureMcpServer}
            onAddServer={addMcpServer}
            onDeleteServer={deleteMcpServer}
            onConnectServer={connectMcpServer}
            onDisconnectServer={disconnectMcpServer}
          />
        )}

        {tab === 'system' && (
          <SystemUpdatesPanel
            settings={settings}
            updateState={updateState}
            systemStatus={systemStatus}
            onUpdateSettings={updateSettings}
            onCheckUpdates={checkForUpdates}
            onDownloadUpdate={downloadUpdate}
            onInstallUpdate={installUpdateNow}
            onSetLaunchAtStartup={setLaunchAtStartup}
            onInstallShortcuts={installSystemShortcuts}
          />
        )}

        {tab === 'telemetry' && (
          <NerdStatsPanel
            nerdStats={nerdStats}
            metrics={metrics}
            capabilities={capabilities}
            onRefresh={refreshNerdStats}
          />
        )}
      </div>
    </div>
  );
};
