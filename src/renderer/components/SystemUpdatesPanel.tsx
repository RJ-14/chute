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
import { NEW_VERSION } from '../../shared/lastFree';
import { AppSettings, SystemIntegrationStatus, UpdateState } from '../../shared/types';
import { openPage } from '../openPage';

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
  const ended = updateState?.status === 'ended';
  const startupEnabled = systemStatus?.launchAtStartup ?? settings.launchAtStartup;

  return (
    <div className="panel-stack">
      {/* Updates */}
      <div className="panel-group space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
            Updates
            <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              v{version}
            </span>
          </div>
          {!ended && (
          <label className="flex items-center gap-1.5 cursor-pointer text-[13px] text-slate-300">
            <input
              type="checkbox"
              checked={settings.autoUpdateEnabled}
              onChange={(e) => onUpdateSettings({ autoUpdateEnabled: e.target.checked })}
              className="accent-sky-500"
            />
            Automatic
          </label>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <div className="text-[13px] text-slate-200 truncate">
              {updateState?.message || 'Checks GitHub Releases automatically for newer builds.'}
            </div>
            {updateState?.status === 'downloading' && typeof updateState.percent === 'number' && (
              <div className="mt-1.5 w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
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
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-[13px]"
              >
                <Download className="w-3 h-3" />
                Download
              </button>
            )}
            {updateState?.status === 'downloaded' ? (
              <button
                type="button"
                onClick={onInstallUpdate}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-semibold text-[13px]"
              >
                <RotateCcw className="w-3 h-3" />
                Restart &amp; Install
              </button>
            ) : ended ? (
              <button type="button" className="btn" onClick={() => openPage(NEW_VERSION)}>
                Get the new version
              </button>
            ) : (
              <button
                type="button"
                onClick={onCheckUpdates}
                disabled={updateState?.status === 'checking' || updateState?.status === 'downloading'}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-medium text-[13px]"
              >
                {updateState?.status === 'checking' ? 'Checking...' : 'Check now'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Windows / OS Startup & System Install */}
      <div className="panel-group space-y-2.5">
        <div className="font-semibold text-slate-200 flex items-center gap-1.5">
          <Power className="w-3.5 h-3.5 text-slate-400" />
          This computer
        </div>

        <label className="flex items-center justify-between gap-2 py-2 cursor-pointer">
          <div>
            <div className="text-[13px] font-medium text-slate-200">
              Start Chute automatically when {systemStatus?.platform === 'darwin' ? 'macOS' : systemStatus?.platform === 'linux' ? 'Linux' : 'Windows'} starts
            </div>
            <div className="text-xs text-slate-400">
              So the keyboard shortcut always works.
            </div>
          </div>
          <input
            type="checkbox"
            checked={startupEnabled}
            onChange={(e) => onSetLaunchAtStartup(e.target.checked)}
            className="accent-sky-500 w-4 h-4 shrink-0"
          />
        </label>

        <div className="flex items-center justify-between gap-2 py-2">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-slate-200 flex items-center gap-1.5">
              <AppWindow className="w-3 h-3 text-slate-400 shrink-0" />
              Start menu and desktop icons
            </div>
            <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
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
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-medium text-[13px] shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              Installed
            </span>
          ) : (
            <button
              type="button"
              onClick={handleInstallShortcuts}
              disabled={busyShortcuts}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-medium text-[13px] shrink-0 disabled:opacity-50"
            >
              {busyShortcuts ? 'Installing...' : 'Install to System'}
            </button>
          )}
        </div>

        {systemStatus?.installSummary && (
          <div className="flex items-center gap-1.5 text-xs text-slate-400 px-1">
            <CheckCircle2 className="w-3 h-3 text-slate-400 shrink-0" />
            <span>
              Installed via <span className="text-slate-300 font-mono">{systemStatus.installSummary.installerType}</span> (v{systemStatus.installSummary.version}, {systemStatus.installSummary.arch})
            </span>
          </div>
        )}
      </div>

      {/* Opt-Out Anonymous Analytics (Matomo + GA4) */}
      <div className="panel-group space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-slate-400" />
            Anonymous usage statistics
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer text-[13px] text-slate-300">
            <input
              type="checkbox"
              checked={settings.analyticsEnabled}
              onChange={(e) => onUpdateSettings({ analyticsEnabled: e.target.checked })}
              className="accent-sky-500"
            />
            {settings.analyticsEnabled ? 'Enabled' : 'Off'}
          </label>
        </div>

        <div className="py-2 text-xs text-slate-400 leading-relaxed space-y-1">
          <div className="flex items-center gap-1.5 text-slate-300 font-medium">
            <ShieldCheck className="w-3 h-3 text-slate-400 shrink-0" />
            Privacy-first: sends anonymous counts only to Matomo &amp; Google Analytics 4.
          </div>
          <p>
            Tracks only app version, OS/arch, installer summary, update status, and anonymous mode/provider counts.
            <strong className="text-slate-300"> Never</strong> sends prompts, screen captures, API keys, or files. 
          </p>
        </div>
      </div>
    </div>
  );
};
