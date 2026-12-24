import React, { useEffect, useMemo, useState } from 'react';
import { ProviderId } from '../../shared/types';
import { FailoverChainPanel } from '../components/FailoverChainPanel';
import { LocalModelsPanel } from '../components/LocalModelsPanel';
import { McpPanel } from '../components/McpPanel';
import { MemoryPanel } from '../components/MemoryPanel';
import { NerdStatsPanel } from '../components/NerdStatsPanel';
import { SkillsLibraryPanel } from '../components/SkillsLibraryPanel';
import { SystemUpdatesPanel } from '../components/SystemUpdatesPanel';
import { VoiceTtsPanel } from '../components/VoiceTtsPanel';
import { openPage } from '../openPage';
import { PanelId, useChuteStore } from '../store/useChuteStore';
import { ActivityPanel } from './ActivityPanel';
import { AppearancePanel } from './AppearancePanel';
import { BehaviourPanel } from './BehaviourPanel';
import { Tabs } from './controls';
import { KeysPanel } from './KeysPanel';
import { ScreenPanel } from './ScreenPanel';

type Section = Exclude<PanelId, 'none'>;

const SECTIONS: Array<[Section, string]> = [
  ['activity', 'Activity'],
  ['behaviour', 'Behaviour'],
  ['appearance', 'Appearance'],
  ['voice', 'Voice'],
  ['models', 'Models'],
  ['knowledge', 'Knowledge'],
  ['system', 'System'],
  ['details', 'Details'],
];

/** Everything that can be changed, so it can be found by typing instead of by remembering where it lives. */
const INDEX: Array<[string, Section, string?]> = [
  ['Shortcuts', 'activity'], ['History, run again, edit, delete', 'activity'],
  ['Preview only, dry run, live control', 'behaviour'], ['Ask before sending, paying or deleting', 'behaviour'],
  ['Block dangerous commands, guardrails', 'behaviour'], ['Execution mode: hybrid, live stream, fast path', 'behaviour'],
  ['Check the result, verifier model', 'behaviour'], ['Most steps per task', 'behaviour'], ['Detail while working, verbosity', 'behaviour'],
  ['Orb style', 'appearance'], ['Shrink to the orb while working', 'appearance'], ['Captions on screen', 'appearance'],
  ['Voice engine and voice, text to speech', 'voice'], ['Speed, volume and pitch', 'voice'], ['Voice API key', 'voice'],
  ['Speech recognition engine, language', 'voice'], ['Interrupt by talking, barge-in', 'voice'], ['Hands-free conversation', 'voice'],
  ['Microphone sensitivity, silence', 'voice'], ['Sounds, chimes', 'voice'], ['Live transcript', 'voice'], ['Speak answers, voice feedback', 'voice'],
  ['Order of models, failover', 'models', 'order'], ['API keys', 'models', 'keys'], ['Choose or test a model', 'models', 'keys'],
  ['Models on this computer, Ollama', 'models', 'local'],
  ['Skills, learn an app, skill hub', 'knowledge', 'skills'], ['Memory', 'knowledge', 'memory'], ['Tools, MCP servers', 'knowledge', 'tools'],
  ['Control Chute from other programs, MCP server', 'knowledge', 'tools'],
  ['Updates', 'system'], ['Start at login', 'system'], ['Desktop and Start menu shortcuts', 'system'], ['Anonymous usage statistics', 'system'],
  ['Speed, tokens and traces', 'details', 'stats'], ['Controls Chute can see, clear marks', 'details', 'screen'],
];

