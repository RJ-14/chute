import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Download,
  Search,
  FileDown,
  Star,
  ShieldCheck,
  LogIn,
  LogOut,
  ExternalLink,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Layers,
  Share2,
} from 'lucide-react';
import {
  ChuteSkill,
  SkillCategory,
  SkillHubAccountState,
  SkillHubUser,
  SkillSharePreview,
  SkillStep,
} from '../../shared/types';

export interface HubSearchOpts {
  platform?: 'all' | 'darwin' | 'win32' | 'linux';
  sort?: 'popular' | 'stars' | 'newest';
  tag?: string;
}

interface SkillHubAuthBoxProps {
  account: SkillHubAccountState | null;
  onRefresh: () => Promise<void>;
  onLogin: (identifier: string, password: string) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  onSignup: (email: string, handle: string, displayName: string, password: string) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  onLogout: () => Promise<void>;
  onStartBrowser: () => Promise<{ ok: boolean; code?: string; pollToken?: string; verificationUrl?: string; expiresAt?: number; error?: string }>;
  onPollBrowser: (code: string, pollToken: string) => Promise<{ ok: boolean; status: 'pending' | 'approved' | 'expired'; user?: SkillHubUser; error?: string }>;
  compact?: boolean;
}

export const SkillHubAuthBox: React.FC<SkillHubAuthBoxProps> = ({
  account,
  onRefresh,
  onLogin,
  onSignup,
  onLogout,
  onStartBrowser,
  onPollBrowser,
  compact,
}) => {
  const [openForm, setOpenForm] = useState<'none' | 'login' | 'signup'>('none');
  const [identifier, setIdentifier] = useState('');
  const [handle, setHandle] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState<{ code: string; pollToken: string; url: string } | null>(null);
  const checkedRef = useRef(false);

  useEffect(() => {
    if (!checkedRef.current && account === null) {
      checkedRef.current = true;
      void onRefresh();
    }
  }, [account, onRefresh]);

  useEffect(() => {
    if (!device) return;
    let active = true;
    const timer = window.setInterval(() => {
      void onPollBrowser(device.code, device.pollToken).then((res) => {
        if (!active) return;
        if (res.status === 'approved') {
          setDevice(null);
          setOpenForm('none');
        } else if (res.status === 'expired') {
          setDevice(null);
          setError('Browser sign-in code expired. Try again.');
        }
      });
    }, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [device, onPollBrowser]);

  const startBrowser = async () => {
    setError('');
    setBusy(true);
    const res = await onStartBrowser();
    setBusy(false);
    if (!res.ok || !res.code || !res.pollToken || !res.verificationUrl) {
      setError(res.error || 'Could not start browser sign-in.');
      return;
    }
    setDevice({ code: res.code, pollToken: res.pollToken, url: res.verificationUrl });
  };

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const res =
      openForm === 'signup'
        ? await onSignup(identifier, handle, displayName || handle, password)
        : await onLogin(identifier, password);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Sign-in failed.');
      return;
    }
    setPassword('');
    setOpenForm('none');
  };

  if (account?.signedIn && account.user) {
    return (
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-full bg-sky-500/20 text-sky-300 font-semibold flex items-center justify-center shrink-0">
            {account.user.displayName.slice(0, 1).toUpperCase()}
          </span>
          <div className="truncate">
            <span className="font-semibold text-slate-100">{account.user.displayName}</span>{' '}
            <span className="text-slate-400 font-mono">@{account.user.handle}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onLogout()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
        >
          <LogOut className="w-3 h-3" />
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5 space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-slate-300">
          {compact
            ? 'Sign in to Skill Hub to share or star skills.'
            : 'Sign in to Skill Hub to publish learned skills and star favorites.'}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void startBrowser()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold"
          >
            <ExternalLink className="w-3 h-3" />
            Browser sign in
          </button>
          <button
            type="button"
            onClick={() => setOpenForm((f) => (f === 'login' ? 'none' : 'login'))}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <LogIn className="w-3 h-3" />
            Email
          </button>
          <button
            type="button"
            onClick={() => setOpenForm((f) => (f === 'signup' ? 'none' : 'signup'))}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            Sign up
          </button>
        </div>
      </div>

      {device && (
        <div className="bg-slate-950 border border-sky-500/40 rounded-lg p-2.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-slate-300">Approve this code in your browser:</div>
            <div className="font-mono text-base tracking-widest text-sky-300 font-semibold">{device.code}</div>
          </div>
          <button
            type="button"
            onClick={() => setDevice(null)}
            className="px-2 py-1 rounded bg-slate-800 text-slate-400 hover:text-slate-200"
          >
            Cancel
          </button>
        </div>
      )}

      {error && <div className="text-rose-400">{error}</div>}

      {openForm !== 'none' && (
        <form onSubmit={submitForm} className="space-y-1.5 pt-1 border-t border-slate-800">
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type={openForm === 'signup' ? 'email' : 'text'}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={openForm === 'signup' ? 'Email address' : 'Email or handle'}
              required
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 placeholder:text-slate-500"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (8+ chars)"
              minLength={8}
              required
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 placeholder:text-slate-500"
            />
          </div>
          {openForm === 'signup' && (
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                placeholder="Handle (e.g. your-name)"
                required
                className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Display name"
                className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-slate-100 placeholder:text-slate-500"
              />
            </div>
          )}
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setOpenForm('none')}
              className="px-2 py-1 rounded-lg text-slate-400 hover:text-slate-200"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold"
            >
              {busy ? 'Working…' : openForm === 'signup' ? 'Create account' : 'Sign in'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

interface ShareSkillCardProps {
  preview: SkillSharePreview;
  shareByDefault: boolean;
  onToggleShareByDefault: (enabled: boolean) => Promise<void>;
  account: SkillHubAccountState | null;
  authProps: Omit<SkillHubAuthBoxProps, 'account' | 'compact'>;
  onPublish: (
    id: string,
    overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
  ) => Promise<{ ok: boolean; needsAuth?: boolean; error?: string }>;
  onDismiss: () => void;
}

export const ShareSkillCard: React.FC<ShareSkillCardProps> = ({
  preview,
  shareByDefault,
  onToggleShareByDefault,
  account,
  authProps,
  onPublish,
  onDismiss,
}) => {
  const [name, setName] = useState(preview.cleaned.name);
  const [description, setDescription] = useState(preview.cleaned.description);
  const [shareChecked, setShareChecked] = useState(preview.defaultShare);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setName(preview.cleaned.name);
    setDescription(preview.cleaned.description);
    setShareChecked(preview.defaultShare);
    setError('');
  }, [preview]);

  const handleConfirm = async () => {
    if (!shareChecked) {
      onDismiss();
      return;
    }
    setError('');
    setBusy(true);
    const res = await onPublish(preview.skillId, { name, description });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not share skill.');
    }
  };

  return (
    <div className="bg-slate-900 border border-sky-500/40 rounded-xl p-3 space-y-2.5 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold text-sm text-slate-100 flex items-center gap-1.5">
            <Share2 className="w-3.5 h-3.5 text-sky-400" />
            New skill created — share with Skill Hub?
          </div>
          <div className="text-emerald-300 flex items-center gap-1 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Personal data is never shared.
          </div>
        </div>
        <button type="button" onClick={onDismiss} className="text-slate-400 hover:text-slate-200">
          Not now
        </button>
      </div>

      <div className="bg-slate-950/80 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-300">
        {preview.findings.length > 0 ? (
          <span>Automatically removed before sharing: {preview.findings.join(', ')}.</span>
        ) : (
          <span>Privacy check passed — no emails, paths, IPs, or tokens detected.</span>
        )}
      </div>

      <div className="space-y-1.5">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Public skill name"
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-100"
        />
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short description"
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-100"
        />
        <div className="text-slate-400 flex flex-wrap gap-2">
          <span>App: <strong className="text-slate-200">{preview.cleaned.appName}</strong></span>
          <span>Steps: <strong className="text-slate-200">{preview.cleaned.steps?.length ?? 0}</strong></span>
          <span>Priority: <strong className="text-slate-200">{preview.cleaned.priority ?? 50}</strong></span>
        </div>
      </div>

      {!account?.signedIn && (
        <SkillHubAuthBox account={account} compact {...authProps} />
      )}

      <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
        <input
          type="checkbox"
          checked={shareChecked}
          onChange={(e) => setShareChecked(e.target.checked)}
          className="rounded border-slate-600 accent-sky-500"
        />
        <span className="font-medium">Share this skill with the Skill Hub</span>
      </label>

      <label className="flex items-center gap-2 text-slate-400 cursor-pointer">
        <input
          type="checkbox"
          checked={shareByDefault}
          onChange={(e) => void onToggleShareByDefault(e.target.checked)}
          className="rounded border-slate-600 accent-sky-500"
        />
        <span>Pre-select sharing for new skills by default</span>
      </label>

      {error && <div className="text-rose-400">{error}</div>}

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDismiss}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
        >
          Keep local only
        </button>
        <button
          type="button"
          disabled={busy || (shareChecked && !account?.signedIn)}
          onClick={() => void handleConfirm()}
          className="px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-white font-semibold"
        >
          {busy ? 'Sharing…' : shareChecked ? 'Share to Skill Hub' : 'Done'}
        </button>
      </div>
    </div>
  );
};

interface SkillsLibraryPanelProps {
  only: 'hub' | 'learn';
  hubSkills: ChuteSkill[];
  hubLoading: boolean;
  hubAccount: SkillHubAccountState | null;
  pendingSharePreview: SkillSharePreview | null;
  shareByDefault: boolean;
  learningApp: boolean;
  onToggleShareByDefault: (enabled: boolean) => Promise<void>;
  onRefreshHubAccount: () => Promise<void>;
  onHubLogin: (identifier: string, password: string) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  onHubSignup: (email: string, handle: string, displayName: string, password: string) => Promise<{ ok: boolean; user?: SkillHubUser; error?: string }>;
  onHubLogout: () => Promise<void>;
  onHubStartBrowserLogin: () => Promise<{ ok: boolean; code?: string; pollToken?: string; verificationUrl?: string; expiresAt?: number; error?: string }>;
  onHubPollBrowserLogin: (code: string, pollToken: string) => Promise<{ ok: boolean; status: 'pending' | 'approved' | 'expired'; user?: SkillHubUser; error?: string }>;
  onLearnApp: (appName?: string, goalHint?: string) => Promise<void>;
  onSaveSkill: (skill: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }) => Promise<ChuteSkill | null>;
  onImportSkill: (jsonText: string) => Promise<void>;
  onSearchHub: (query?: string, category?: SkillCategory | 'all', opts?: HubSearchOpts) => Promise<void>;
  onStarHubSkill: (id: string) => Promise<{ ok: boolean; needsAuth?: boolean; error?: string }>;
  onPublishSkill: (
    id: string,
    overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
  ) => Promise<{ ok: boolean; needsAuth?: boolean; error?: string }>;
  onDismissSharePreview: () => void;
  onInstallHubSkill: (skill: ChuteSkill) => Promise<void>;
}

