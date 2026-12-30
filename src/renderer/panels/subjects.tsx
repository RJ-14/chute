import React, { useEffect, useState } from 'react';
import { describeAction, lasted } from '../../shared/describe';
import { ChuteSkill, LearnedTask, MemoryCategory, MemoryItem, ProviderId, SessionRecord } from '../../shared/types';
import { FailoverChainPanel } from '../components/FailoverChainPanel';
import { LocalModelsPanel } from '../components/LocalModelsPanel';
import { McpPanel } from '../components/McpPanel';
import { NerdStatsPanel } from '../components/NerdStatsPanel';
import { SkillsLibraryPanel, ShareSkillCard } from '../components/SkillsLibraryPanel';
import { SystemUpdatesPanel } from '../components/SystemUpdatesPanel';
import { VoiceTtsPanel } from '../components/VoiceTtsPanel';
import { SaveShortcut } from '../hud/SaveShortcut';
import { SetupCard } from '../hud/SetupCard';
import { openPage } from '../openPage';
import { PanelId, useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';
import { accountStops } from './accounts';
import { answerStops, automationStops } from './automations';
import { KeysPanel } from './KeysPanel';
import { MicFilterPanel } from './MicFilterPanel';
import { AwakeSetting, extensionStops } from './extensions';
import { networkStops } from './network';
import { factStop, ownOf, SORT } from './facts';
import { memberStops } from './members';
import { OWNER, SHARED } from '../../shared/people';
import { ScreenPanel } from './ScreenPanel';

type Store = ReturnType<typeof useChuteStore.getState>;
interface Subject {
  title: string;
  empty?: string;
  stops: Stop[];
}

const when = (at: number): string => {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
};
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** The start of a long text and what else is in it. Undefined when the text is short enough to show whole. */
export function outline(text: string): { start: string; headings: string[] } | undefined {
  if (text.length <= 600) return undefined;
  const headings = [...text.matchAll(/^#{1,4}\s+(.+)$/gm)].map((m) => m[1].trim());
  const first = text.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !p.startsWith('#')) ?? '';
  return { start: first.length > 400 ? `${first.slice(0, 400).replace(/\s+\S*$/, '')}…` : first, headings };
}

const Text: React.FC<{ children: string }> = ({ children }) => <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{children}</p>;

/* ---------------------------------------------------------------- what Chute did */

const STATUS: Record<string, string> = { executed: 'It worked', failed: 'It did not work', blocked: 'It was blocked', simulated: 'Only a preview' };

const Task: React.FC<{ session: SessionRecord; onEdit: (prompt: string) => void }> = ({ session, onEdit }) => {
  const { sessionDetails, loadSessionDetails, sendCommand, deleteSession, setExpandedPanel, run } = useChuteStore();
  const details = sessionDetails[session.id];
  useEffect(() => void loadSessionDetails(session.id), [session.id, loadSessionDetails]);
  const prompt = session.fullPrompt || session.title;
  const answer = details?.interactions.filter((i) => i.role === 'assistant').at(-1)?.content ?? (run?.outcome?.sessionId === session.id ? run.outcome.text : undefined);
  return (
    <div className="space-y-3">
      {prompt !== session.title && <p className="whitespace-pre-wrap text-[13px] text-slate-400">{prompt}</p>}
      {answer && <Text>{answer}</Text>}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          className="btn"
          onClick={() => {
            setExpandedPanel('none');
            void sendCommand(prompt, {});
          }}
        >
          Run again
        </button>
        <button type="button" className="btn-quiet" onClick={() => onEdit(prompt)}>
          Edit first
        </button>
        <SaveShortcut run={{ sessionId: session.id, prompt }} />
        <button type="button" className="btn-quiet" onClick={() => void deleteSession(session.id)}>
          Delete
        </button>
      </div>
    </div>
  );
};

function did(s: Store, onEdit: (prompt: string) => void): Subject {
  const saved: Stop = {
    id: 'shortcuts',
    title: 'Shortcuts',
    note: 'Tasks you gave a name',
    items: s.shortcuts.map((k) => ({
      id: k.id,
      title: k.name,
      note: k.prompt,
      body: (
        <div className="space-y-3">
          <Text>{k.prompt}</Text>
          <div className="flex gap-1">
            <button
              type="button"
              className="btn"
              onClick={() => {
                s.setExpandedPanel('none');
                void s.sendCommand(k.prompt, { shortcutId: k.id });
              }}
            >
              Run
            </button>
            <button type="button" className="btn-quiet" onClick={() => void s.deleteShortcut(k.id)}>
              Remove
            </button>
          </div>
        </div>
      ),
    })),
  };
  return {
    title: 'What Chute did',
    empty: 'Your tasks will be listed here.',
    stops: [
      ...(s.shortcuts.length ? [saved] : []),
      ...s.sessions.map((t) => ({
        id: t.id,
        title: t.title,
        note: t.askedBy ? `${t.askedBy}, ${when(t.updatedAt)}` : when(t.updatedAt),
        words: `${t.fullPrompt ?? ''} ${t.askedBy ?? ''}`,
        body: <Task key={t.id} session={t} onEdit={onEdit} />,
        items: s.sessionDetails[t.id]?.actions.map((a) => {
          const problem = a.status === 'failed' || a.status === 'blocked';
          return {
            id: a.id,
            title: describeAction(a.payload),
            note: problem ? STATUS[a.status] : undefined,
            problem,
            body: (
              <div className="space-y-3">
                <Text>{`${STATUS[a.status] ?? capital(a.status)}${a.error ? `: ${a.error}` : ''}. It took ${a.durationMs} ms.`}</Text>
                <p className="text-[13px] text-slate-400">Exactly what was done, at {when(a.createdAt)}</p>
                <pre className="whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-3 text-[13px] text-slate-300">{JSON.stringify(a.payload, null, 2)}</pre>
              </div>
            ),
          };
        }),
      })),
    ],
  };
}

/* ---------------------------------------------------------------- skills */

const KIND: Record<string, string> = { creative: 'Creative', game: 'Games', productivity: 'Office and planning', dev: 'Developing', browser: 'In the browser', system: 'The computer' };

const Skill: React.FC<{ skill: ChuteSkill; start: string; headings: string[] }> = ({ skill, start, headings }) => {
  const {
    toggleSkill,
    deleteSkill,
    exportSkillJson,
    openSharePreview,
    pendingSharePreview,
    dismissSharePreview,
    publishSkillToHub,
    settings,
    updateSettings,
    hubAccount,
    refreshHubAccount,
    hubLogin,
    hubSignup,
    hubLogout,
    hubStartBrowserLogin,
    hubPollBrowserLogin,
  } = useChuteStore();
  const [said, setSaid] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-[15px]">{skill.description}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
        {skill.priority !== undefined && <span className="rounded bg-slate-800 px-2 py-0.5">Priority {skill.priority}/100</span>}
        {(skill.steps?.length ?? 0) > 0 && <span className="rounded bg-slate-800 px-2 py-0.5">{skill.steps!.length} workflow steps</span>}
        {skill.authorHandle && <span className="rounded bg-slate-800 px-2 py-0.5">@{skill.authorHandle}</span>}
      </div>
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" role="switch" className="switch" checked={skill.enabled} onChange={(e) => void toggleSkill(skill.id, e.target.checked)} />
        Use this in {skill.appName}
      </label>
      {start && <Text>{start}</Text>}
      {skill.steps && skill.steps.length > 0 && (
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-200">
          {skill.steps.map((st, i) => (
            <li key={st.id || i}>
              <span className="font-semibold">{st.title}:</span> {st.instruction}
              <span className="ml-1.5 text-xs text-slate-400">
                {[
                  st.waitBeforeMs ? `wait ${st.waitBeforeMs}ms before` : '',
                  st.waitAfterMs ? `wait ${st.waitAfterMs}ms after` : '',
                  st.retries ? `retries ×${st.retries}` : '',
                  st.requiresConfirm ? 'confirm' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ol>
      )}
      {headings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-300">
          {headings.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      )}
      {skill.shortcuts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {skill.shortcuts.map((k, i) => (
            <React.Fragment key={i}>
              <dt className="text-slate-400">{k.keys}</dt>
              <dd>{k.action}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
      {pendingSharePreview && pendingSharePreview.skillId === skill.id && (
        <ShareSkillCard
          preview={pendingSharePreview}
          shareByDefault={settings.shareLearnedSkills !== false}
          onToggleShareByDefault={(enabled) => updateSettings({ shareLearnedSkills: enabled })}
          account={hubAccount}
          authProps={{
            onRefresh: refreshHubAccount,
            onLogin: hubLogin,
            onSignup: hubSignup,
            onLogout: hubLogout,
            onStartBrowser: hubStartBrowserLogin,
            onPollBrowser: hubPollBrowserLogin,
          }}
          onPublish={async (id, overrides) => {
            const res = await publishSkillToHub(id, overrides);
            if (res.ok) setSaid('Shared.');
            return res;
          }}
          onDismiss={dismissSharePreview}
        />
      )}
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          className="btn-quiet -ml-3"
          onClick={() =>
            void exportSkillJson(skill.id)
              .then((json) => navigator.clipboard.writeText(json))
              .then(() => setSaid('Copied.'), () => setSaid('Copying did not work.'))
          }
        >
          Copy as text
        </button>
        <button
          type="button"
          className="btn-quiet"
          title="Review & share to Skill Hub (personal data is never shared)"
          onClick={() => void openSharePreview(skill.id)}
        >
          Share to Skill Hub
        </button>
        {skill.source !== 'builtin' && (
          <button type="button" className="btn-quiet" onClick={() => void deleteSkill(skill.id)}>
            Delete
          </button>
        )}
        {said && <span role="status" className="text-[13px] text-slate-400">{said}</span>}
      </div>
    </div>
  );
};

function skills(s: Store): Subject {
  const library = (only: 'hub' | 'learn') => (
    <SkillsLibraryPanel
      only={only}
      hubSkills={s.hubSkills}
      hubLoading={s.hubLoading}
      hubAccount={s.hubAccount}
      pendingSharePreview={s.pendingSharePreview}
      shareByDefault={s.settings.shareLearnedSkills !== false}
      learningApp={s.learningApp}
      onToggleShareByDefault={(enabled) => s.updateSettings({ shareLearnedSkills: enabled })}
      onRefreshHubAccount={s.refreshHubAccount}
      onHubLogin={s.hubLogin}
      onHubSignup={s.hubSignup}
      onHubLogout={s.hubLogout}
      onHubStartBrowserLogin={s.hubStartBrowserLogin}
      onHubPollBrowserLogin={s.hubPollBrowserLogin}
      onLearnApp={s.learnAppSkill}
      onSaveSkill={s.saveSkill}
      onImportSkill={s.importSkillJson}
      onSearchHub={s.searchSkillHub}
      onStarHubSkill={s.starHubSkill}
      onPublishSkill={s.publishSkillToHub}
      onDismissSharePreview={s.dismissSharePreview}
      onInstallHubSkill={s.installHubSkill}
    />
  );
  const kinds = [...new Set(s.skills.map((k) => k.category))];
  return {
    title: 'Skills',
    stops: [
      ...kinds.map((kind) => {
        const own = s.skills.filter((k) => k.category === kind);
        return {
          id: kind,
          title: KIND[kind] ?? capital(kind),
          note: own.map((k) => k.name).join(', '),
          items: own.map((k) => {
            const short = outline(k.instructions);
            return {
              id: k.id,
              title: k.name,
              words: `${k.appName} ${k.slug}`,
              note: k.enabled ? k.description : `Off. ${k.description}`,
              body: <Skill key={k.id} skill={k} start={short?.start ?? k.instructions} headings={short?.headings ?? []} />,
              items: short && [{ id: 'all', title: 'All of the text', body: <Text>{k.instructions}</Text> }],
            };
          }),
        };
      }),
      { id: 'find', title: 'Find more', words: 'hub community', note: 'Skills other people made', body: library('hub') },
      { id: 'learn', title: 'Learn an app or import', note: 'From the app in front of you, or from text', body: library('learn') },
    ],
  };
}

/* ---------------------------------------------------------------- what Chute knows */

const NewFact: React.FC = () => {
  const { addMemory } = useChuteStore();
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [app, setApp] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!content.trim()) return;
        void addMemory(content.trim(), category, app.trim() || undefined).then(() => {
          setContent('');
          setSaved(true);
        });
      }}
    >
      <input type="text" aria-label="Something to remember" placeholder="Something to remember" className="field w-full" value={content} onChange={(e) => (setContent(e.target.value), setSaved(false))} />
      <div className="flex gap-2">
        <select aria-label="What kind" className="field" value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
          {Object.entries(SORT).map(([id, name]) => (
            <option key={id} value={id}>
              {capital(name)}
            </option>
          ))}
        </select>
        <input type="text" aria-label="Only for this app" placeholder="Only for this app" className="field min-w-0 flex-1" value={app} onChange={(e) => setApp(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={!content.trim()}>
          Save
        </button>
      </div>
      {saved && <p role="status" className="text-[13px] text-slate-400">Saved.</p>}
    </form>
  );
};

function known(s: Store): Subject {
  const learned = (t: LearnedTask): Stop => ({
    id: t.id,
    title: t.goal,
    note: `${t.steps.length} ${t.steps.length === 1 ? 'step' : 'steps'}`,
    words: t.steps.join(' '),
    body: (
      <div className="space-y-3">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {t.steps.map((step, i) => (
            <li key={i} className="break-words">{step}</li>
          ))}
        </ol>
        <p className="text-[13px] text-slate-400">
          {t.runs > 1 ? `It took ${lasted(t.firstMs)} the first time, ${lasted(t.lastMs)} the last time.` : `It took ${lasted(t.firstMs)}. The next time Chute starts from these steps.`} Kept on this computer; a model gets them when you ask for this or something like it.
        </p>
        <button type="button" className="btn" onClick={() => void s.forgetLearned(t.id)}>
          Forget this
        </button>
      </div>
    ),
  });
  const about = (id: string, title: string, facts: MemoryItem[]): Stop => ({ id, title, note: facts.length === 1 ? '1 thing' : `${facts.length} things`, items: facts.map(factStop) });
  // What others told Chute is on their own page.
  const memories = s.memories.filter((m) => m.of === SHARED || ownOf([m], OWNER).length > 0);
  const learnedTasks = s.learnedTasks.filter((t) => !t.by);
  const apps = [...new Set(memories.flatMap((m) => (m.appScope ? [m.appScope] : [])))];
  const general = memories.filter((m) => !m.appScope);
  return {
    title: 'What Chute knows',
    stops: [
      ...(general.length ? [about('general', 'You and your work', general)] : []),
      ...apps.map((app) => about(`app:${app}`, app, memories.filter((m) => m.appScope === app))),
      ...(learnedTasks.length ? [{ id: 'learned', title: 'Tasks it learned', note: 'Only the steps that worked', items: learnedTasks.map(learned) }] : []),
      ...answerStops(s),
      { id: 'add', title: 'Add something', note: 'Or just say “remember that…”', body: <NewFact /> },
    ],
  };
}

/* ---------------------------------------------------------------- tools, models, computer */

function tools(s: Store): Subject {
  const state = { connected: 'Connected', connecting: 'Connecting', disconnected: 'Not connected', error: 'Not working' };
  return {
    title: 'Connected tools',
    stops: [
      ...s.mcpServers.map((m) => ({
        id: m.config.id,
        title: m.config.name,
        problem: m.status === 'error',
        note: m.status === 'connected' ? `${m.tools.length} tools` : state[m.status],
        body: (
          <div className="space-y-3 text-sm">
            <p>
              {state[m.status]}
              {m.error ? `: ${m.error}` : '.'}
            </p>
            {m.status === 'connected' ? (
              <button type="button" className="btn" onClick={() => void s.disconnectMcpServer(m.config.id)}>
                Disconnect
              </button>
            ) : (
              <button type="button" className="btn" disabled={m.status === 'connecting'} onClick={() => void s.connectMcpServer(m.config.id)}>
                Connect
              </button>
            )}
          </div>
        ),
        items: m.tools.map((t) => ({
          id: t.name,
          title: t.name.replace(/[_-]+/g, ' '),
          note: t.description,
          body: (
            <div className="space-y-3">
              <Text>{t.description ?? 'This tool has no description.'}</Text>
              {t.inputSchema && <pre className="whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-3 text-[13px] text-slate-300">{JSON.stringify(t.inputSchema, null, 2)}</pre>}
            </div>
          ),
        })),
      })),
      {
        id: 'manage',
        title: 'Add or change',
        note: 'Also: let other programs use Chute',
        words: 'mcp server port',
        body: (
          <McpPanel
            serverStatus={s.mcpServerStatus}
            servers={s.mcpServers}
            onConfigureServer={s.configureMcpServer}
            onAddServer={s.addMcpServer}
            onDeleteServer={s.deleteMcpServer}
            onConnectServer={s.connectMcpServer}
            onDisconnectServer={s.disconnectMcpServer}
          />
        ),
      },
    ],
  };
}

function thinking(s: Store, keyFor: ProviderId | undefined, setKeyFor: (id: ProviderId) => void): Subject {
  const first = s.failoverChain.find((e) => e.enabled);
  return {
    title: 'Thinking and voice',
    stops: [
      {
        id: 'order',
        title: 'Which model thinks',
        note: first ? `${first.label ?? first.model} first` : undefined,
        words: 'order failover',
        body: (
          <FailoverChainPanel
            chain={s.failoverChain}
            providers={s.providers}
            autoFailover={s.settings.autoFailover}
            onToggleAutoFailover={(autoFailover) => s.updateSettings({ autoFailover })}
            onUpdateChain={s.setFailoverChain}
            onResetChain={s.resetFailoverChain}
            onGetKey={(providerId, url) => {
              setKeyFor(providerId);
              s.openAt('thinking', ['keys']);
              openPage(url || s.providers.find((p) => p.id === providerId)?.apiKeyUrl);
            }}
            providerModels={s.providerModels}
            loadingModelsFor={s.loadingModelsFor}
            onLoadModels={(pid, force) => void s.loadProviderModels(pid, force)}
          />
        ),
      },
      { id: 'keys', title: 'Models and keys', note: 'Choose and test a model', words: 'api provider', body: <KeysPanel key={keyFor} initial={keyFor} /> },
      {
        id: 'local',
        title: 'Models on this computer',
        note: 'Free and private, with Ollama',
        body: (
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
        ),
      },
      {
        id: 'microphone',
        title: 'How Chute hears you',
        note: 'Filters for the microphone',
        words: 'mic filter noise echo gate room television headset sound microfoon ruis geluid',
        body: <MicFilterPanel />,
      },
      {
        id: 'voice',
        title: 'Voice and listening',
        note: 'Voices, interrupting, language',
        words: 'speech speed volume pitch chimes hands-free transcript',
        body: (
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
        ),
      },
    ],
  };
}

function computer(s: Store): Subject {
  return {
    title: 'This computer',
    stops: [
      {
        id: 'updates',
        title: 'Updates and starting up',
        note: s.updateState?.currentVersion && `Version ${s.updateState.currentVersion}`,
        words: 'login desktop start menu usage statistics',
        body: (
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
        ),
      },
      { id: 'awake', title: 'Keep the screen on while plugged in', note: s.settings.stayAwake ? 'On' : 'Off', words: 'sleep lock awake display', body: <AwakeSetting /> },
      { id: 'checks', title: 'Does everything work?', note: 'Permissions, microphone and model', words: 'test check access', body: <SetupCard /> },
      { id: 'stats', title: 'Speed and tokens', words: 'traces', body: <NerdStatsPanel nerdStats={s.nerdStats} metrics={s.metrics} capabilities={s.capabilities} onRefresh={s.refreshNerdStats} /> },
      { id: 'screen', title: 'What Chute sees', note: 'In the window in front', words: 'controls marks', body: <ScreenPanel /> },
      { id: 'tour', title: 'Show me around', onOpen: () => s.applyIntent({ kind: 'tour', label: '' }) },
    ],
  };
}

/** What a subject consists of right now. */
export function useSubject(panel: PanelId, onEdit: (prompt: string) => void): Subject {
  const s = useChuteStore();
  const [keyFor, setKeyFor] = useState<ProviderId | undefined>();
  const { refreshLocalModels, refreshSystemStatus, refreshNerdStats, refreshMcp, loadAnswers, loadLearned, askNetwork, loadPermissions } = s;
  useEffect(() => {
    if (panel === 'thinking') void refreshLocalModels();
    if (panel === 'computer') {
      void refreshSystemStatus();
      void refreshNerdStats();
    }
    if (panel === 'tools') void refreshMcp();
    if (panel === 'network') {
      void loadPermissions();
      void askNetwork({ do: 'listen' });
    }
    if (panel === 'known') {
      void loadAnswers();
      void loadLearned();
    }
  }, [panel, loadAnswers, loadLearned, refreshLocalModels, refreshSystemStatus, refreshNerdStats, refreshMcp, askNetwork, loadPermissions]);

  switch (panel) {
    case 'did':
      return did(s, onEdit);
    case 'skills':
      return skills(s);
    case 'known':
      return known(s);
    case 'network':
      return { title: 'My network', stops: networkStops(s) };
    case 'extensions':
      return { title: 'Extensions', stops: extensionStops(s) };
    case 'people':
      return { title: 'People', stops: memberStops(s) };
    case 'automations':
      return { title: 'Automations', empty: 'Say “remind me in an hour” or “every day at 20:00, ask how I feel”.', stops: automationStops(s) };
    case 'accounts':
      return { title: 'Accounts', stops: accountStops(s) };
    case 'tools':
      return tools(s);
    case 'thinking':
      return thinking(s, keyFor, setKeyFor);
    case 'computer':
      return computer(s);
    default:
      return { title: '', stops: [] };
  }
}