export const Panel: React.FC<{ onEdit: (prompt: string) => void }> = ({ onEdit }) => {
  const s = useChuteStore();
  const section = s.expandedPanel as Section;
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Partial<Record<Section, string>>>({});
  const [keyFor, setKeyFor] = useState<ProviderId | undefined>();
  const modelsTab = (tab.models ?? 'order') as 'order' | 'keys' | 'local';
  const knowledgeTab = (tab.knowledge ?? 'skills') as 'skills' | 'memory' | 'tools';
  const detailsTab = (tab.details ?? 'stats') as 'stats' | 'screen';

  const { refreshLocalModels, refreshSystemStatus, refreshNerdStats, refreshMcp } = s;
  useEffect(() => {
    if (section === 'models' && modelsTab === 'local') void refreshLocalModels();
    if (section === 'system') void refreshSystemStatus();
    if (section === 'details' && detailsTab === 'stats') void refreshNerdStats();
    if (section === 'knowledge' && knowledgeTab === 'tools') void refreshMcp();
  }, [section, modelsTab, knowledgeTab, detailsTab, refreshLocalModels, refreshSystemStatus, refreshNerdStats, refreshMcp]);

  const hits = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? INDEX.filter(([name]) => words.every((w) => name.toLowerCase().includes(w))) : [];
  }, [query]);

  const go = (to: Section, sub?: string) => {
    if (sub) setTab((t) => ({ ...t, [to]: sub }));
    if (to !== section) s.setExpandedPanel(to);
    setQuery('');
  };

  return (
    <div className="chute-panel no-drag flex h-[440px] border-b border-slate-800">
      <nav aria-label="Sections" className="flex w-40 shrink-0 flex-col gap-0.5 border-r border-slate-800 p-3">
        <input type="search" aria-label="Find a setting" placeholder="Find a setting" className="field mb-2 w-full" value={query} onChange={(e) => setQuery(e.target.value)} />
        {SECTIONS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? 'page' : undefined}
            onClick={() => go(id)}
            className={`rounded-lg px-3 py-1.5 text-left text-sm ${section === id && !query ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-100'}`}
          >
            {name}
          </button>
        ))}
        {s.updateState?.currentVersion && <span className="mt-auto px-3 text-xs text-slate-400">Version {s.updateState.currentVersion}</span>}
      </nav>
      <div className="my-4 mr-2 min-w-0 flex-1 overflow-y-auto px-6 py-1">
        {query.trim() ? (
          <ul>
            {hits.map(([name, to, sub]) => (
              <li key={name}>
                <button type="button" onClick={() => go(to, sub)} className="flex w-full justify-between gap-4 rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-800">
                  {name}
                  <span className="text-slate-400">{SECTIONS.find(([id]) => id === to)?.[1]}</span>
                </button>
              </li>
            ))}
            {hits.length === 0 && <li className="py-2 text-sm text-slate-400">No setting matches “{query.trim()}”.</li>}
          </ul>
        ) : (
          <>
            {section === 'activity' && <ActivityPanel onEdit={onEdit} />}
            {section === 'behaviour' && <BehaviourPanel />}
            {section === 'appearance' && <AppearancePanel />}
            {section === 'voice' && (
              <VoiceTtsPanel
                settings={s.settings}
                voices={s.ttsVoices}
                providers={s.ttsProviders}
                isSpeaking={s.isSpeaking}
                lastNotice={s.lastTtsNotice}
                onUpdateSettings={s.updateSettings}
                onTestVoice={s.testVoice}
                onSaveTtsKey={s.setTtsApiKey}
                onOpenKeyPage={openPage}
                onStopSpeaking={s.stopSpeaking}
              />
            )}
            {section === 'models' && (
              <>
                <Tabs
                  label="Models"
                  value={modelsTab}
                  options={[['order', 'Order'], ['keys', 'Keys'], ['local', 'On this computer']]}
                  onChange={(v) => setTab((t) => ({ ...t, models: v }))}
                />
                {modelsTab === 'order' && (
                  <FailoverChainPanel
                    chain={s.failoverChain}
                    providers={s.providers}
                    autoFailover={s.settings.autoFailover}
                    onToggleAutoFailover={(autoFailover) => s.updateSettings({ autoFailover })}
                    onUpdateChain={s.setFailoverChain}
                    onResetChain={s.resetFailoverChain}
                    onGetKey={(providerId, url) => {
                      setKeyFor(providerId);
                      setTab((t) => ({ ...t, models: 'keys' }));
                      openPage(url || s.providers.find((p) => p.id === providerId)?.apiKeyUrl);
                    }}
                    providerModels={s.providerModels}
                    loadingModelsFor={s.loadingModelsFor}
                    onLoadModels={(pid, force) => void s.loadProviderModels(pid, force)}
                  />
                )}
                {modelsTab === 'keys' && <KeysPanel key={keyFor} initial={keyFor} />}
                {modelsTab === 'local' && (
                  <LocalModelsPanel
                    status={s.localModelStatus}
                    catalog={s.localModelCatalog}
                    downloadProgress={s.downloadProgress}
                    onRefresh={s.refreshLocalModels}
                    onDownload={s.downloadLocalModel}
                    onCancelDownload={s.cancelLocalModelDownload}
                    onDelete={s.deleteLocalModel}
                    onUse={s.useLocalModel}
                  />
                )}
              </>
            )}
            {section === 'knowledge' && (
              <>
                <Tabs
                  label="Knowledge"
                  value={knowledgeTab}
                  options={[['skills', 'Skills'], ['memory', 'Memory'], ['tools', 'Tools']]}
                  onChange={(v) => setTab((t) => ({ ...t, knowledge: v }))}
                />
                {knowledgeTab === 'skills' && (
                  <SkillsLibraryPanel
                    skills={s.skills}
                    hubSkills={s.hubSkills}
                    hubLoading={s.hubLoading}
                    learningApp={s.learningApp}
                    onToggleSkill={s.toggleSkill}
                    onDeleteSkill={s.deleteSkill}
                    onLearnApp={s.learnAppSkill}
                    onExportSkill={s.exportSkillJson}
                    onImportSkill={s.importSkillJson}
                    onSearchHub={s.searchSkillHub}
                    onPublishToHub={s.publishSkillToHub}
                    onInstallHubSkill={s.installHubSkill}
                  />
                )}
                {knowledgeTab === 'memory' && <MemoryPanel memories={s.memories} onAdd={s.addMemory} onDelete={s.deleteMemory} />}
                {knowledgeTab === 'tools' && (
                  <McpPanel
                    serverStatus={s.mcpServerStatus}
                    servers={s.mcpServers}
                    onConfigureServer={s.configureMcpServer}
                    onAddServer={s.addMcpServer}
                    onDeleteServer={s.deleteMcpServer}
                    onConnectServer={s.connectMcpServer}
                    onDisconnectServer={s.disconnectMcpServer}
                  />
                )}
              </>
            )}
            {section === 'system' && (
              <>
                <SystemUpdatesPanel
                  settings={s.settings}
                  updateState={s.updateState}
                  systemStatus={s.systemStatus}
                  onUpdateSettings={s.updateSettings}
                  onCheckUpdates={s.checkForUpdates}
                  onDownloadUpdate={s.downloadUpdate}
                  onInstallUpdate={s.installUpdateNow}
                  onSetLaunchAtStartup={s.setLaunchAtStartup}
                  onInstallShortcuts={s.installSystemShortcuts}
                />
                <button
                  type="button"
                  className="btn mt-4"
                  onClick={() => {
                    void s.updateSettings({ setupDone: false });
                    s.setExpandedPanel('none');
                  }}
                >
                  Check permissions, microphone and model
                </button>
              </>
            )}
            {section === 'details' && (
              <>
                <Tabs
                  label="Details"
                  value={detailsTab}
                  options={[['stats', 'Speed and tokens'], ['screen', 'What Chute sees']]}
                  onChange={(v) => setTab((t) => ({ ...t, details: v }))}
                />
                {detailsTab === 'stats' && (
                  <NerdStatsPanel nerdStats={s.nerdStats} metrics={s.metrics} capabilities={s.capabilities} onRefresh={s.refreshNerdStats} />
                )}
                {detailsTab === 'screen' && <ScreenPanel />}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
