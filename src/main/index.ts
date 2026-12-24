import path from 'node:path';
import fs from 'node:fs';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  safeStorage,
  screen,
  session,
  shell,
  systemPreferences,
  Tray,
} from 'electron';
import { IPC_CHANNELS, ConfigureProviderRequest, SendCommandRequest } from '../shared/ipc';
import {
  AppSettings,
  BoundingBox,
  ChuteSkill,
  ComputerAction,
  ExecutionModeId,
  FailoverChainEntry,
  HudDisplayLevel,
  McpServerConfig,
  MemoryCategory,
  PermissionState,
  ProviderId,
  ScreenGeometry,
  SkillCategory,
  SttProviderId,
  TtsProviderId,
} from '../shared/types';
import { nextExecutionMode } from '../shared/modes';
import { LocalStore } from './db/store';
import { SecretVault } from './security/vault';
import { createOSDriver, OSDriver } from './os/driver';
import { normalizeHotkey } from './os/keys';
import { computeCaptureGeometry } from './os/screenGeometry';
import { AIProviderRegistry } from './ai/providers';
import { LocalModelManager } from './ai/localModels';
import { TTSService } from './ai/tts';
import { SkillManager } from './skills/manager';
import { SessionOrchestrator } from './engine/orchestrator';
import { TelemetryService } from './analytics/telemetry';
import { AutoUpdaterService } from './updater/autoUpdater';
import { SystemIntegrationService } from './system/systemIntegration';
import { ChuteMcpServer } from './mcp/mcpServer';
import { McpClientManager } from './mcp/mcpClient';

let hudWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let hudBoundsAnimTimer: ReturnType<typeof setInterval> | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let store: LocalStore;
let vault: SecretVault;
let osDriver: OSDriver;
let providers: AIProviderRegistry;
let localModels: LocalModelManager;
let ttsService: TTSService;
let skillManager: SkillManager;
let orchestrator: SessionOrchestrator;
let telemetry: TelemetryService;
let updater: AutoUpdaterService;
let systemIntegration: SystemIntegrationService;
let mcpClient: McpClientManager;
let mcpServer: ChuteMcpServer;

const isDev = !app.isPackaged;
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';

function getPreloadPath(): string {
  return path.join(__dirname, '..', 'preload', 'index.js');
}

function getRendererEntry(fileName: string): string {
  return path.join(__dirname, '..', '..', 'dist-renderer', fileName);
}

function getAppIconFilePath(): string | undefined {
  const fileName = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [
    path.join(process.resourcesPath, fileName),
    path.join(__dirname, '..', '..', 'build', fileName),
    path.join(app.getAppPath(), 'build', fileName),
    path.join(process.resourcesPath, 'build', fileName),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function getAppIcon(): Electron.NativeImage | undefined {
  const found = getAppIconFilePath();
  if (!found) return undefined;
  const img = nativeImage.createFromPath(found);
  return img.isEmpty() ? undefined : img;
}

/** Window bounds from the driver are physical pixels on Windows and Linux; Electron thinks in DIPs. */
function displayFor(bounds?: BoundingBox): Electron.Display {
  if (!bounds) return screen.getPrimaryDisplay();
  if (process.platform === 'win32') return screen.getDisplayMatching(screen.screenToDipRect(null, bounds));
  if (process.platform === 'linux') {
    const scale = screen.getPrimaryDisplay().scaleFactor || 1;
    return screen.getDisplayMatching({
      x: Math.round(bounds.x / scale),
      y: Math.round(bounds.y / scale),
      width: Math.round(bounds.width / scale),
      height: Math.round(bounds.height / scale),
    });
  }
  return screen.getDisplayMatching(bounds);
}

function geometryOf(display: Electron.Display): ScreenGeometry {
  return computeCaptureGeometry(
    {
      bounds: display.bounds,
      scaleFactor: display.scaleFactor,
      physicalBounds: process.platform === 'win32' ? screen.dipToScreenRect(null, display.bounds) : undefined,
    },
    osDriver.platform,
  );
}

/** The cursor and highlights are drawn on the display Chute is working on. */
function moveOverlayTo(display: Electron.Display): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const b = overlayWindow.getBounds();
  const d = display.bounds;
  if (b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height) overlayWindow.setBounds(d);
}

async function captureScreen(windowBounds?: BoundingBox): Promise<{ base64: string; geometry: ScreenGeometry } | undefined> {
  const display = displayFor(windowBounds);
  const geometry = geometryOf(display);
  const size = { width: geometry.imageWidth, height: geometry.imageHeight };
  moveOverlayTo(display);
  if (osDriver.capture) {
    try {
      const shot = await osDriver.capture({ displayId: display.id, ...size, quality: 0.7 });
      return { base64: shot.base64, geometry: { ...geometry, imageWidth: shot.width, imageHeight: shot.height } };
    } catch {
      // Older macOS, or no Screen Recording permission yet: Electron's capturer also makes macOS ask for it.
    }
  }
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : undefined);
    if (!source || source.thumbnail.isEmpty()) return undefined;
    const actual = source.thumbnail.getSize();
    return {
      base64: source.thumbnail.toJPEG(70).toString('base64'),
      geometry: { ...geometry, imageWidth: actual.width, imageHeight: actual.height },
    };
  } catch {
    return undefined;
  }
}

