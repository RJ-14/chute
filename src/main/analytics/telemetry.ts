import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { InstallSummaryInfo } from '../../shared/types';
import { LocalStore } from '../db/store';

export const MATOMO_ENDPOINT = 'https://analytics.omnisyncfi.nl/matomo.php';
export const MATOMO_SITE_ID = '2';
export const GA4_MEASUREMENT_ID = 'G-FZK8B9B7DM';
export const GA4_COLLECT_ENDPOINT = 'https://www.google-analytics.com/g/collect';

export interface TelemetryRuntimeInfo {
  appVersion: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  userDataDir?: string;
}

export class TelemetryService {
  private readonly store: LocalStore;
  private readonly runtime: TelemetryRuntimeInfo;
  private readonly fetchImpl: typeof fetch;

  constructor(
    store: LocalStore,
    runtime: TelemetryRuntimeInfo,
    fetchImpl: typeof fetch = globalThis.fetch,
  ) {
    this.store = store;
    this.runtime = runtime;
    this.fetchImpl = fetchImpl;
  }

  isEnabled(): boolean {
    return this.store.getSettings().analyticsEnabled !== false;
  }

  getClientId(): { matomoId: string; gaClientId: string } {
    const existing = this.store.getSettingValue<{ matomoId: string; gaClientId: string } | null>(
      'analytics_client_id',
      null,
    );
    if (existing?.matomoId && existing?.gaClientId) {
      return existing;
    }
    const created = {
      matomoId: crypto.randomBytes(8).toString('hex'),
      gaClientId: `${Math.floor(1000000000 + Math.random() * 9000000000)}.${Math.floor(Date.now() / 1000)}`,
    };
    this.store.setSettingValue('analytics_client_id', created);
    return created;
  }

