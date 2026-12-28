import { UpdateState } from '../../shared/types';
import { LocalStore } from '../db/store';
import { TelemetryService } from '../analytics/telemetry';

export interface AutoUpdaterDriver {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease?: boolean;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void;
}

export class AutoUpdaterService {
  private readonly store: LocalStore;
  private readonly telemetry?: TelemetryService;
  private readonly isPackaged: boolean;
  private readonly onStateChange: (state: UpdateState) => void;
  private readonly driver: AutoUpdaterDriver | null;
  private state: UpdateState;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: {
    currentVersion: string;
    isPackaged: boolean;
    store: LocalStore;
    telemetry?: TelemetryService;
    onStateChange: (state: UpdateState) => void;
    driver?: AutoUpdaterDriver | null;
    /** This version stays as it is: it never asks for a newer one. */
    ended?: boolean;
  }) {
    this.store = options.store;
    this.telemetry = options.telemetry;
    this.isPackaged = options.isPackaged;
    this.onStateChange = options.onStateChange;
    this.state = {
      status: options.isPackaged ? 'idle' : 'dev-mode',
      currentVersion: options.currentVersion,
      message: options.isPackaged
        ? 'Ready to check for updates.'
        : 'Auto-updates run automatically in packaged releases (GitHub Releases).',
    };

    if (options.ended) {
      this.driver = null;
      this.state = { status: 'ended', currentVersion: options.currentVersion, message: 'This version gets no more updates.' };
    } else if (options.driver !== undefined) {
      this.driver = options.driver;
    } else if (options.isPackaged) {
      try {
        // Lazy require so unit tests and dev mode never touch electron app paths eagerly
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { autoUpdater } = require('electron-updater') as { autoUpdater: AutoUpdaterDriver };
        this.driver = autoUpdater;
      } catch {
        this.driver = null;
      }
    } else {
      this.driver = null;
    }

    if (this.driver) {
      this.wireDriverEvents(this.driver);
    }
  }

  private emit(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.state);
    return this.state;
  }

  private wireDriverEvents(updater: AutoUpdaterDriver): void {
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = true;

    updater.on('checking-for-update', () => {
      this.emit({
        status: 'checking',
        message: 'Checking GitHub Releases for a newer version...',
        checkedAt: Date.now(),
      });
    });

    updater.on('update-available', (info: unknown) => {
      const meta = (info || {}) as { version?: string; releaseNotes?: string };
      this.emit({
        status: 'available',
        availableVersion: meta.version,
        releaseNotes: typeof meta.releaseNotes === 'string' ? meta.releaseNotes : undefined,
        message: `Chute v${meta.version || 'next'} is available. Downloading in background...`,
        checkedAt: Date.now(),
      });
      void this.telemetry?.trackUpdateEvent('available', meta.version);
    });

    updater.on('update-not-available', () => {
      this.emit({
        status: 'up-to-date',
        message: `You're on the latest version (v${this.state.currentVersion}).`,
        checkedAt: Date.now(),
      });
    });

    updater.on('download-progress', (progress: unknown) => {
      const p = (progress || {}) as { percent?: number };
      const pct = Math.max(0, Math.min(100, Math.round(p.percent ?? 0)));
      this.emit({
        status: 'downloading',
        percent: pct,
        message: `Downloading update... ${pct}%`,
      });
    });

    updater.on('update-downloaded', (info: unknown) => {
      const meta = (info || {}) as { version?: string };
      this.emit({
        status: 'downloaded',
        availableVersion: meta.version || this.state.availableVersion,
        percent: 100,
        message: `Chute v${meta.version || this.state.availableVersion || 'next'} is ready. Restart to install.`,
      });
      void this.telemetry?.trackUpdateEvent('downloaded', meta.version);
    });

    updater.on('error', (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err || 'Update check failed');
      this.emit({
        status: 'error',
        message: msg.slice(0, 180),
        checkedAt: Date.now(),
      });
      void this.telemetry?.trackUpdateEvent('error');
    });
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  startBackgroundSchedule(): void {
    this.stopBackgroundSchedule();
    if (!this.isPackaged || !this.driver) return;

    this.startupTimer = setTimeout(() => {
      if (this.store.getSettings().autoUpdateEnabled) {
        void this.checkForUpdates();
      }
    }, 8000);

    // Re-check every 4 hours while running
    this.pollTimer = setInterval(() => {
      if (this.store.getSettings().autoUpdateEnabled) {
        void this.checkForUpdates();
      }
    }, 4 * 60 * 60 * 1000);
  }

  stopBackgroundSchedule(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async checkForUpdates(): Promise<UpdateState> {
    if (this.state.status === 'ended') return this.getState();
    if (!this.isPackaged || !this.driver) {
      return this.emit({
        status: 'dev-mode',
        message: 'Running in dev mode — install a packaged release to test automatic updates.',
        checkedAt: Date.now(),
      });
    }

    try {
      this.driver.autoDownload = this.store.getSettings().autoUpdateEnabled;
      await this.driver.checkForUpdates();
      return this.getState();
    } catch (err) {
      return this.emit({
        status: 'error',
        message: err instanceof Error ? err.message : 'Update check failed',
        checkedAt: Date.now(),
      });
    }
  }

  async downloadUpdate(): Promise<UpdateState> {
    if (!this.isPackaged || !this.driver) return this.getState();
    try {
      await this.driver.downloadUpdate();
      return this.getState();
    } catch (err) {
      return this.emit({
        status: 'error',
        message: err instanceof Error ? err.message : 'Download failed',
      });
    }
  }

  quitAndInstall(): { ok: boolean } {
    if (!this.isPackaged || !this.driver || this.state.status !== 'downloaded') {
      return { ok: false };
    }
    void this.telemetry?.trackUpdateEvent('installed', this.state.availableVersion);
    this.driver.quitAndInstall(false, true);
    return { ok: true };
  }
}