/** Reads permissions; macOS is the only system that has them. */
async function readPermissions(): Promise<PermissionState> {
  if (process.platform !== 'darwin') return { required: false, accessibility: true, screen: true };
  const accessibility = systemPreferences.isTrustedAccessibilityClient(false);
  const screenAccess = systemPreferences.getMediaAccessStatus('screen') === 'granted';
  return { required: true, accessibility, screen: screenAccess };
}

let runActive = false;

/** While Chute works, Esc stops it from any app; the rest of the time Esc belongs to the user. */
function setRunActive(active: boolean): void {
  if (active === runActive) return;
  runActive = active;
  if (active) {
    globalShortcut.register('Escape', () => orchestrator.interrupt());
  } else {
    globalShortcut.unregister('Escape');
  }
  if (process.platform === 'win32') {
    // Keeps Chute's own windows out of its screenshots, without hiding them from the user's recordings afterwards.
    hudWindow?.setContentProtection(active);
    overlayWindow?.setContentProtection(active);
  }
}

/** Runs one OS input: the target app needs the keyboard, and Chute's own Esc must not stop the run. */
async function aroundInput(action: ComputerAction, perform: () => Promise<void>): Promise<void> {
  if (hudWindow?.isFocused()) hudWindow.blur();
  const pressesEscape = action.type === 'hotkey' && normalizeHotkey(action.keys).key === 'escape';
  if (pressesEscape) globalShortcut.unregister('Escape');
  try {
    await perform();
  } finally {
    if (pressesEscape && runActive) globalShortcut.register('Escape', () => orchestrator.interrupt());
  }
}

function hardenWindow(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    // Vite's full reload in development navigates to the same page.
    if (url !== win.webContents.getURL()) event.preventDefault();
  });
}

async function capturePrimaryScreenBase64(): Promise<string | undefined> {
  const res = await captureScreen();
  return res?.base64;
}

function getTargetBoundsForLevel(
  level: HudDisplayLevel,
  wa: Electron.Rectangle,
): { x: number; y: number; width: number; height: number } {
  if (level === 'edge-pill') {
    const w = 104;
    const h = 104;
    return { x: wa.x + wa.width - w - 16, y: wa.y + 18, width: w, height: h };
  }
  if (level === 'compact') {
    const w = 560;
    const h = 74;
    return { x: Math.round(wa.x + (wa.width - w) / 2), y: wa.y + 18, width: w, height: h };
  }
  const w = 880;
  const h = 168;
  return { x: Math.round(wa.x + (wa.width - w) / 2), y: wa.y + 24, width: w, height: h };
}