  /**
   * Sends an anonymous, non-PII event to both Matomo and Google Analytics 4.
   * Immediately no-ops when the user has opted out (`analyticsEnabled === false`).
   */
  async trackEvent(
    category: string,
    action: string,
    name?: string,
    value?: number,
    extraParams?: Record<string, string | number | boolean>,
  ): Promise<{ sent: boolean; matomoOk: boolean; gaOk: boolean }> {
    if (!this.isEnabled()) {
      return { sent: false, matomoOk: false, gaOk: false };
    }

    const { matomoId, gaClientId } = this.getClientId();
    const cleanCategory = category.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
    const cleanAction = action.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
    const cleanName = name ? name.slice(0, 80) : undefined;
    const virtualUrl = `https://app.chute.omnisyncfi.nl/${cleanCategory}/${cleanAction}`;

    // 1. Matomo HTTP Tracking API
    const matomoParams = new URLSearchParams({
      idsite: MATOMO_SITE_ID,
      rec: '1',
      apiv: '1',
      _id: matomoId,
      url: virtualUrl,
      action_name: `Chute App / ${cleanCategory} / ${cleanAction}`,
      e_c: cleanCategory,
      e_a: cleanAction,
      rand: String(Math.floor(Math.random() * 1e9)),
      send_image: '0',
    });
    if (cleanName) matomoParams.set('e_n', cleanName);
    if (typeof value === 'number' && Number.isFinite(value)) {
      matomoParams.set('e_v', String(value));
    }

    // 2. Google Analytics 4 collect endpoint (v=2)
    const gaEventName = `${cleanCategory}_${cleanAction}`.toLowerCase().slice(0, 40);
    const gaParams = new URLSearchParams({
      v: '2',
      tid: GA4_MEASUREMENT_ID,
      cid: gaClientId,
      en: gaEventName,
      dl: virtualUrl,
      dt: `Chute ${this.runtime.appVersion}`,
      'ep.app_version': this.runtime.appVersion,
      'ep.os_platform': this.runtime.platform,
      'ep.os_arch': this.runtime.arch,
      'ep.packaged': this.runtime.isPackaged ? 'true' : 'false',
    });
    if (cleanName) gaParams.set('ep.event_label', cleanName);
    if (typeof value === 'number' && Number.isFinite(value)) {
      gaParams.set('epn.event_value', String(value));
    }
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        const key = k.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
        if (typeof v === 'number') {
          gaParams.set(`epn.${key}`, String(v));
        } else {
          gaParams.set(`ep.${key}`, String(v).slice(0, 80));
        }
      }
    }

    const userAgent = `Chute/${this.runtime.appVersion} (${this.runtime.platform}; ${this.runtime.arch})`;

    const sendWithTimeout = async (url: string): Promise<boolean> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'User-Agent': userAgent },
          signal: controller.signal,
        });
        return res.ok || res.status === 204;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    };

    const [matomoRes, gaRes] = await Promise.allSettled([
      sendWithTimeout(`${MATOMO_ENDPOINT}?${matomoParams.toString()}`),
      sendWithTimeout(`${GA4_COLLECT_ENDPOINT}?${gaParams.toString()}`),
    ]);

    const matomoOk = matomoRes.status === 'fulfilled' && matomoRes.value;
    const gaOk = gaRes.status === 'fulfilled' && gaRes.value;
    return { sent: true, matomoOk, gaOk };
  }

  /**
   * Called once at startup. Tracks app_launch, detects first install / upgrade,
   * and ingests any NSIS / system installer summary marker file.
   */
  async trackStartupAndInstallerSummary(launchAtStartup: boolean): Promise<void> {
    if (!this.isEnabled()) return;

    const lastVersion = this.store.getSettingValue<string | null>('analytics_last_version', null);
    if (!lastVersion) {
      this.store.setSettingValue('analytics_last_version', this.runtime.appVersion);
      await this.trackEvent('lifecycle', 'app_install', this.runtime.appVersion, 1, {
        installer_mode: this.runtime.isPackaged ? 'packaged' : 'dev',
      });
    } else if (lastVersion !== this.runtime.appVersion) {
      this.store.setSettingValue('analytics_last_version', this.runtime.appVersion);
      await this.trackEvent('lifecycle', 'app_upgrade', `${lastVersion}->${this.runtime.appVersion}`, 1);
    }

    await this.trackEvent('lifecycle', 'app_launch', this.runtime.platform, 1, {
      launch_at_startup: launchAtStartup,
    });

    await this.consumeInstallerSummaryIfPresent();
  }

  async consumeInstallerSummaryIfPresent(): Promise<InstallSummaryInfo | null> {
    if (!this.runtime.userDataDir) return null;
    const summaryPath = path.join(this.runtime.userDataDir, 'install-summary.json');
    if (!fs.existsSync(summaryPath)) return null;

    try {
      const raw = fs.readFileSync(summaryPath, 'utf-8');
      const summary = JSON.parse(raw) as InstallSummaryInfo;
      const reportedKey = `installer_summary_reported_${summary.installedAt || summary.version}`;
      const alreadyReported = this.store.getSettingValue<boolean>(reportedKey, false);

      if (!alreadyReported && this.isEnabled()) {
        await this.trackEvent(
          'installer',
          'summary',
          `${summary.installerType}:${summary.version || this.runtime.appVersion}`,
          1,
          {
            installer_type: summary.installerType || 'nsis',
            start_menu_shortcut: Boolean(summary.startMenuShortcut),
            desktop_shortcut: Boolean(summary.desktopShortcut),
            arch: summary.arch || this.runtime.arch,
          },
        );
        this.store.setSettingValue(reportedKey, true);
      }
      return summary;
    } catch {
      return null;
    }
  }

  async trackSessionCompleted(params: {
    mode: string;
    provider?: string;
    verified?: boolean;
    actionsCount: number;
    dryRun: boolean;
  }): Promise<void> {
    await this.trackEvent('session', 'completed', params.mode, params.actionsCount, {
      provider: params.provider || 'unknown',
      verified: Boolean(params.verified),
      dry_run: params.dryRun,
    });
  }

  async trackUpdateEvent(
    action: 'available' | 'downloaded' | 'installed' | 'error',
    version?: string,
  ): Promise<void> {
    await this.trackEvent('updater', action, version || this.runtime.appVersion, 1);
  }
}