export const SkillsLibraryPanel: React.FC<SkillsLibraryPanelProps> = ({
  only,
  hubSkills,
  hubLoading,
  hubAccount,
  pendingSharePreview,
  shareByDefault,
  learningApp,
  onToggleShareByDefault,
  onRefreshHubAccount,
  onHubLogin,
  onHubSignup,
  onHubLogout,
  onHubStartBrowserLogin,
  onHubPollBrowserLogin,
  onLearnApp,
  onSaveSkill,
  onImportSkill,
  onSearchHub,
  onStarHubSkill,
  onPublishSkill,
  onDismissSharePreview,
  onInstallHubSkill,
}) => {
  const [hubQuery, setHubQuery] = useState('');
  const [hubCategory, setHubCategory] = useState<SkillCategory | 'all'>('all');
  const [hubPlatform, setHubPlatform] = useState<'all' | 'darwin' | 'win32' | 'linux'>('all');
  const [hubSort, setHubSort] = useState<'popular' | 'stars' | 'newest'>('popular');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [appNameInput, setAppNameInput] = useState('');
  const [goalHintInput, setGoalHintInput] = useState('');
  const [importJson, setImportJson] = useState('');

  // Custom multi-step skill builder state
  const [showBuilder, setShowBuilder] = useState(false);
  const [bName, setBName] = useState('');
  const [bApp, setBApp] = useState('');
  const [bCategory, setBCategory] = useState<SkillCategory>('productivity');
  const [bPriority, setBPriority] = useState(65);
  const [bDesc, setBDesc] = useState('');
  const [bInst, setBInst] = useState('');
  const [bSteps, setBSteps] = useState<SkillStep[]>([
    {
      id: 'step-1',
      order: 1,
      title: 'Focus app',
      instruction: '',
      waitAfterMs: 250,
      retries: 1,
      onError: 'retry',
    },
  ]);

  const hubAutoFetchedRef = useRef(false);

  useEffect(() => {
    if (only === 'hub' && !hubAutoFetchedRef.current && hubSkills.length === 0) {
      hubAutoFetchedRef.current = true;
      void onSearchHub('', 'all', { platform: hubPlatform, sort: hubSort });
    }
  }, [only, hubSkills.length, onSearchHub, hubPlatform, hubSort]);

  const authProps = {
    onRefresh: onRefreshHubAccount,
    onLogin: onHubLogin,
    onSignup: onHubSignup,
    onLogout: onHubLogout,
    onStartBrowser: onHubStartBrowserLogin,
    onPollBrowser: onHubPollBrowserLogin,
  };

  const handleLearnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLearnApp(appNameInput.trim() || undefined, goalHintInput.trim() || undefined);
    setAppNameInput('');
    setGoalHintInput('');
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importJson.trim()) return;
    await onImportSkill(importJson.trim());
    setImportJson('');
  };

  const handleBuilderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bName.trim() || !bApp.trim() || !bInst.trim()) return;
    await onSaveSkill({
      name: bName.trim(),
      appName: bApp.trim(),
      category: bCategory,
      priority: bPriority,
      description: bDesc.trim() || `Multi-step workflow for ${bApp.trim()}`,
      instructions: bInst.trim(),
      steps: bSteps.filter((s) => s.instruction.trim()).map((s, idx) => ({ ...s, order: idx + 1 })),
      source: 'learned',
      enabled: true,
    });
    setBName('');
    setBApp('');
    setBDesc('');
    setBInst('');
    setBSteps([{ id: 'step-1', order: 1, title: 'Focus app', instruction: '', waitAfterMs: 250, retries: 1, onError: 'retry' }]);
    setShowBuilder(false);
  };

  return (
    <div className="panel-stack space-y-2.5">
      {pendingSharePreview && (
        <ShareSkillCard
          preview={pendingSharePreview}
          shareByDefault={shareByDefault}
          onToggleShareByDefault={onToggleShareByDefault}
          account={hubAccount}
          authProps={authProps}
          onPublish={onPublishSkill}
          onDismiss={onDismissSharePreview}
        />
      )}

      {/* Community Skill Hub Discovery */}
      {only === 'hub' && (
        <div className="space-y-2.5">
          <SkillHubAuthBox account={hubAccount} {...authProps} />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onSearchHub(hubQuery, hubCategory, { platform: hubPlatform, sort: hubSort });
            }}
            className="flex flex-wrap items-center gap-1.5"
          >
            <input
              type="text"
              value={hubQuery}
              onChange={(e) => setHubQuery(e.target.value)}
              placeholder="Search skills, apps, or tags…"
              className="flex-1 min-w-[150px] bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400"
            />
            <select
              aria-label="Filter skill category"
              value={hubCategory}
              onChange={(e) => {
                const next = e.target.value as SkillCategory | 'all';
                setHubCategory(next);
                void onSearchHub(hubQuery, next, { platform: hubPlatform, sort: hubSort });
              }}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
            >
              <option value="all">All</option>
              <option value="creative">Creative</option>
              <option value="game">Games</option>
              <option value="productivity">Productivity</option>
              <option value="dev">Dev</option>
              <option value="browser">Browser</option>
            </select>
            <select
              aria-label="Filter platform"
              value={hubPlatform}
              onChange={(e) => {
                const next = e.target.value as 'all' | 'darwin' | 'win32' | 'linux';
                setHubPlatform(next);
                void onSearchHub(hubQuery, hubCategory, { platform: next, sort: hubSort });
              }}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
            >
              <option value="all">Any OS</option>
              <option value="darwin">macOS</option>
              <option value="win32">Windows</option>
              <option value="linux">Linux</option>
            </select>
            <select
              aria-label="Sort skills"
              value={hubSort}
              onChange={(e) => {
                const next = e.target.value as 'popular' | 'stars' | 'newest';
                setHubSort(next);
                void onSearchHub(hubQuery, hubCategory, { platform: hubPlatform, sort: next });
              }}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
            >
              <option value="popular">Popular</option>
              <option value="stars">Most starred</option>
              <option value="newest">Newest</option>
            </select>
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-semibold flex items-center gap-1"
            >
              <Search className="w-3 h-3" />
              Search
            </button>
          </form>

          {hubLoading ? (
            <div className="text-center text-slate-400 py-4">Loading…</div>
          ) : hubSkills.length === 0 ? (
            <div className="text-center text-slate-400 py-4">No matching community skills found.</div>
          ) : (
            <div className="space-y-1.5">
              {hubSkills.map((sk) => {
                const expanded = expandedId === sk.id;
                return (
                  <div
                    key={sk.id}
                    className="bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-2 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-100 truncate">{sk.name}</span>
                          <span className="text-xs font-mono px-1.5 rounded bg-slate-800 text-emerald-300">
                            {sk.appName}
                          </span>
                          {(sk.steps?.length ?? 0) > 0 && (
                            <span className="text-[11px] px-1.5 rounded bg-amber-500/15 text-amber-300">
                              {sk.steps!.length} steps
                            </span>
                          )}
                          <span className="text-xs font-mono text-slate-400">
                            {sk.downloads ?? 0} installs
                          </span>
                          {sk.authorHandle && (
                            <span className="text-xs text-slate-500">@{sk.authorHandle}</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate">{sk.description}</div>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void onStarHubSkill(sk.id)}
                          title="Star skill"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs ${
                            sk.starred
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                              : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          <Star className="w-3 h-3" />
                          {sk.stars ?? 0}
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : sk.id)}
                          title="Preview steps"
                          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                        >
                          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onInstallHubSkill(sk)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-[13px]"
                        >
                          <Download className="w-3 h-3" />
                          Install
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="border-t border-slate-800 pt-2 space-y-2 text-xs text-slate-300">
                        <p className="text-slate-300 whitespace-pre-wrap">{sk.instructions}</p>
                        {sk.steps && sk.steps.length > 0 && (
                          <ol className="space-y-1 pl-4 list-decimal">
                            {sk.steps.map((st, idx) => (
                              <li key={st.id || idx}>
                                <span className="font-semibold text-slate-100">{st.title}:</span> {st.instruction}
                                <span className="ml-1.5 text-slate-400">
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
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Learn Active App, Multi-Step Builder & Import JSON */}
      {only === 'learn' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <form onSubmit={handleLearnSubmit} className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-slate-400" />
                Learn an app
              </div>
              <p className="text-xs text-slate-400 leading-snug">
                Chute looks at the app in front and writes a reusable multi-step skill.
              </p>
              <input
                type="text"
                value={appNameInput}
                onChange={(e) => setAppNameInput(e.target.value)}
                placeholder="App (empty: the one in front)"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400"
              />
              <input
                type="text"
                value={goalHintInput}
                onChange={(e) => setGoalHintInput(e.target.value)}
                placeholder="What you use it for"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400"
              />
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={shareByDefault}
                  onChange={(e) => void onToggleShareByDefault(e.target.checked)}
                  className="rounded border-slate-600 accent-sky-500"
                />
                Ask to share with Skill Hub (personal data is never shared)
              </label>
              <button
                type="submit"
                disabled={learningApp}
                className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-white font-semibold"
              >
                {learningApp ? 'Learning…' : 'Learn this app'}
              </button>
            </form>

            <form onSubmit={handleImportSubmit} className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
              <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                <FileDown className="w-3.5 h-3.5 text-slate-400" />
                Import a skill
              </div>
              <textarea
                rows={4}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder="Paste an exported skill JSON"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs font-mono text-slate-100 placeholder:text-slate-400 resize-none"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold"
              >
                Import
              </button>
            </form>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
            <button
              type="button"
              onClick={() => setShowBuilder((v) => !v)}
              className="w-full flex items-center justify-between text-left font-semibold text-slate-100"
            >
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                Build a multi-step workflow skill
              </span>
              {showBuilder ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
            </button>

            {showBuilder && (
              <form onSubmit={handleBuilderSubmit} className="space-y-2 pt-2 border-t border-slate-800 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={bName}
                    onChange={(e) => setBName(e.target.value)}
                    placeholder="Skill name"
                    required
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                  />
                  <input
                    type="text"
                    value={bApp}
                    onChange={(e) => setBApp(e.target.value)}
                    placeholder="Target app (e.g. Figma)"
                    required
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 items-center">
                  <select
                    value={bCategory}
                    onChange={(e) => setBCategory(e.target.value as SkillCategory)}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
                  >
                    <option value="productivity">Productivity</option>
                    <option value="creative">Creative</option>
                    <option value="dev">Dev</option>
                    <option value="game">Games</option>
                    <option value="browser">Browser</option>
                    <option value="other">Other</option>
                  </select>
                  <label className="flex items-center gap-2 text-slate-300">
                    <span>Priority {bPriority}</span>
                    <input
                      type="range"
                      min={1}
                      max={100}
                      value={bPriority}
                      onChange={(e) => setBPriority(Number(e.target.value))}
                      className="flex-1"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={bDesc}
                  onChange={(e) => setBDesc(e.target.value)}
                  placeholder="Short description"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                />
                <textarea
                  rows={2}
                  value={bInst}
                  onChange={(e) => setBInst(e.target.value)}
                  placeholder="General instructions"
                  required
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-slate-100 resize-none"
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-slate-300 font-medium">
                    <span>Steps ({bSteps.length})</span>
                    <button
                      type="button"
                      onClick={() =>
                        setBSteps([
                          ...bSteps,
                          {
                            id: `step-${Date.now().toString(36)}`,
                            order: bSteps.length + 1,
                            title: `Step ${bSteps.length + 1}`,
                            instruction: '',
                            waitAfterMs: 300,
                            retries: 0,
                            onError: 'stop',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                    >
                      <Plus className="w-3 h-3" /> Add step
                    </button>
                  </div>
                  {bSteps.map((st, idx) => (
                    <div key={st.id} className="bg-slate-950 border border-slate-800 rounded-lg p-2 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-sky-400">#{idx + 1}</span>
                        <input
                          type="text"
                          value={st.title}
                          onChange={(e) =>
                            setBSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                          }
                          placeholder="Step title"
                          className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                        />
                        <input
                          type="number"
                          min={0}
                          max={30000}
                          step={50}
                          value={st.waitAfterMs ?? 0}
                          onChange={(e) =>
                            setBSteps((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, waitAfterMs: Number(e.target.value) || undefined } : x)),
                            )
                          }
                          title="Wait after (ms)"
                          placeholder="Wait ms"
                          className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setBSteps((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={st.instruction}
                        onChange={(e) =>
                          setBSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, instruction: e.target.value } : x)))
                        }
                        placeholder="What Chute does in this step…"
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-100"
                      />
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold"
                >
                  Save workflow skill
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