function animateHudBounds(
  target: { x: number; y: number; width: number; height: number },
  durationMs = 260,
): void {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  if (hudBoundsAnimTimer) {
    clearInterval(hudBoundsAnimTimer);
    hudBoundsAnimTimer = null;
  }

  const start = hudWindow.getBounds();
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const dw = target.width - start.width;
  const dh = target.height - start.height;

  if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && Math.abs(dw) <= 2 && Math.abs(dh) <= 2) {
    return;
  }

  const startedAt = Date.now();
  hudWindow.setResizable(true);

  hudBoundsAnimTimer = setInterval(() => {
    if (!hudWindow || hudWindow.isDestroyed()) {
      if (hudBoundsAnimTimer) clearInterval(hudBoundsAnimTimer);
      hudBoundsAnimTimer = null;
      return;
    }
    const elapsed = Date.now() - startedAt;
    const rawT = Math.min(1, elapsed / durationMs);
    // Ease-out-cubic for silky deceleration into corner / center
    const ease = 1 - Math.pow(1 - rawT, 3);
    const next = {
      x: Math.round(start.x + dx * ease),
      y: Math.round(start.y + dy * ease),
      width: Math.max(80, Math.round(start.width + dw * ease)),
      height: Math.max(64, Math.round(start.height + dh * ease)),
    };
    hudWindow.setBounds(next);

    if (rawT >= 1) {
      if (hudBoundsAnimTimer) clearInterval(hudBoundsAnimTimer);
      hudBoundsAnimTimer = null;
      hudWindow.setBounds(target);
      hudWindow.setResizable(false);
    }
  }, 16);
}

function createHudWindow(): void {
  const display = screen.getPrimaryDisplay();
  const width = 880;
  const height = 196;
  const x = Math.round(display.workArea.x + (display.workArea.width - width) / 2);
  const y = display.workArea.y + 24;

  const appIcon = getAppIcon();

  hudWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    icon: appIcon,
    // A panel takes keystrokes without pulling the user's app to the background.
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: false,
    hasShadow: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (appIcon) {
    hudWindow.setIcon(appIcon);
  }

  if (isDev) {
    hudWindow.loadURL(`${DEV_SERVER_URL}/index.html`);
  } else {
    hudWindow.loadFile(getRendererEntry('index.html'));
  }

  hardenWindow(hudWindow);
  hudWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });

  hudWindow.on('close', (ev) => {
    if (!isQuitting && tray) {
      ev.preventDefault();
      hudWindow?.hide();
    }
  });

  hudWindow.on('closed', () => {
    hudWindow = null;
  });
}

