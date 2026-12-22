import React, { useState } from 'react';
import {
  Download,
  RefreshCw,
  RotateCcw,
  Power,
  AppWindow,
  BarChart3,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { AppSettings, OrbStyleId, SessionStatus, SystemIntegrationStatus, UpdateState } from '../../shared/types';
import { ChuteOrb, ORB_STYLES } from './ChuteOrb';

interface SystemUpdatesPanelProps {
  settings: AppSettings;
  updateState: UpdateState | null;
  systemStatus: SystemIntegrationStatus | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onSetLaunchAtStartup: (enabled: boolean) => Promise<void>;
  onInstallShortcuts: () => Promise<void>;
}

export const SystemUpdatesPanel: React.FC<SystemUpdatesPanelProps> = ({
  settings,
  updateState,
  systemStatus,
  onUpdateSettings,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onSetLaunchAtStartup,
  onInstallShortcuts,
}) => {
  const [busyShortcuts, setBusyShortcuts] = useState(false);
  const [shortcutMsg, setShortcutMsg] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<SessionStatus>('thinking');

  const handleInstallShortcuts = async () => {
    setBusyShortcuts(true);
    setShortcutMsg(null);
    try {
      await onInstallShortcuts();
      setShortcutMsg('System shortcuts updated.');
    } finally {
      setBusyShortcuts(false);
    }
  };

  const version = systemStatus?.appVersion || updateState?.currentVersion || '0.2.0';
  const startupEnabled = systemStatus?.launchAtStartup ?? settings.launchAtStartup;

  return (
    <div className="space-y-2.5 text-xs">
      {/* Selectable Animated Orb Avatar */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            Animated Orb Avatar (Minimized Mode)
          </div>
          <div className="flex items-center gap-1 text-[10px]">
            {(
              [
                ['idle', 'Idle'],
                ['listening', 'Listen'],
                ['thinking', 'Think'],
                ['acting', 'Work'],
                ['question', 'Ask ?'],
              ] as Array<[SessionStatus, string]>
            ).map(([st, lbl]) => (
              <button
                key={st}
                type="button"
                onClick={() => setPreviewState(st)}
                className={`px-1.5 py-0.5 rounded font-medium ${
                  previewState === st
                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                    : 'bg-slate-950/80 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-2 rounded-lg border border-slate-800/80 cursor-pointer">
          <div>
            <div className="text-[11px] font-medium text-slate-200">
              Auto-morph HUD to Orb while working
            </div>
            <div className="text-[10px] text-slate-400">
              Stays minimized as the top-right Orb until clicked or an error requires the full HUD.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoOrbMode !== false}
            onChange={(e) => void onUpdateSettings({ autoOrbMode: e.target.checked })}
            className="accent-sky-400 w-4 h-4 shrink-0"
          />
        </label>

        <div className="grid grid-cols-3 gap-1.5">
          {ORB_STYLES.map((opt) => {
            const selected = (settings.orbStyle || 'chute-pilot') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void onUpdateSettings({ orbStyle: opt.id as OrbStyleId })}
                className={`flex flex-col items-center gap-1 p-2 rounded-xl border text-center transition-all ${
                  selected
                    ? 'bg-sky-500/15 border-sky-400/60 ring-1 ring-sky-400/30'
                    : 'bg-slate-950/75 border-slate-800 hover:border-slate-700'
                }`}
              >
                <ChuteOrb
                  status={previewState}
                  style={opt.id}
                  hasQuestion={previewState === 'question'}
                  isListeningVoice={previewState === 'listening'}
                  preview
                />
                <div className="text-[11px] font-semibold text-slate-100 leading-tight">{opt.name}</div>
                <div className="text-[9px] text-slate-400 leading-tight">{opt.tagline}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Automatic Updates */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            Automatic Updates
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              v{version}
            </span>
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={settings.autoUpdateEnabled}
              onChange={(e) => onUpdateSettings({ autoUpdateEnabled: e.target.checked })}
              className="accent-sky-400"
            />
            Auto-check
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-2 rounded-lg border border-slate-800/80">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-200 truncate">
              {updateState?.message || 'Checks GitHub Releases automatically for newer builds.'}
            </div>
            {updateState?.status === 'downloading' && typeof updateState.percent === 'number' && (
              <div className="mt-1.5 w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-400 to-violet-500 transition-all"
                  style={{ width: `${updateState.percent}%` }}
                />
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {updateState?.status === 'available' && (
              <button
                type="button"
                onClick={onDownloadUpdate}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px]"
              >
                <Download className="w-3 h-3" />
                Download
              </button>
            )}
            {updateState?.status === 'downloaded' ? (
              <button
                type="button"
                onClick={onInstallUpdate}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[11px]"
              >
                <RotateCcw className="w-3 h-3" />
                Restart &amp; Install
              </button>
            ) : (
              <button
                type="button"
                onClick={onCheckUpdates}
                disabled={updateState?.status === 'checking' || updateState?.status === 'downloading'}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-medium text-[11px]"
              >
                {updateState?.status === 'checking' ? 'Checking...' : 'Check Now'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Windows / OS Startup & System Install */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Power className="w-3.5 h-3.5 text-emerald-400" />
          Startup &amp; System Installation
        </div>

        <label className="flex items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-2 rounded-lg border border-slate-800/80 cursor-pointer">
          <div>
            <div className="text-[11px] font-medium text-slate-200">
              Start Chute automatically when {systemStatus?.platform === 'darwin' ? 'macOS' : systemStatus?.platform === 'linux' ? 'Linux' : 'Windows'} starts
            </div>
            <div className="text-[10px] text-slate-400">
              Launches Chute quietly in the background at login so your global hotkey is always ready.
            </div>
          </div>
          <input
            type="checkbox"
            checked={startupEnabled}
            onChange={(e) => onSetLaunchAtStartup(e.target.checked)}
            className="accent-emerald-400 w-4 h-4 shrink-0"
          />
        </label>

        <div className="flex items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-2 rounded-lg border border-slate-800/80">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-200 flex items-center gap-1.5">
              <AppWindow className="w-3 h-3 text-sky-400 shrink-0" />
              Start Menu &amp; Desktop Shortcuts
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
              <span className={systemStatus?.startMenuInstalled ? 'text-emerald-400' : 'text-slate-400'}>
                {systemStatus?.startMenuInstalled ? '✓ Start Menu entry' : '○ Start Menu not added'}
              </span>
              {systemStatus?.platform === 'win32' && (
                <span className={systemStatus?.desktopShortcutInstalled ? 'text-emerald-400' : 'text-slate-400'}>
                  {systemStatus?.desktopShortcutInstalled ? '✓ Desktop icon' : '○ Desktop icon not added'}
                </span>
              )}
              {shortcutMsg && <span className="text-sky-300">{shortcutMsg}</span>}
            </div>
          </div>
          {systemStatus?.startMenuInstalled &&
          (systemStatus.platform !== 'win32' || systemStatus.desktopShortcutInstalled) ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-medium text-[11px] shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              Installed
            </span>
          ) : (
            <button
              type="button"
              onClick={handleInstallShortcuts}
              disabled={busyShortcuts}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-medium text-[11px] shrink-0 disabled:opacity-50"
            >
              {busyShortcuts ? 'Installing...' : 'Install to System'}
            </button>
          )}
        </div>

        {systemStatus?.installSummary && (
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 px-1">
            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>
              Installed via <span className="text-slate-300 font-mono">{systemStatus.installSummary.installerType}</span> (v{systemStatus.installSummary.version}, {systemStatus.installSummary.arch})
            </span>
          </div>
        )}
      </div>

      {/* Opt-Out Anonymous Analytics (Matomo + GA4) */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-violet-400" />
            Anonymous Usage Analytics (Opt-Out)
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={settings.analyticsEnabled}
              onChange={(e) => onUpdateSettings({ analyticsEnabled: e.target.checked })}
              className="accent-violet-400"
            />
            {settings.analyticsEnabled ? 'Enabled' : 'Opted Out'}
          </label>
        </div>

        <div className="bg-slate-950/70 px-2.5 py-2 rounded-lg border border-slate-800/80 text-[10px] text-slate-400 leading-relaxed space-y-1">
          <div className="flex items-center gap-1.5 text-slate-300 font-medium">
            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
            Privacy-first: sends anonymous counts only to Matomo &amp; Google Analytics 4.
          </div>
          <p>
            Tracks only app version, OS/arch, installer summary, update status, and anonymous mode/provider counts.
            <strong className="text-slate-300"> Never</strong> sends prompts, screen captures, API keys, or files. Uncheck above to opt out immediately.
          </p>
        </div>
      </div>
    </div>
  );
};
