import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import {
  TelemetryService,
  MATOMO_ENDPOINT,
  GA4_COLLECT_ENDPOINT,
  GA4_MEASUREMENT_ID,
} from '../src/main/analytics/telemetry';
import { AutoUpdaterService, AutoUpdaterDriver } from '../src/main/updater/autoUpdater';
import { SystemIntegrationService } from '../src/main/system/systemIntegration';

describe('TelemetryService (Opt-Out Matomo + GA4 + Installer Summary)', () => {
  it('sends anonymous events to both Matomo and GA4 when enabled', async () => {
    const store = new LocalStore(null);
    await store.init();
    const calls: string[] = [];
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;

    const telemetry = new TelemetryService(
      store,
      { appVersion: '0.2.1', platform: 'win32', arch: 'x64', isPackaged: true },
      mockFetch,
    );

    const res = await telemetry.trackEvent('lifecycle', 'app_launch', 'win32', 1);
    expect(res.sent).toBe(true);
    expect(res.matomoOk).toBe(true);
    expect(res.gaOk).toBe(true);
    expect(calls.some((u) => u.startsWith(MATOMO_ENDPOINT) && u.includes('idsite=2'))).toBe(true);
    expect(
      calls.some(
        (u) => u.startsWith(GA4_COLLECT_ENDPOINT) && u.includes(`tid=${GA4_MEASUREMENT_ID}`),
      ),
    ).toBe(true);
  });

  it('sends zero network requests when user opts out (analyticsEnabled = false)', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ analyticsEnabled: false });

    const mockFetch = vi.fn() as unknown as typeof fetch;
    const telemetry = new TelemetryService(
      store,
      { appVersion: '0.2.1', platform: 'win32', arch: 'x64', isPackaged: true },
      mockFetch,
    );

    const res = await telemetry.trackEvent('lifecycle', 'app_launch', 'win32', 1);
    expect(res.sent).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('ingests install-summary.json once and dispatches installer_summary event', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-install-test-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'install-summary.json'),
        JSON.stringify({
          installedAt: '2026-12-22T02:00:00Z',
          version: '0.2.1',
          installerType: 'nsis',
          startMenuShortcut: true,
          desktopShortcut: true,
          arch: 'x64',
          platform: 'windows',
        }),
        'utf-8',
      );

      const store = new LocalStore(null);
      await store.init();
      const urls: string[] = [];
      const mockFetch = vi.fn(async (url: string | URL | Request) => {
        urls.push(String(url));
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch;

      const telemetry = new TelemetryService(
        store,
        { appVersion: '0.2.1', platform: 'win32', arch: 'x64', isPackaged: true, userDataDir: tmpDir },
        mockFetch,
      );

      const summary = await telemetry.consumeInstallerSummaryIfPresent();
      expect(summary?.installerType).toBe('nsis');
      expect(urls.some((u) => u.includes('e_c=installer') && u.includes('e_a=summary'))).toBe(true);
      expect(urls.some((u) => u.includes('en=installer_summary'))).toBe(true);

      // Second call must not duplicate the install summary event
      const prevCount = urls.length;
      await telemetry.consumeInstallerSummaryIfPresent();
      expect(urls.length).toBe(prevCount);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('AutoUpdaterService', () => {
  it('tracks checking -> available -> downloading -> downloaded -> quitAndInstall', async () => {
    const store = new LocalStore(null);
    await store.init();

    const listeners: Record<string, Array<(...args: unknown[]) => void>> = {};
    const quitAndInstall = vi.fn();
    const mockDriver: AutoUpdaterDriver = {
      autoDownload: true,
      autoInstallOnAppQuit: true,
      on: (ev, cb) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(cb);
      },
      checkForUpdates: async () => {
        listeners['checking-for-update']?.forEach((cb) => cb());
        listeners['update-available']?.forEach((cb) => cb({ version: '0.2.2' }));
        listeners['download-progress']?.forEach((cb) => cb({ percent: 65 }));
        listeners['update-downloaded']?.forEach((cb) => cb({ version: '0.2.2' }));
      },
      downloadUpdate: async () => {},
      quitAndInstall,
    };

    const states: string[] = [];
    const updater = new AutoUpdaterService({
      currentVersion: '0.2.1',
      isPackaged: true,
      store,
      driver: mockDriver,
      onStateChange: (s) => states.push(s.status),
    });

    const finalState = await updater.checkForUpdates();
    expect(states).toEqual(['checking', 'available', 'downloading', 'downloaded']);
    expect(finalState.status).toBe('downloaded');
    expect(finalState.availableVersion).toBe('0.2.2');

    const res = updater.quitAndInstall();
    expect(res.ok).toBe(true);
    expect(quitAndInstall).toHaveBeenCalledTimes(1);
  });

  it('asks for nothing once updates have ended, also when they were on', async () => {
    vi.useFakeTimers();
    try {
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ autoUpdateEnabled: true });
      const driver = { autoDownload: true, autoInstallOnAppQuit: true, on: vi.fn(), checkForUpdates: vi.fn(), downloadUpdate: vi.fn(), quitAndInstall: vi.fn() };
      const updater = new AutoUpdaterService({ currentVersion: '0.7.0', isPackaged: true, ended: true, store, driver, onStateChange: vi.fn() });
      updater.startBackgroundSchedule();
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
      expect((await updater.checkForUpdates()).status).toBe('ended');
      expect((await updater.downloadUpdate()).status).toBe('ended');
      expect(updater.quitAndInstall()).toEqual({ ok: false });
      for (const used of [driver.on, driver.checkForUpdates, driver.downloadUpdate, driver.quitAndInstall]) expect(used).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('SystemIntegrationService', () => {
  it('toggles OS startup via login adapter', () => {
    let openAtLogin = false;
    const svc = new SystemIntegrationService({
      platform: 'win32',
      appVersion: '0.2.1',
      isPackaged: true,
      execPath: 'C:\\Program Files\\Chute\\Chute.exe',
      userDataDir: os.tmpdir(),
      loginAdapter: {
        getOpenAtLogin: () => openAtLogin,
        setOpenAtLogin: (v) => {
          openAtLogin = v;
        },
      },
    });

    expect(svc.getLaunchAtStartup()).toBe(false);
    const res = svc.setLaunchAtStartup(true);
    expect(res.ok).toBe(true);
    expect(svc.getLaunchAtStartup()).toBe(true);
  });
});