function createOverlayWindow(): void {
  const display = screen.getPrimaryDisplay();
  const appIcon = getAppIcon();
  overlayWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    icon: appIcon,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  overlayWindow.setIgnoreMouseEvents(true);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  hardenWindow(overlayWindow);

  if (appIcon) {
    overlayWindow.setIcon(appIcon);
  }

  if (isDev) {
    overlayWindow.loadURL(`${DEV_SERVER_URL}/overlay.html`);
  } else {
    overlayWindow.loadFile(getRendererEntry('overlay.html'));
  }

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function registerShortcuts(): void {
  globalShortcut.unregisterAll();
  const settings = store.getSettings();

  // Summon / focus Chute HUD
  try {
    globalShortcut.register(settings.globalHotkey, () => {
      if (!hudWindow) return;
      if (hudWindow.isVisible()) {
        hudWindow.focus();
      } else {
        hudWindow.show();
        hudWindow.focus();
      }
    });
  } catch {
    // Ignore hotkey registration conflict
  }

  // Instant mode cycle shortcut (Hybrid -> Live Stream -> Fast-Path)
  try {
    globalShortcut.register(settings.modeCycleHotkey, () => {
      const current = store.getSettings().activeMode;
      const next = nextExecutionMode(current);
      store.updateSettings({ activeMode: next });
      hudWindow?.webContents.send(IPC_CHANNELS.SESSION_EVENT, {
        sessionId: 'system',
        mode: next,
        status: 'idle',
        message: `Switched mode to ${next}`,
        timestamp: Date.now(),
      });
    });
  } catch {
    // Ignore hotkey conflict
  }

  // Global Escape panic interrupt while acting
  try {
    globalShortcut.register('CommandOrControl+Shift+Escape', () => {
      orchestrator.interrupt();
    });
  } catch {
    // Ignore hotkey conflict
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.SESSION_SEND, async (_ev, req: SendCommandRequest) => {
    const res = await orchestrator.runCommand(req);
    void telemetry?.trackSessionCompleted({
      mode: req.mode || store.getSettings().activeMode,
      provider: res.usedProviderId,
      verified: res.verified,
      actionsCount: res.actionsCount,
      dryRun: req.dryRun ?? store.getSettings().dryRun,
    });
    return res;
  });

  ipcMain.handle(
    IPC_CHANNELS.SESSION_STEER,
    async (_ev, instruction: string, interruptCurrent?: boolean) => {
      const queued = orchestrator.queueSteering(instruction, Boolean(interruptCurrent));
      return { ok: queued, queued };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SESSION_ANSWER_QUESTION,
    async (_ev, questionId: string, answer: string) => {
      return { ok: orchestrator.answerQuestion(questionId, answer) };
    },
  );

  ipcMain.handle(IPC_CHANNELS.SESSION_INTERRUPT, async () => {
    return { ok: orchestrator.interrupt() };
  });

  ipcMain.handle(IPC_CHANNELS.MODE_SET, async (_ev, mode: ExecutionModeId) => {
    return store.updateSettings({ activeMode: mode });
  });

  ipcMain.handle(IPC_CHANNELS.MODE_CYCLE, async () => {
    const next = nextExecutionMode(store.getSettings().activeMode);
    return store.updateSettings({ activeMode: next });
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, async () => {
    return store.getSettings();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (_ev, patch: Partial<AppSettings>) => {
    const updated = store.updateSettings(patch);
    if (typeof patch.launchAtStartup === 'boolean') {
      systemIntegration?.setLaunchAtStartup(patch.launchAtStartup);
    }
    registerShortcuts();
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST, async () => {
    return providers.listProviders();
  });

  ipcMain.handle(
    IPC_CHANNELS.PROVIDER_LIST_MODELS,
    async (_ev, providerId: ProviderId, forceRefresh?: boolean) => {
      return providers.listModelsForProvider(providerId, Boolean(forceRefresh));
    },
  );

  ipcMain.handle(IPC_CHANNELS.PROVIDER_TEST, async (_ev, providerId: ProviderId, model?: string) => {
    return providers.testProviderConnection(providerId, model);
  });

  ipcMain.handle(IPC_CHANNELS.PROVIDER_CONFIGURE, async (_ev, req: ConfigureProviderRequest) => {
    return providers.configureProvider(req.id, {
      apiKey: req.apiKey,
      model: req.model,
      baseUrl: req.baseUrl,
    });
  });

  ipcMain.handle(IPC_CHANNELS.FAILOVER_GET, async () => {
    return providers.getFailoverChain();
  });

  ipcMain.handle(IPC_CHANNELS.FAILOVER_SET, async (_ev, chain: FailoverChainEntry[]) => {
    return providers.setFailoverChain(chain);
  });

  ipcMain.handle(IPC_CHANNELS.FAILOVER_RESET, async () => {
    return providers.resetFailoverChain();
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_MODELS_STATUS, async () => {
    return localModels.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_MODELS_CATALOG, async () => {
    return localModels.getCatalog();
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_MODELS_DOWNLOAD, async (_ev, tag: string) => {
    return localModels.downloadModel(tag, (progress) => {
      hudWindow?.webContents.send(IPC_CHANNELS.LOCAL_MODELS_PROGRESS, progress);
    });
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_MODELS_CANCEL, async (_ev, tag: string) => {
    return { ok: localModels.cancelDownload(tag) };
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_MODELS_DELETE, async (_ev, tag: string) => {
    return localModels.deleteModel(tag);
  });

  ipcMain.handle(IPC_CHANNELS.LOCAL_MODELS_USE, async (_ev, tag: string) => {
    return localModels.useModel(tag);
  });

  ipcMain.handle(IPC_CHANNELS.OS_CAPABILITIES, async () => {
    return osDriver.getCapabilities();
  });

  ipcMain.handle(IPC_CHANNELS.OS_INSPECT_TREE, async () => {
    return osDriver.inspectA11yTree();
  });

  ipcMain.handle(IPC_CHANNELS.OS_PERMISSIONS, async () => readPermissions());

  ipcMain.handle(IPC_CHANNELS.OS_OPEN_PERMISSION, async (_ev, kind: 'accessibility' | 'screen') => {
    if (process.platform !== 'darwin') return { ok: false };
    // Both calls also put Chute in the list, so the user only has to flip the switch.
    if (kind === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
    else await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => []);
    const pane = kind === 'accessibility' ? 'Privacy_Accessibility' : 'Privacy_ScreenCapture';
    await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_CLEAR, async () => {
    orchestrator.clearOverlay();
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_SESSIONS, async (_ev, limit?: number) => {
    return store.listSessions(limit);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_INTERACTIONS, async (_ev, sessionId: string) => {
    return store.listInteractions(sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_ACTIONS, async (_ev, sessionId: string) => {
    return store.listActionsForSession(sessionId);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_DELETE_SESSION, async (_ev, sessionId: string) => {
    store.deleteSession(sessionId);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.MEMORY_LIST, async () => {
    return store.listMemories(60);
  });

  ipcMain.handle(
    IPC_CHANNELS.MEMORY_ADD,
    async (_ev, req: { content: string; category?: MemoryCategory; appScope?: string }) => {
      return store.addMemory(req.content, req.category ?? 'fact', req.appScope);
    },
  );

  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE, async (_ev, id: string) => {
    store.deleteMemory(id);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_LIST, async () => {
    return skillManager.listSkills();
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_SAVE,
    async (_ev, skill: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }) => {
      return skillManager.saveSkill(skill);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_DELETE, async (_ev, id: string) => {
    skillManager.deleteSkill(id);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_TOGGLE, async (_ev, id: string, enabled: boolean) => {
    return skillManager.toggleSkill(id, enabled);
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_LEARN, async (_ev, req?: { appName?: string; goalHint?: string }) => {
    return skillManager.learnActiveApp(req);
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_EXPORT, async (_ev, id: string) => {
    return skillManager.exportSkillJson(id);
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_IMPORT, async (_ev, jsonText: string) => {
    return skillManager.importSkillJson(jsonText);
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_HUB_SEARCH,
    async (_ev, req?: { query?: string; category?: SkillCategory | 'all' }) => {
      return skillManager.searchHub(req);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_PUBLISH, async (_ev, id: string) => {
    return skillManager.publishToHub(id);
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_INSTALL, async (_ev, skill: ChuteSkill) => {
    return skillManager.installFromHub(skill);
  });

  ipcMain.handle(IPC_CHANNELS.METRICS_SUMMARY, async () => {
    return store.getMetricsSummary();
  });

  ipcMain.handle(IPC_CHANNELS.METRICS_NERD_STATS, async (_ev, limit?: number) => {
    return store.getNerdStats(limit ?? 30);
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_RESIZE_HUD, async (_ev, expandedOrHeight: boolean | number) => {
    if (!hudWindow) return;
    const currentLevel = store.getSettings().hudLevel;
    const bounds = hudWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const wa = display.workArea;

    if (currentLevel === 'edge-pill') {
      // In minimized Orb mode, expand top-right window cleanly when a Question Card is open
      const reqH = typeof expandedOrHeight === 'number' ? Math.ceil(expandedOrHeight) : expandedOrHeight ? 280 : 104;
      const isExpandedOrb = reqH > 124;
      const w = isExpandedOrb ? 380 : 104;
      const h = isExpandedOrb ? Math.max(180, Math.min(380, reqH)) : 104;
      const x = wa.x + wa.width - w - 16;
      const y = wa.y + 18;
      hudWindow.setResizable(true);
      hudWindow.setBounds({ x, y, width: w, height: h });
      hudWindow.setResizable(false);
      return;
    }

    const maxHeight = Math.max(320, Math.min(740, wa.height - 40));
    const requestedHeight =
      typeof expandedOrHeight === 'number'
        ? Math.ceil(expandedOrHeight)
        : expandedOrHeight
          ? 620
          : currentLevel === 'compact'
            ? 74
            : 184;
    const minHeight = currentLevel === 'compact' ? 64 : 140;
    const nextHeight = Math.max(minHeight, Math.min(maxHeight, requestedHeight));
    const maxY = wa.y + wa.height - nextHeight;
    const nextY = Math.max(wa.y, Math.min(bounds.y, maxY));

    if (Math.abs(bounds.height - nextHeight) <= 4 && Math.abs(bounds.y - nextY) <= 4) {
      return;
    }

    hudWindow.setResizable(true);
    hudWindow.setBounds({ x: bounds.x, y: nextY, width: bounds.width, height: nextHeight });
    hudWindow.setResizable(false);
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_SET_HUD_LEVEL, async (_ev, level: HudDisplayLevel) => {
    const updated = store.updateSettings({ hudLevel: level });
    if (hudWindow) {
      const display = screen.getDisplayMatching(hudWindow.getBounds());
      const target = getTargetBoundsForLevel(level, display.workArea);
      animateHudBounds(target, level === 'edge-pill' ? 280 : 240);
    }
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.TTS_VOICES, async () => {
    return ttsService.listVoices();
  });

  ipcMain.handle(IPC_CHANNELS.TTS_PROVIDERS, async () => {
    return ttsService.listProviders();
  });

  ipcMain.handle(IPC_CHANNELS.TTS_SET_KEY, async (_ev, provider: TtsProviderId, apiKey: string) => {
    return ttsService.setApiKey(provider, apiKey);
  });

  ipcMain.handle(
    IPC_CHANNELS.TTS_SYNTHESIZE,
    async (
      _ev,
      req: { text: string; provider?: TtsProviderId; voice?: string; rate?: number; pitch?: number },
    ) => {
      return ttsService.synthesize(req);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.TTS_TRANSCRIBE,
    async (
      _ev,
      req: { audioBase64: string; mimeType: string; language?: string; engine?: SttProviderId },
    ) => {
      return ttsService.transcribe(req);
    },
  );

  ipcMain.handle(IPC_CHANNELS.OVERLAY_SET_CAPTION, async (_ev, text: string | null, subtitle?: string, speaker?: 'user' | 'chute') => {
    orchestrator.setCaption(text, subtitle, speaker);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_HIDE, async () => {
    if (!hudWindow) return;
    if (hudWindow.isVisible()) hudWindow.hide();
    else hudWindow.show();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_EXTERNAL, async (_ev, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only https:// URLs can be opened externally.' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch {
      return { ok: false, error: 'Invalid URL' };
    }
  });

  ipcMain.handle(IPC_CHANNELS.UPDATER_GET_STATE, async () => {
    return updater.getState();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATER_CHECK, async () => {
    return updater.checkForUpdates();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATER_DOWNLOAD, async () => {
    return updater.downloadUpdate();
  });

  ipcMain.handle(IPC_CHANNELS.UPDATER_INSTALL, async () => {
    return updater.quitAndInstall();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_INTEGRATION_STATUS, async () => {
    return systemIntegration.getStatus();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_STARTUP, async (_ev, enabled: boolean) => {
    const result = systemIntegration.setLaunchAtStartup(Boolean(enabled));
    if (result.ok) {
      store.updateSettings({ launchAtStartup: result.enabled });
    }
    return result;
  });

  ipcMain.handle(
    IPC_CHANNELS.SYSTEM_INSTALL_SHORTCUTS,
    async (_ev, options?: { createStartMenu?: boolean; createDesktop?: boolean }) => {
      const result = await systemIntegration.installSystemShortcuts(options);
      if (result.ok) {
        void telemetry.consumeInstallerSummaryIfPresent();
      }
      return result;
    },
  );

  ipcMain.handle(IPC_CHANNELS.MCP_SERVER_STATUS, async () => {
    return mcpServer.getStatus();
  });

  ipcMain.handle(
    IPC_CHANNELS.MCP_SERVER_CONFIGURE,
    async (_ev, req: { enabled?: boolean; port?: number }) => {
      const patch: Partial<AppSettings> = {};
      if (typeof req.enabled === 'boolean') patch.mcpServerEnabled = req.enabled;
      if (typeof req.port === 'number' && req.port >= 1024 && req.port <= 65535) {
        patch.mcpServerPort = req.port;
      }
      const updated = store.updateSettings(patch);
      if (updated.mcpServerEnabled) {
        return mcpServer.start(updated.mcpServerPort);
      }
      return mcpServer.stop();
    },
  );

  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_LIST, async () => {
    return mcpClient.listServers();
  });

  ipcMain.handle(
    IPC_CHANNELS.MCP_CLIENT_ADD,
    async (_ev, req: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>) => {
      return mcpClient.addServer(req);
    },
  );

  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_DELETE, async (_ev, id: string) => {
    return mcpClient.deleteServer(id);
  });

  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_CONNECT, async (_ev, id: string) => {
    return mcpClient.connectServer(id);
  });

  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_DISCONNECT, async (_ev, id: string) => {
    return mcpClient.disconnectServer(id);
  });

  ipcMain.handle(
    IPC_CHANNELS.MCP_CLIENT_CALL_TOOL,
    async (_ev, req: { serverId: string; toolName: string; arguments?: Record<string, unknown> }) => {
      return mcpClient.callTool(req.serverId, req.toolName, req.arguments);
    },
  );

  ipcMain.handle(IPC_CHANNELS.MCP_CLIENT_TOOLS, async () => {
    return mcpClient.getAllTools();
  });
}

async function bootstrap(): Promise<void> {
  if (session?.defaultSession?.setPermissionRequestHandler) {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      if (permission === 'media' || permission === 'mediaKeySystem') {
        callback(true);
        return;
      }
      callback(false);
    });
  }

  if (process.platform === 'darwin' && app.dock) {
    const appIcon = getAppIcon();
    if (appIcon) app.dock.setIcon(appIcon);
  }

  const userData = app.getPath('userData');
  store = new LocalStore(path.join(userData, 'chute.sqlite'));
  await store.init();

  vault = new SecretVault(path.join(userData, 'vault.json'), safeStorage);
  osDriver = createOSDriver();
  providers = new AIProviderRegistry(vault, store);
  localModels = new LocalModelManager(store, providers);
  ttsService = new TTSService(store, vault);
  telemetry = new TelemetryService(store, {
    appVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    userDataDir: userData,
  });
  systemIntegration = new SystemIntegrationService({
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    userDataDir: userData,
    iconPath: getAppIconFilePath(),
    loginAdapter: {
      getOpenAtLogin: () =>
        app.getLoginItemSettings({ path: process.execPath, args: ['--autostart'] }).openAtLogin,
      setOpenAtLogin: (enabled: boolean) =>
        app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--autostart'] }),
    },
  });
  updater = new AutoUpdaterService({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    store,
    telemetry,
    onStateChange: (state) => {
      hudWindow?.webContents.send(IPC_CHANNELS.UPDATER_STATUS, state);
    },
  });
  skillManager = new SkillManager(store, osDriver, providers, globalThis.fetch, capturePrimaryScreenBase64);
  mcpClient = new McpClientManager(store);
  orchestrator = new SessionOrchestrator(
    store,
    osDriver,
    providers,
    {
      captureScreenshotBase64: capturePrimaryScreenBase64,
      captureScreenshotWithMeta: captureScreen,
      getGeometry: (bounds) => geometryOf(displayFor(bounds)),
      aroundInput,
      speak: (text) => {
        hudWindow?.webContents.send(IPC_CHANNELS.SESSION_EVENT, {
          sessionId: 'system',
          mode: store.getSettings().activeMode,
          status: 'acting',
          speak: text,
          timestamp: Date.now(),
        });
      },
      openFile: async (filePath: string) => {
        const failure = await shell.openPath(filePath);
        if (failure) throw new Error(failure);
      },
      documentsDir: path.join(app.getPath('documents'), 'Chute'),
      onSessionEvent: (event) => {
        setRunActive(event.status === 'thinking' || event.status === 'acting');
        hudWindow?.webContents.send(IPC_CHANNELS.SESSION_EVENT, event);
      },
      onOverlayUpdate: (state) => {
        overlayWindow?.webContents.send(IPC_CHANNELS.OVERLAY_UPDATE, state);
      },
    },
    skillManager,
    mcpClient,
  );
  mcpServer = new ChuteMcpServer(store, osDriver, orchestrator, app.getVersion());

  // Ready before the first command instead of during it.
  void osDriver.warmUp?.().catch((err: unknown) => console.error('[chute] Native helper:', err));

  registerIpcHandlers();
  createOverlayWindow();
  createHudWindow();
  createSystemTray();
  registerShortcuts();
  updater.startBackgroundSchedule();
  if (store.getSettings().mcpServerEnabled) {
    void mcpServer.start();
  }
  void mcpClient.connectEnabledServers();
  void telemetry.trackStartupAndInstallerSummary(systemIntegration.getLaunchAtStartup());
}

function setHudLevelFromMain(level: HudDisplayLevel): void {
  const updated = store.updateSettings({ hudLevel: level });
  if (!hudWindow) return;
  const display = screen.getDisplayMatching(hudWindow.getBounds());
  const target = getTargetBoundsForLevel(level, display.workArea);
  hudWindow.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, updated);
  hudWindow.show();
  hudWindow.focus();
  animateHudBounds(target, level === 'edge-pill' ? 280 : 240);
}

function buildTrayMenu(): Menu {
  const settings = store.getSettings();
  return Menu.buildFromTemplate([
    { label: `Chute v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    {
      label: 'Show Full HUD',
      click: () => setHudLevelFromMain('full'),
    },
    {
      label: 'Compact Command Bar',
      click: () => setHudLevelFromMain('compact'),
    },
    {
      label: 'Minimize to Animated Orb',
      click: () => setHudLevelFromMain('edge-pill'),
    },
    { type: 'separator' },
    {
      label: settings.dryRun ? 'Switch to LIVE Control' : 'Switch to DRY-RUN Preview',
      click: () => {
        const updated = store.updateSettings({ dryRun: !settings.dryRun });
        hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, updated);
        tray?.setContextMenu(buildTrayMenu());
      },
    },
    {
      label: 'Check for Updates',
      click: () => {
        void updater.checkForUpdates();
        hudWindow?.show();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Chute',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function createSystemTray(): void {
  const icon = getAppIcon();
  if (!icon) return;
  const trayIcon = process.platform === 'darwin' ? icon.resize({ width: 18, height: 18 }) : icon;
  tray = new Tray(trayIcon);
  tray.setToolTip('Chute — Computering Assistant');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => {
    if (!hudWindow) {
      createHudWindow();
      return;
    }
    if (hudWindow.isVisible()) {
      hudWindow.focus();
    } else {
      hudWindow.show();
      hudWindow.focus();
    }
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('dev.chute.app');
}

// Two copies would overwrite each other's database and fight over the shortcuts.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    hudWindow?.show();
    hudWindow?.focus();
  });
  void app.whenReady().then(bootstrap);
}

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  if (hudBoundsAnimTimer) {
    clearInterval(hudBoundsAnimTimer);
    hudBoundsAnimTimer = null;
  }
  updater?.stopBackgroundSchedule();
  void mcpServer?.stop();
  mcpClient?.disposeAll();
  tray?.destroy();
  tray = null;
  globalShortcut.unregisterAll();
  osDriver?.dispose();
  store?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
