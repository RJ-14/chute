import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  net,
  powerMonitor,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
  systemPreferences,
  utilityProcess,
  Tray,
} from 'electron';
import { IPC_CHANNELS, ConfigureProviderRequest, SendCommandRequest } from '../shared/ipc';
import {
  AppSettings,
  BarPosition,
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
import { VaultClient, VaultProcess } from './identity/client';
import { sameOn, SignInDeps } from './identity/pages';
import { SignIn } from './identity/signIn';
import { SignUp } from './identity/signUp';
import { People } from './people/people';
import { MemberInput, OWNER } from '../shared/people';
import { Profiles } from './voice/profiles';
import { VoiceService, Voices } from './voice/service';
import { ListenProcess, Listening } from './voice/listening';
import { ListeningRequest, modelsFor, ownModel, SPEECH_MODELS, SpeechModelId } from '../shared/listening';
import { WakeProcess, WakeService } from './voice/wake';
import { ComputerSound, soundPart } from './voice/computerSound';
import { translate } from './ai/translate';
import { resolveNativeAsset } from './os/nativeAssets';
import { documentTitle, Follow } from '../shared/follow';
import { VoiceRequest } from '../shared/voice';
import { Person, PERSON_KEYS } from '../shared/person';
import type { Confirmation } from './identity/serve';
import { setOutgoingFilter } from './ai/wire';
import type { ItemView } from '../shared/identity';
import { createOSDriver, OSDriver, PointerStep } from './os/driver';
import { StayAwake } from './system/stayAwake';
import { createStaleGrantCleaner } from './system/macPermissions';
import { RuleBook } from './rules/ruleBook';
import { RuleInput } from '../shared/rules';
import { PermissionInput } from '../shared/permissions';
import { openBarWindow } from './extensions/barWindow';
import { Refused } from './extensions/gate';
import { ExtensionHost, registerExtensionScheme } from './extensions/host';
import { loadExtension } from './extensions/loader';
import { ExtensionService } from './extensions/service';
import { DISCONNECT_KEYS, SessionBar } from './extensions/sessionBar';
import { Device, DeviceScreen, ExtensionSettingsRequest } from '../shared/extensions';
import { blackOut, Shield, toImageAreas } from './rules/shield';
import { BAR_WIDTH, HudPlacement, isOrb, ORB_WINDOW, scaleFor, sizeKey } from './hudWindow';
import { normalizeHotkey, sameShortcut } from './os/keys';
import { AutomationService } from './automation/service';
import { AutomationState, Draft } from '../shared/automation';
import { AutomationAction } from '../shared/ipc';
import { computeCaptureGeometry } from './os/screenGeometry';
import { AIProviderRegistry } from './ai/providers';
import { LocalModelManager } from './ai/localModels';
import { TTSService } from './ai/tts';
import { SkillManager } from './skills/manager';
import { SessionOrchestrator } from './engine/orchestrator';
import { UserInputWatcher } from './engine/controlHandover';
import { NetworkService, Scanner } from './network/service';
import { toOpenableUrl } from './security/urls';
import { callIt, deviceTarget, NetworkRequest } from '../shared/network';
import { Learner } from './engine/learner';
import { TelemetryService } from './analytics/telemetry';
import { AutoUpdaterService } from './updater/autoUpdater';
import { SystemIntegrationService } from './system/systemIntegration';
import { watchLock } from './system/lock';
import { ChuteMcpServer } from './mcp/mcpServer';
import { McpClientManager } from './mcp/mcpClient';

let hudWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let hudPlacement: HudPlacement | undefined;
let tray: Tray | null = null;
let isQuitting = false;
let store: LocalStore;
let vault: SecretVault;
/** The user's logins, in a process of their own; `vault` above holds Chute's API keys. */
let identities: VaultClient;
let osDriver: OSDriver;
let people: People;
let voices: VoiceService;
let wake: WakeService;
let listening: Listening;
let computerSound: ComputerSound | undefined;
/** The transcript that was saved last: the only file the page can have opened by itself. */
let lastFollow: string | undefined;
let ruleBook: RuleBook;
let shield: Shield;
let automations: AutomationService;
let screenLocked = false;
let batteryHeard: ((percent: number) => void) | undefined;
let providers: AIProviderRegistry;
let localModels: LocalModelManager;
let ttsService: TTSService;
let skillManager: SkillManager;
let orchestrator: SessionOrchestrator;
let network: NetworkService;
let learner: Learner;
let telemetry: TelemetryService;
let updater: AutoUpdaterService;
let systemIntegration: SystemIntegrationService;
let mcpClient: McpClientManager;
let mcpServer: ChuteMcpServer;
let extensions: ExtensionService | undefined;
let sessionBar: SessionBar | undefined;
const stayAwake = new StayAwake({ start: () => powerSaveBlocker.start('prevent-display-sleep'), stop: (id) => void powerSaveBlocker.stop(id) }, () => !powerMonitor.isOnBatteryPower());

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

function geometryOf(display: Electron.Display, maxWidth?: number): ScreenGeometry {
  return computeCaptureGeometry(
    {
      bounds: display.bounds,
      scaleFactor: display.scaleFactor,
      physicalBounds: process.platform === 'win32' ? screen.dipToScreenRect(null, display.bounds) : undefined,
    },
    osDriver.platform,
    maxWidth,
  );
}

/** The cursor and highlights are drawn on the display Chute is working on. */
function moveOverlayTo(display: Electron.Display): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const b = overlayWindow.getBounds();
  const d = display.bounds;
  if (b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height) overlayWindow.setBounds(d);
}

type Shot = { base64: string; geometry: ScreenGeometry };

/** The only way to a screenshot: what the user's rules hide is painted black before anything else sees it. */
async function captureScreen(
  windowBounds?: BoundingBox,
  highRes = false,
  opts?: { maxWidth?: number; quality?: number },
): Promise<Shot | undefined> {
  // Linux cannot leave one window out.
  if (vaultOnScreen && process.platform === 'linux') return undefined;
  // The before/after union covers windows that move or close mid-capture;
  // running the first check alongside the capture keeps that coverage
  // without putting a window-list round trip in front of every screenshot.
  const [before, shot] = await Promise.all([shield.areas(), takeShot(windowBounds, highRes, opts)]);
  if (!before || !shot) return undefined;
  // A window can move or open while the picture is taken.
  const after = shot && (await shield.areas());
  if (!after) return undefined;
  const areas = toImageAreas([...before, ...after], shot.geometry);
  if (areas.length === 0) return shot;
  const { imageWidth: width, imageHeight: height } = shot.geometry;
  const bitmap = nativeImage.createFromBuffer(Buffer.from(shot.base64, 'base64')).toBitmap();
  if (bitmap.length !== width * height * 4) return undefined;
  blackOut(bitmap, width, height, areas);
  return { ...shot, base64: nativeImage.createFromBitmap(bitmap, { width, height }).toJPEG(highRes ? 85 : (opts?.quality ?? 70)).toString('base64') };
}

async function takeShot(
  windowBounds?: BoundingBox,
  highRes = false,
  opts?: { maxWidth?: number; quality?: number },
): Promise<Shot | undefined> {
  const display = displayFor(windowBounds);
  const geometry = geometryOf(display, opts?.maxWidth);
  let size = { width: geometry.imageWidth, height: geometry.imageHeight };
  if (highRes) {
    const scale = display.scaleFactor || 1;
    const nativeW = Math.round(display.bounds.width * scale);
    const nativeH = Math.round(display.bounds.height * scale);
    const ratio = Math.min(1, 3200 / Math.max(1, nativeW));
    size = { width: Math.round(nativeW * ratio), height: Math.round(nativeH * ratio) };
  }
  const quality = highRes ? 85 : (opts?.quality ?? 70);
  moveOverlayTo(display);
  if (osDriver.capture) {
    try {
      const shot = await osDriver.capture({ displayId: display.id, ...size, quality });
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
      base64: source.thumbnail.toJPEG(quality).toString('base64'),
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

// A development run is Electron's own app, whose permissions are not ours to clear.
const clearStaleGrant = app.isPackaged ? createStaleGrantCleaner('dev.chute.app') : async () => undefined;

let runActive = false;
/** The accounts are in Chute's window, so that window may be in no screenshot. */
let vaultOnScreen = false;

function protectWindows(): void {
  // Only Windows needs it for a run, to keep Chute out of its own screenshots; the user's recordings show it again afterwards.
  const working = runActive && process.platform === 'win32';
  hudWindow?.setContentProtection(working || vaultOnScreen);
  if (process.platform === 'win32') overlayWindow?.setContentProtection(working);
}

/** While Chute works, Esc stops it from any app; the rest of the time Esc belongs to the user. */
const inputWatcher = new UserInputWatcher();
let inputTimer: NodeJS.Timeout | undefined;

/**
 * While Chute controls the PC, watch for the user moving the mouse or
 * pressing a key: Chute keeps working and warns ("I'm working — leave me
 * alone, or take back control"); only the explicit button pauses it (see
 * controlHandover.ts). Chute's own input is reported via aroundInput so it
 * is never mistaken for the user's. Needs on-device verification: synthetic
 * input resets the OS idle timer on some platforms, hence the quiet window.
 */
function watchUserInput(on: boolean): void {
  clearInterval(inputTimer);
  inputTimer = undefined;
  if (!on) return;
  inputWatcher.noteOwnInput(Date.now(), screen.getCursorScreenPoint());
  inputTimer = setInterval(() => {
    const kind = inputWatcher.sample({
      at: Date.now(),
      cursor: screen.getCursorScreenPoint(),
      idleSeconds: powerMonitor.getSystemIdleTime(),
    });
    if (kind) orchestrator.noteUserInput();
  }, 200);
}

function setRunActive(active: boolean): void {
  if (active === runActive) return;
  runActive = active;
  protectWindows();
}

/**
 * Plain Esc and the input watcher belong to Chute only while it actually
 * controls the PC (including warned). While the user has control — paused
 * or background-only — Esc is theirs again; Cmd/Ctrl+Shift+Esc still stops.
 */
let controlActive = false;
function setControlActive(active: boolean): void {
  if (active === controlActive) return;
  controlActive = active;
  if (active) {
    globalShortcut.register('Escape', () => orchestrator.interrupt());
  } else {
    globalShortcut.unregister('Escape');
  }
  watchUserInput(active);
}

let pointerTimer: NodeJS.Timeout | undefined;
/** A device holds the button down. */
let buttonHeld = false;

/** Chute's own windows let its clicks through, until a moment after the last one: a click arrives later than it was sent. */
function clicksPassThrough(on: boolean, fromDevice = false): void {
  clearTimeout(pointerTimer);
  const set = (through: boolean) => {
    hudWindow?.setIgnoreMouseEvents(through);
    // Somebody at the computer can always press Disconnect, whatever the device does.
    sessionBar?.passThrough(through && !fromDevice);
  };
  if (on) set(true);
  else if (!buttonHeld) pointerTimer = setTimeout(() => set(false), 120);
}

/** A part of a drag from a device. */
async function pointerStep(step: PointerStep): Promise<void> {
  if (!osDriver.pointer) throw new Error('Not possible on this system.');
  if (hudWindow?.isFocused()) hudWindow.blur();
  if (step.phase !== 'move') buttonHeld = step.phase === 'down';
  clicksPassThrough(true, true);
  try {
    await osDriver.pointer(step);
  } finally {
    clicksPassThrough(false);
  }
}

/** Runs one OS input: the target app needs the keyboard, and Chute's own Esc must not stop the run. */
async function aroundInput(action: ComputerAction, perform: () => Promise<void>, fromDevice = false): Promise<void> {
  inputWatcher.noteOwnInput(Date.now());
  sessionBar?.cancelAsk();
  if (hudWindow?.isFocused()) hudWindow.blur();
  // Chute's window may lie over the very spot it has to click.
  const pointer = action.type === 'click' || action.type === 'scroll' || action.type === 'drag' || action.type === 'move';
  if (pointer) clicksPassThrough(true, fromDevice);
  const pressesEscape = action.type === 'hotkey' && normalizeHotkey(action.keys).key === 'escape';
  if (pressesEscape) globalShortcut.unregister('Escape');
  try {
    await perform();
  } finally {
    if (pointer) {
      clicksPassThrough(false);
    }
    if (pressesEscape && controlActive) globalShortcut.register('Escape', () => orchestrator.interrupt());
    inputWatcher.noteOwnInput(Date.now(), screen.getCursorScreenPoint());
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

/**
 * Windows puts a window with the default always-on-top level right behind the taskbar each time it is activated.
 * The taskbar is not always on top itself, so that could bury the bar under every other window.
 */
const HUD_LEVEL = process.platform === 'win32' ? 'screen-saver' : 'floating';

const barArea = (row: BarPosition): Electron.Rectangle => ({ x: row.x, y: row.y, width: BAR_WIDTH, height: ORB_WINDOW });

/** Makes the window and what is drawn in it the size of the setting. */
function applySize(): void {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  const scale = scaleFor(store.getSettings().size, screen.getDisplayMatching(hudWindow.getBounds()).workArea);
  hudPlacement?.setScale(scale);
  hudWindow.webContents.setZoomFactor(scale);
}

function createHudWindow(): void {
  const { hudLevel, barPosition, size } = store.getSettings();
  const display = barPosition && !isOrb(hudLevel) ? screen.getDisplayMatching(barArea(barPosition)) : screen.getPrimaryDisplay();
  const appIcon = getAppIcon();
  const scale = scaleFor(size, display.workArea);

  hudWindow = new BrowserWindow({
    ...HudPlacement.initialBounds(hudLevel, display.workArea, barPosition, scale),
    icon: appIcon,
    // A panel takes keystrokes without pulling the user's app to the background.
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    // A click on the taskbar icon brings Chute forward; it should never put it away.
    minimizable: process.platform !== 'win32',
    skipTaskbar: false,
    hasShadow: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  hudWindow.setAlwaysOnTop(true, HUD_LEVEL);
  // A page that is gone cannot stop it, and the computer would stay softer.
  hudWindow.webContents.on('did-start-loading', () => computerSound?.stop());
  hudWindow.webContents.on('render-process-gone', () => computerSound?.stop());

  if (appIcon) {
    hudWindow.setIcon(appIcon);
  }

  if (isDev) {
    hudWindow.loadURL(`${DEV_SERVER_URL}/index.html`);
  } else {
    hudWindow.loadFile(getRendererEntry('index.html'));
  }

  hudPlacement = new HudPlacement(
    hudWindow,
    (bounds) => screen.getDisplayMatching(bounds).workArea,
    () => systemPreferences.getAnimationSettings().prefersReducedMotion,
    barPosition,
    (row) => {
      hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, store.updateSettings({ barPosition: row }));
    },
    scale,
  );

  // Chromium keeps a zoom of its own for the page; only the setting counts, so there is never one the user cannot see.
  hudWindow.webContents.on('did-navigate', applySize);
  hudWindow.webContents.on('before-input-event', (event, input) => {
    const now = store.getSettings().size;
    const next = sizeKey(input, now);
    if (!next) return;
    event.preventDefault();
    if (next === now) return;
    hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, store.updateSettings({ size: next }));
    applySize();
  });

  // Dragging sends a stream of these; the place counts when it ends.
  let moving: NodeJS.Timeout | undefined;
  hudWindow.on('move', () => {
    clearTimeout(moving);
    moving = setTimeout(() => {
      if (hudWindow && !hudWindow.isDestroyed()) hudPlacement?.userMoved();
    }, 250);
  });

  // Chosen in the taskbar or with Alt+Tab, so not by a click on the orb itself: the user wants the bar.
  let left = false;
  hudWindow.on('blur', () => {
    left = true;
  });
  hudWindow.on('focus', () => {
    if (!left || runActive || !hudWindow || !isOrb(store.getSettings().hudLevel)) return;
    const { x, y } = screen.getCursorScreenPoint();
    const b = hudWindow.getBounds();
    if (x < b.x || y < b.y || x >= b.x + b.width || y >= b.y + b.height) showHud('full');
  });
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
      showHud('full');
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
  sessionBar?.refreshKeys();
}

/** The old switches allowed more than asking, and became a level at this start. */
let levelCarried = false;
const fromHud = (ev: Electron.IpcMainInvokeEvent): boolean => Boolean(hudWindow) && ev.senderFrame === hudWindow!.webContents.mainFrame;

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.SESSION_SEND, async (_ev, req: SendCommandRequest) => {
    automations.userStarts();
    const res = await orchestrator.runCommand({ ...req, origin: undefined });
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
    async (_ev, instruction: string, interruptCurrent?: boolean, who?: string) => {
      const queued = orchestrator.queueSteering(instruction, Boolean(interruptCurrent), who);
      return { ok: queued, queued };
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SESSION_ANSWER_QUESTION,
    async (_ev, questionId: string, answer: string, spoken?: { who?: string }) => {
      return { ok: orchestrator.answerQuestion(questionId, answer, spoken) };
    },
  );

  ipcMain.handle(IPC_CHANNELS.SESSION_INTERRUPT, async () => {
    return { ok: orchestrator.interrupt() };
  });

  // Giving control back to Chute; the click is the notice and consent.
  ipcMain.handle(IPC_CHANNELS.SESSION_RESUME, async () => {
    return { ok: orchestrator.resumeControl() };
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_TAKE_CONTROL, async () => {
    return { ok: orchestrator.takeControl() };
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_BACKGROUND, async (_ev, allowed: boolean) => {
    return { ok: orchestrator.setBackgroundWork(Boolean(allowed)) };
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_UNDO, async (_ev, changeId?: string) => orchestrator.undoLastRun(changeId));

  ipcMain.handle(IPC_CHANNELS.SHORTCUTS_LIST, async () => store.listShortcuts());

  ipcMain.handle(
    IPC_CHANNELS.SHORTCUTS_SAVE,
    async (_ev, req: { name: string; sessionId: string; prompt: string }) =>
      store.saveShortcut({ name: req.name, prompt: req.prompt, steps: store.stepsOfRun(req.sessionId, req.prompt) }),
  );

  /** What went wrong is a sentence for the user, not an error of the program. */
  const orError = async <T extends object>(work: () => Promise<T>): Promise<T | { error: string }> => {
    try {
      return await work();
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  };
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_STATE, async () => automations.state());
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_PROPOSE, (_ev, draft: Draft, who?: string) =>
    orError(async () => {
      const asker = people.asker(who);
      return { startedId: (await automations.propose(draft, asker.owner ? 'user' : { name: asker.name })).started?.id };
    }),
  );
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_ACCEPT, (_ev, id: string, draft: Draft) =>
    orError(async () => {
      const before = store.getSettings().dryRun;
      await automations.accept(id, draft);
      const settings = store.getSettings();
      if (settings.dryRun !== before) {
        hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, settings);
        tray?.setContextMenu(buildTrayMenu());
      }
      return {};
    }),
  );
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_REFUSE, async (_ev, id: string) => void automations.refuse(id));
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_CHANGE, (_ev, id: string, draft: Draft) => orError(async () => (await automations.change(id, draft), {})));
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_ACTION, async (_ev, id: string, action: AutomationAction) => {
    if (action === 'run') automations.runNow(id);
    else if (action === 'remove') automations.remove(id);
    else automations.setState(id, action);
  });
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_ANSWER, async (_ev, cardId: string, value: string) => void automations.answer(cardId, value));
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_JOURNAL, async () => automations.journal());
  ipcMain.handle(IPC_CHANNELS.AUTOMATIONS_FORGET, async (_ev, ids: string[]) => {
    for (const id of ids) automations.removeEntry(id);
    return automations.journal();
  });
  ipcMain.handle(IPC_CHANNELS.VAULT_ASK, async (ev, request: unknown) => {
    // Only the bar's own page; the overlay and anything that would load inside a page have nothing to ask.
    if (!hudWindow || ev.senderFrame !== hudWindow.webContents.mainFrame) return { ok: false, error: 'Not allowed.' };
    return identities.fromPage(request);
  });
  ipcMain.on(IPC_CHANNELS.VAULT_ON_SCREEN, (ev, on: boolean) => {
    if (ev.sender !== hudWindow?.webContents) return;
    vaultOnScreen = Boolean(on);
    protectWindows();
    extensions?.block('vault', vaultOnScreen);
  });
  ipcMain.on(IPC_CHANNELS.AUTOMATIONS_BATTERY, (_ev, percent: number) => batteryHeard?.(percent));

  const { permissions } = ruleBook;
  const onlyHud = (ev: Electron.IpcMainInvokeEvent) => {
    if (!fromHud(ev)) throw new Error('Not allowed.');
  };
  permissions.onGod = (god) => hudWindow?.webContents.send(IPC_CHANNELS.PERMISSIONS_GOD_CHANGED, god);
  ipcMain.handle(IPC_CHANNELS.NETWORK_ASK, async (ev, request: NetworkRequest) => (onlyHud(ev), network.handle(request)));
  ipcMain.handle(IPC_CHANNELS.NETWORK_OPEN, async (ev, deviceId: string, index: number) => {
    onlyHud(ev);
    const device = network.state().here?.devices.find((d) => d.id === deviceId);
    const service = device?.services[index];
    if (service?.url) return shell.openExternal(toOpenableUrl(service.url));
    if (!service?.path) return undefined;
    // On Windows a place on another computer opens in Explorer; elsewhere it is a link to connect to.
    if (process.platform !== 'win32' && service.path.startsWith('\\\\')) await shell.openExternal(`smb://${device!.address}/`);
    else await shell.openPath(service.path);
    return undefined;
  });
  ipcMain.handle(IPC_CHANNELS.PERMISSIONS_STATE, async () => {
    const carried = levelCarried;
    levelCarried = false;
    return { rules: permissions.list(), god: permissions.god, ...(carried && { carried }) };
  });
  ipcMain.handle(IPC_CHANNELS.EXTENSION_SETTINGS, async (ev, request: ExtensionSettingsRequest) => {
    onlyHud(ev);
    if (request.do === 'on') extensions?.setOn(Boolean(request.on));
    else if (request.do === 'open') extensions?.openSettings();
    else if (request.do === 'disconnect') extensions?.disconnect();
    else if (request.do === 'remove') extensions?.removeDevice(String(request.id));
    return extensions?.state() ?? null;
  });
  ipcMain.handle(IPC_CHANNELS.PERMISSIONS_SAVE, async (ev, rule: PermissionInput) => (onlyHud(ev), permissions.save(rule)));
  ipcMain.handle(IPC_CHANNELS.PERMISSIONS_REMOVE, async (ev, id: string) => (onlyHud(ev), permissions.remove(id)));
  ipcMain.handle(IPC_CHANNELS.PERMISSIONS_GOD, async (ev, on: 'hour' | 'forever' | 'off') => {
    onlyHud(ev);
    if (on === 'hour' || on === 'forever') return permissions.startGod(on === 'forever');
    permissions.endGod();
    return null;
  });
  ipcMain.handle(IPC_CHANNELS.PERMISSIONS_PICK, async (ev, what: 'folder' | 'file') => {
    onlyHud(ev);
    const options: Electron.OpenDialogOptions = { title: what === 'folder' ? 'Choose a folder' : 'Choose a file', properties: [what === 'folder' ? 'openDirectory' : 'openFile', 'dontAddToRecent'] };
    const picked = await (hudWindow ? dialog.showOpenDialog(hudWindow, options) : dialog.showOpenDialog(options));
    return picked.canceled ? undefined : picked.filePaths[0];
  });

  ipcMain.handle(IPC_CHANNELS.RULES_LIST, async () => ruleBook.list());
  ipcMain.handle(IPC_CHANNELS.RULES_SAVE, async (_ev, rule: RuleInput) => ruleBook.save(rule));
  ipcMain.handle(IPC_CHANNELS.RULES_REMOVE, async (_ev, id: string) => ruleBook.remove(id));
  ipcMain.handle(IPC_CHANNELS.RULES_SUGGESTION, async (_ev, id: string, yes: boolean) => ruleBook.answerSuggestion(id, yes));

  ipcMain.handle(IPC_CHANNELS.SHORTCUTS_DELETE, async (_ev, id: string) => store.deleteShortcut(id));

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

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (ev, { level, ...rest }: Partial<AppSettings>) => {
    // Working without a limit is turned on in Chute's own window, after reading what it means.
    if (rest.maxAgentSteps !== undefined && !fromHud(ev) && !(rest.maxAgentSteps >= 1)) delete rest.maxAgentSteps;
    const { voiceRecognition, voiceListenTo, voiceLearning, voiceSeparation, wakeWord, wakeWordPaused, wakeMicrophone, ...others } = rest;
    // Whom Chute listens to, and when, is chosen in its own window too.
    const patch: Partial<AppSettings> = fromHud(ev) ? rest : others;
    // How free Chute is, is chosen in its own window and nowhere else.
    if (level !== undefined && fromHud(ev)) ruleBook.permissions.setLevel(level);
    const updated = store.updateSettings(patch);
    if (typeof patch.launchAtStartup === 'boolean') {
      systemIntegration?.setLaunchAtStartup(patch.launchAtStartup);
    }
    if (typeof patch.stayAwake === 'boolean') stayAwake.update(patch.stayAwake);
    if (patch.readWorkers !== undefined) osDriver?.setReadWorkers?.(updated.readWorkers);
    if (patch.vaultLockMinutes) identities.configure();
    if (patch.size) applySize();
    if (patch.voiceRecognition !== undefined || patch.voiceSeparation !== undefined) void voices.switched();
    if (patch.wakeWord !== undefined || patch.wakeWordPaused !== undefined) {
      wake.again();
      tray?.setContextMenu(buildTrayMenu());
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
    const done = providers.configureProvider(req.id, {
      apiKey: req.apiKey,
      model: req.model,
      baseUrl: req.baseUrl,
    });
    await vault.flush();
    return done;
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
    await clearStaleGrant(kind, (await readPermissions())[kind]);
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
    learner.forgetSession(sessionId);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.MEMORY_LIST, async () => {
    return store.listMemories(200, 'all');
  });

  ipcMain.handle(
    IPC_CHANNELS.MEMORY_ADD,
    async (_ev, req: { content: string; category?: MemoryCategory; appScope?: string; of?: string }) => {
      return store.addMemory(req.content, req.category ?? 'fact', req.appScope, req.of);
    },
  );

  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE, async (_ev, id: string) => {
    store.deleteMemory(id);
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.MEMORY_SHARE, async (ev, id: string, shared: boolean) => (onlyHud(ev), store.shareMemory(id, Boolean(shared))));

  ipcMain.handle(IPC_CHANNELS.PEOPLE_STATE, async () => people.state());
  ipcMain.handle(IPC_CHANNELS.PEOPLE_SAVE, (ev, person: MemberInput) => orError(async () => (onlyHud(ev), people.save(person), people.state())));
  ipcMain.handle(IPC_CHANNELS.PEOPLE_REMOVE, (ev, id: string) =>
    orError(async () => {
      onlyHud(ev);
      people.remove(id);
      voices.forget(id);
      dropListener(id);
      return people.state();
    }),
  );
  ipcMain.handle(IPC_CHANNELS.PEOPLE_CHOOSE, async (ev, id: string | null) => (onlyHud(ev), people.choose(id), people.state()));
  ipcMain.handle(IPC_CHANNELS.VOICES_ASK, async (ev, request: VoiceRequest) => {
    onlyHud(ev);
    const reply = await voices.ask(request);
    if (request.do === 'forget') dropListener(request.member);
    if (request.do === 'removeAll') {
      const settings = store.updateSettings({ voiceRecognition: false, voiceListenTo: 'everyone', voiceSeparation: false });
      hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, settings);
    }
    return reply;
  });
  ipcMain.on(IPC_CHANNELS.VOICES_HEAR, (ev, turn: string, samples: Float32Array) => {
    if (ev.sender === hudWindow?.webContents) voices.hear(turn, samples);
  });
  ipcMain.handle(IPC_CHANNELS.LISTENING, (ev, req: ListeningRequest) => {
    onlyHud(ev);
    const model = 'model' in req && SPEECH_MODELS.includes(req.model) ? (req.model as SpeechModelId) : undefined;
    switch (req?.do) {
      case 'get':
        // It takes minutes; how far it is comes by itself.
        if (model) void listening.get(model);
        break;
      case 'remove':
        if (model) listening.remove(model);
        break;
      case 'warm': {
        const own = ownModel(req.engine);
        const first = own && modelsFor(own, req.language).find((id) => listening.has(id));
        if (first) listening.warm(first);
        break;
      }
      case 'sense':
        return listening.sense(String(req.turn));
      case 'close':
        listening.close(String(req.turn));
        break;
    }
    return listening.state();
  });
  ipcMain.on(IPC_CHANNELS.SENSE_HEAR, (ev, turn: unknown, samples: unknown) => {
    if (ev.sender === hudWindow?.webContents) listening.hear(turn, samples);
  });
  ipcMain.handle(IPC_CHANNELS.WAKE_STATE, () => wake.state());
  ipcMain.handle(IPC_CHANNELS.WAKE_LISTEN, (ev, on: boolean) => {
    onlyHud(ev);
    const { wakeWord, wakeWordPaused } = store.getSettings();
    if (on) return wakeWord && !wakeWordPaused && wake.start();
    wake.stop();
    return false;
  });
  ipcMain.on(IPC_CHANNELS.WAKE_HEAR, (ev, samples: unknown) => {
    if (ev.sender === hudWindow?.webContents) wake.hear(samples);
  });
  ipcMain.handle(IPC_CHANNELS.FOLLOW_TRANSLATE, (ev, said: { text: string; to: string; before?: string }) => {
    onlyHud(ev);
    const { autoFailover, activeProvider } = store.getSettings();
    return translate((system, prompt) => providers.askJson(system, prompt, autoFailover, activeProvider), { text: String(said?.text ?? ''), to: String(said?.to ?? 'en'), before: said?.before && String(said.before) });
  });
  ipcMain.handle(IPC_CHANNELS.FOLLOW_SAVE, async (ev, what: Pick<Follow, 'mode' | 'startedAt'>, content: string) => {
    onlyHud(ev);
    if (typeof content !== 'string' || content.length > 5_000_000 || !Number.isFinite(what?.startedAt)) return { error: 'This cannot be saved.' };
    const file = path.join(app.getPath('documents'), 'Chute', documentTitle(what.mode, what.startedAt));
    try {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await fs.promises.writeFile(file, content, { encoding: 'utf8', mode: 0o600 });
      lastFollow = file;
      return { path: file };
    } catch (err) {
      return { error: `The text could not be saved. ${err instanceof Error ? err.message : ''}`.trim() };
    }
  });
  ipcMain.handle(IPC_CHANNELS.FOLLOW_OPEN, async (ev) => {
    onlyHud(ev);
    if (lastFollow) await shell.openPath(lastFollow);
  });
  ipcMain.handle(IPC_CHANNELS.SOUND_CAN, () => computerSound !== undefined);
  ipcMain.handle(IPC_CHANNELS.SOUND_START, (ev, volume: number) => {
    onlyHud(ev);
    computerSound?.start(volume);
    return computerSound !== undefined;
  });
  ipcMain.handle(IPC_CHANNELS.SOUND_STOP, (ev) => (onlyHud(ev), computerSound?.stop()));
  ipcMain.on(IPC_CHANNELS.SOUND_VOLUME, (ev, volume: number) => {
    if (ev.sender === hudWindow?.webContents) computerSound?.volume(Number(volume));
  });
  ipcMain.handle(IPC_CHANNELS.WAKE_SHOW, (ev, on: boolean) => {
    onlyHud(ev);
    if (!hudWindow) return false;
    const hidden = !hudWindow.isVisible();
    // The keyboard stays with what the user is doing.
    if (on && hidden) hudWindow.showInactive();
    if (on) hudWindow.moveTop();
    if (!on) hudWindow.hide();
    return hidden;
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

  ipcMain.handle(IPC_CHANNELS.SKILLS_PREPARE_SHARE, async (_ev, id: string) => {
    return skillManager.prepareSharePreview(id);
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_ACCOUNT, async () => {
    return skillManager.hubAccount();
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_HUB_LOGIN,
    async (_ev, req: { identifier: string; password: string }) => {
      return skillManager.hubLogin(req.identifier, req.password);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_HUB_SIGNUP,
    async (_ev, req: { email: string; handle: string; displayName: string; password: string }) => {
      return skillManager.hubSignup(req.email, req.handle, req.displayName, req.password);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_LOGOUT, async () => {
    return skillManager.hubLogout();
  });

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_DEVICE_START, async () => {
    return skillManager.hubStartBrowserLogin();
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_HUB_DEVICE_POLL,
    async (_ev, req: { code: string; pollToken: string }) => {
      return skillManager.hubPollBrowserLogin(req.code, req.pollToken);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_HUB_SEARCH,
    async (
      _ev,
      req?: {
        query?: string;
        category?: SkillCategory | 'all';
        platform?: 'all' | 'darwin' | 'win32' | 'linux';
        sort?: 'popular' | 'stars' | 'newest';
        tag?: string;
      },
    ) => {
      return skillManager.searchHub(req);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_STAR, async (_ev, id: string) => {
    return skillManager.starHubSkill(id);
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_HUB_PUBLISH,
    async (
      _ev,
      id: string,
      overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
    ) => {
      return skillManager.publishToHub(id, overrides);
    },
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_HUB_INSTALL, async (_ev, skill: ChuteSkill) => {
    return skillManager.installFromHub(skill);
  });

  ipcMain.handle(IPC_CHANNELS.METRICS_SUMMARY, async () => {
    return store.getMetricsSummary();
  });

  ipcMain.handle(IPC_CHANNELS.METRICS_NERD_STATS, async (_ev, limit?: number) => {
    return store.getNerdStats(limit ?? 30);
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_RESIZE_HUD, async (_ev, height: number) => {
    if (Number.isFinite(height)) hudPlacement?.setBarHeight(height);
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_SET_HUD_LEVEL, async (_ev, level: HudDisplayLevel) => {
    const updated = store.updateSettings({ hudLevel: level });
    await hudPlacement?.setLevel(level);
    // The bar shows the answer itself.
    if (!isOrb(level)) orchestrator.setCaption(null);
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.TTS_VOICES, async () => {
    return ttsService.listVoices();
  });

  ipcMain.handle(IPC_CHANNELS.TTS_PROVIDERS, async () => {
    return ttsService.listProviders();
  });

  ipcMain.handle(IPC_CHANNELS.TTS_SET_KEY, async (_ev, provider: TtsProviderId, apiKey: string) => {
    const done = ttsService.setApiKey(provider, apiKey);
    await vault.flush();
    return done;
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
      req: { audioBase64: string; mimeType: string; language?: string; engine?: SttProviderId; hint?: string; live?: boolean },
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

  ipcMain.handle(IPC_CHANNELS.LEARNED_LIST, () => learner.list());
  ipcMain.handle(IPC_CHANNELS.LEARNED_FORGET, (_ev, id: string) => learner.forget(id));

  ipcMain.handle(IPC_CHANNELS.APP_QUIT, () => {
    app.quit();
    return { ok: true };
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

/** The native part of the separator is not made for every computer, such as a Mac with an Intel processor. */
function canSeparate(): boolean {
  try {
    const root = path.dirname(require.resolve('onnxruntime-node/package.json'));
    // In the app the file itself lies next to the archive.
    return fs.existsSync(path.join(root, 'bin', 'napi-v6', process.platform, process.arch, 'onnxruntime_binding.node'));
  } catch {
    return false;
  }
}

/** Whoever has no voice profile any more cannot be listened for. Without anybody left, the owner decides again. */
function dropListener(id: string): void {
  const { voiceListenTo } = store.getSettings();
  if (voiceListenTo === 'everyone' || !voiceListenTo.includes(id)) return;
  const left = voiceListenTo.filter((x) => x !== id);
  hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, store.updateSettings({ voiceListenTo: left.length > 0 ? left : 'everyone' }));
}

async function bootstrap(): Promise<void> {
  if (session?.defaultSession?.setPermissionRequestHandler) {
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
      // Chute's own window listens when the user talks to it. It has no use for the camera.
      const wants = (details as Electron.MediaAccessPermissionRequest).mediaTypes ?? [];
      const mic = !ruleBook?.permissions.list().some((r) => r.kind === 'device' && r.target === 'microphone' && r.answer === 'never');
      callback(permission === 'mediaKeySystem' || (permission === 'media' && !wants.includes('video') && mic));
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
  await vault.load();
  identities = createVaultClient(path.join(userData, 'identities'));
  people = new People(store);
  people.onChange = (state) => hudWindow?.webContents.send(IPC_CHANNELS.PEOPLE_CHANGED, state);
  voices = new VoiceService({
    fork: () => utilityProcess.fork(path.join(__dirname, 'voice', 'process.js'), [], { serviceName: 'Chute voices', stdio: 'ignore' }) as unknown as Voices,
    dir: path.join(userData, 'voice-model'),
    profiles: new Profiles(path.join(userData, 'voices'), {
      isAsyncEncryptionAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
      encryptStringAsync: (text) => safeStorage.encryptStringAsync(text),
      decryptStringAsync: (data) => safeStorage.decryptStringAsync(data),
      // Linux without a keyring: what it calls encryption then can be read by anyone.
      plain: () => process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text',
    }),
    on: () => store.getSettings().voiceRecognition,
    learns: () => store.getSettings().voiceLearning,
    separates: () => store.getSettings().voiceSeparation,
    canSeparate: canSeparate(),
    isMember: (id) => people.list().some((m) => m.id === id),
    changed: (state) => hudWindow?.webContents.send(IPC_CHANNELS.VOICES_CHANGED, state),
    heard: (heard) => hudWindow?.webContents.send(IPC_CHANNELS.VOICES_HEARD, heard),
    fetch: (url, init) => net.fetch(url as string, init),
  });
  wake = new WakeService({
    dir: path.join(app.getAppPath(), 'build', 'wake-word'),
    fork: () => utilityProcess.fork(path.join(__dirname, 'voice', 'wakeProcess.js'), [], { serviceName: 'Chute waits', stdio: 'ignore' }) as unknown as WakeProcess,
    locked: powerMonitor.getSystemIdleState(3600) === 'locked',
    woke: () => hudWindow?.webContents.send(IPC_CHANNELS.WAKE_WOKE),
    changed: (state) => hudWindow?.webContents.send(IPC_CHANNELS.WAKE_CHANGED, state),
  });
  listening = new Listening({
    dir: path.join(app.getPath('userData'), 'speech'),
    // Not from inside the archive: this library opens files by itself.
    vad: path.join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'build', 'speech', 'silero.onnx'),
    fork: () => utilityProcess.fork(path.join(__dirname, 'voice', 'listenProcess.js'), [], { serviceName: 'Chute listens', stdio: 'ignore' }) as unknown as ListenProcess,
    fetch: (url, init) => net.fetch(url as string, init),
    changed: (state) => hudWindow?.webContents.send(IPC_CHANNELS.LISTENING_CHANGED, state),
    sensed: (turn, speaking) => hudWindow?.webContents.send(IPC_CHANNELS.SENSED, turn, speaking),
  });
  const hearing = soundPart(process.platform, os.release(), resolveNativeAsset);
  if (hearing) {
    computerSound = new ComputerSound({
      spawn: (own) => spawn(hearing, [own], { stdio: ['pipe', 'pipe', 'pipe'] }),
      own: () => app.getAppMetrics().map((m) => m.pid),
      heard: (sound) => hudWindow?.webContents.send(IPC_CHANNELS.SOUND_HEARD, sound),
      ended: (problem) => hudWindow?.webContents.send(IPC_CHANNELS.SOUND_ENDED, problem),
    });
  }
  powerMonitor.on('lock-screen', () => wake.away({ locked: true }));
  powerMonitor.on('unlock-screen', () => wake.away({ locked: false }));
  powerMonitor.on('suspend', () => wake.away({ asleep: true }));
  powerMonitor.on('resume', () => wake.away({ asleep: false }));
  void voices.begin().catch((err: unknown) => console.error('[chute] Voices:', err));
  ruleBook = new RuleBook(store);
  const before = store.getSettingValue<{ level?: unknown; confirmRisky?: boolean }>('app_settings', {});
  if (before.level === undefined && before.confirmRisky !== undefined) {
    levelCarried = before.confirmRisky === false;
    store.updateSettings({});
  }
  shield = new Shield(createOSDriver(), ruleBook, identities);
  setOutgoingFilter(async (text) => (await identities.scrub([text]))[0]);
  osDriver = shield.driver;
  providers = new AIProviderRegistry(vault, store);
  localModels = new LocalModelManager(store, providers);
  ttsService = new TTSService(store, vault, undefined, listening);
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
  skillManager = new SkillManager(store, osDriver, providers, globalThis.fetch, capturePrimaryScreenBase64, vault);
  mcpClient = new McpClientManager(store);
  const { signIn, signUp } = createSigning();
  network = new NetworkService({
    store,
    // Apart from the part that talks to models and knows the keys: strangers on the network answer there.
    scanner: () => utilityProcess.fork(path.join(__dirname, 'network', 'process.js'), [], { serviceName: 'Chute network', stdio: 'ignore' }) as unknown as Scanner,
    changed: (state) => hudWindow?.webContents.send(IPC_CHANNELS.NETWORK_CHANGED, state),
    same: (gone, kept) => ruleBook.permissions.moved(gone, kept),
    appeared: (devices) => {
      const names = devices.slice(0, 3).map((d) => callIt(d) || d.address).join(', ');
      hudWindow?.webContents.send(IPC_CHANNELS.SESSION_EVENT, { sessionId: 'network', mode: store.getSettings().activeMode, status: 'idle', news: `New on your network: ${names}${devices.length > 3 ? ` and ${devices.length - 3} more` : ''}.`, timestamp: Date.now() });
    },
  });
  ruleBook.permissions.deviceAt = (host) => network.at(host);
  learner = new Learner(store, (system, prompt) => {
    const { autoFailover, activeProvider } = store.getSettings();
    return providers.askJson(system, prompt, autoFailover, activeProvider);
  });
  orchestrator = new SessionOrchestrator(
    store,
    osDriver,
    providers,
    {
      people,
      captureScreenshotBase64: capturePrimaryScreenBase64,
      captureScreenshotWithMeta: (bounds, opts) => captureScreen(bounds, false, opts),
      captureHighRes: (bounds) => captureScreen(bounds, true),
      getGeometry: (bounds) => geometryOf(displayFor(bounds)),
      pixelsOf: (shot) => {
        const image = nativeImage.createFromBuffer(Buffer.from(shot, 'base64'));
        return { pixels: image.toBitmap(), ...image.getSize() };
      },
      encodePicture: (pic) =>
        nativeImage.createFromBitmap(Buffer.from(pic.pixels.buffer, pic.pixels.byteOffset, pic.pixels.byteLength), { width: pic.width, height: pic.height }).toJPEG(82).toString('base64'),
      aroundInput,
      learner: {
        recall: (prompt, by) => learner.recall(prompt, by),
        // The user does not wait for this.
        finished: (run) => void learner.finished(run).then((learned) => {
          if (learned) hudWindow?.webContents.send(IPC_CHANNELS.SESSION_EVENT, { sessionId: run.sessionId, mode: store.getSettings().activeMode, status: 'idle', learned, timestamp: Date.now() });
        }).catch((err: unknown) => console.error('[chute] Learning:', err)),
      },
      devicesFor: (prompt) => network.forTask(prompt, (d) => ruleBook.permissions.decide({ kind: 'device', id: deviceTarget(d.id) }).says !== 'never'),
      signIn: (req) => signIn.run(req),
      signUp: (req) => signUp.run(req),
      scrub: async (text) => (await identities.scrub([text]))[0],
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
      automations: {
        propose: (raw, from) => automations.proposeRaw(raw, from),
        remove: (id) => void automations.remove(id),
        power: (what, signal) => automations.power(what, signal),
        allow: (id, name) => automations.allow(id, name),
        asking: (open) => automations.asking(open),
        answersFor: (prompt) => automations.answersFor(prompt),
      },
      onSessionEvent: (event) => {
        setRunActive(event.status === 'thinking' || event.status === 'acting' || event.status === 'paused' || event.status === 'question');
        if (event.control !== undefined || event.status === 'idle' || event.status === 'interrupted' || event.status === 'error') {
          setControlActive(event.control === 'controlling' || event.control === 'warned');
        }
        hudWindow?.webContents.send(IPC_CHANNELS.SESSION_EVENT, event);
        extensions?.heard(event);
      },
      onOverlayUpdate: (state) => {
        // The bar already shows the words; captions are for when only the orb is there.
        const barVisible = Boolean(hudWindow?.isVisible()) && !isOrb(store.getSettings().hudLevel);
        overlayWindow?.webContents.send(IPC_CHANNELS.OVERLAY_UPDATE, barVisible ? { ...state, caption: undefined } : state);
      },
    },
    skillManager,
    mcpClient,
    shield,
  );
  automations = createAutomations();
  mcpServer = new ChuteMcpServer(store, osDriver, orchestrator, app.getVersion());
  extensions = await createExtensions(userData);

  osDriver.setReadWorkers?.(store.getSettings().readWorkers ?? 2);
  // Ready before the first command instead of during it.
  void osDriver.warmUp?.().catch((err: unknown) => console.error('[chute] Native helper:', err));

  registerIpcHandlers();
  createOverlayWindow();
  createHudWindow();
  createSystemTray();
  registerShortcuts();
  extensions.begin();
  stayAwake.update(store.getSettings().stayAwake);
  for (const event of ['on-ac', 'on-battery'] as const) powerMonitor.on(event as 'on-ac', () => stayAwake.update());
  extensions.block('locked', screenLocked || powerMonitor.getSystemIdleState(3600) === 'locked');
  updater.startBackgroundSchedule();
  network.begin();
  void automations.begin((fn) => {
    const timer = setInterval(fn, 1000);
    return () => clearInterval(timer);
  });
  if (store.getSettings().mcpServerEnabled) {
    void mcpServer.start();
  }
  void mcpClient.connectEnabledServers();
  void telemetry.trackStartupAndInstallerSummary(systemIntegration.getLaunchAtStartup());
}

function createVaultClient(dir: string): VaultClient {
  const client = new VaultClient(
    () =>
      utilityProcess.fork(path.join(__dirname, 'identity', 'process.js'), [], {
        serviceName: 'Chute vault',
        stdio: 'ignore',
        env: { ...process.env, CHUTE_VAULT_DIR: dir, CHUTE_MAIN_PID: String(process.pid) },
      }) as unknown as VaultProcess,
    () => store.getSettings().vaultLockMinutes,
    {
      open: async () => {
        const options: Electron.OpenDialogOptions = { title: 'Choose the export', properties: ['openFile', 'dontAddToRecent'] };
        const picked = await (hudWindow ? dialog.showOpenDialog(hudWindow, options) : dialog.showOpenDialog(options));
        return picked.canceled ? undefined : picked.filePaths[0];
      },
      save: async (name) => {
        const options: Electron.SaveDialogOptions = { title: 'Save your logins', defaultPath: path.join(app.getPath('documents'), name), properties: ['dontAddToRecent'] };
        const picked = await (hudWindow ? dialog.showSaveDialog(hudWindow, options) : dialog.showSaveDialog(options));
        return picked.canceled ? undefined : picked.filePath;
      },
    },
  );
  let open = false;
  client.onState((state) => {
    hudWindow?.webContents.send(IPC_CHANNELS.VAULT_CHANGED, state);
    if (state.status === 'open' && !open) automations?.vaultOpened();
    open = state.status === 'open';
  });
  powerMonitor.on('lock-screen', () => client.lock());
  powerMonitor.on('suspend', () => client.lock());
  return client;
}

function createSigning(): { signIn: SignIn; signUp: SignUp } {
  const ask = async <T>(request: Parameters<VaultClient['ask']>[0]): Promise<T> => {
    const reply = await identities.ask(request);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data as T;
  };
  const names = async () => (await osDriver.inspectA11yTree()).nodes;
  const focusAway = () => {
    if (hudWindow?.isFocused()) hudWindow.blur();
  };
  const deps: SignInDeps = {
    identify: osDriver.identify && (() => osDriver.identify!()),
    names,
    press: async (what) => {
      const node = sameOn(await names(), what);
      if (!node) throw new Error('The button is gone.');
      const { x, y, width, height } = node.bounds;
      const action: ComputerAction = { type: 'click', x: Math.round(x + width / 2), y: Math.round(y + height / 2), label: node.name };
      await aroundInput(action, () => osDriver.execute(action));
    },
    rule: (places) => ruleBook.signInAt(places),
    offersVault: () => !store.getSettings().askedLater.includes('vault'),
    vault: {
      state: () => ask({ do: 'state' }),
      logins: () => ask<ItemView[]>({ do: 'list' }),
      fill: async (r) => {
        focusAway();
        return identities.fill(r);
      },
      allow: async (id, where) => void (await ask({ do: 'allow', id, where })),
      confirmed: async (id) => void (await ask({ do: 'confirmed', id })),
    },
  };
  const act = (action: ComputerAction) => aroundInput(action, () => osDriver.execute(action));
  const signUp = new SignUp({
    ...deps,
    open: (url, browser) => act({ type: 'open_url', url, browser }),
    enter: () => act({ type: 'hotkey', keys: ['return'] }),
    vault: {
      ...deps.vault,
      people: async () => (await ask<Person[]>({ do: 'people' })).map((p) => ({ id: p.id, label: p.label, has: PERSON_KEYS.filter((k) => p[k]) })),
      begin: (r) => ask<ItemView>({ do: 'begin', ...r }),
      confirmation: (r) => ask<Confirmation>({ do: 'confirmation', ...r }),
    },
  });
  return { signIn: new SignIn(deps), signUp };
}

/** The screens a device can choose from, the main one first. */
function deviceScreens(): DeviceScreen[] {
  const main = screen.getPrimaryDisplay().id;
  return screen
    .getAllDisplays()
    .sort((a, b) => Number(b.id === main) - Number(a.id === main))
    .map((d, i) => ({ id: String(d.id), name: d.label || `Screen ${i + 1}`, width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) }));
}

async function createExtensions(userData: string): Promise<ExtensionService> {
  // The folder in the app itself. While developing, a folder and key of your own.
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'extension') : process.env.CHUTE_EXTENSION_DIR;
  const kept = new SecretVault(path.join(userData, 'extension.json'), safeStorage);
  await kept.load();
  const preload = (name: string) => path.join(__dirname, '..', 'preload', name);
  sessionBar = new SessionBar({
    open: (state, on) =>
      openBarWindow(state, on, preload('sessionBar.js'), (win) => (isDev ? win.loadURL(`${DEV_SERVER_URL}/session-bar.html`) : win.loadFile(getRendererEntry('session-bar.html')))),
    register: (keys, fn) => globalShortcut.register(keys, fn),
    unregister: (keys) => globalShortcut.unregister(keys),
  });
  const service = new ExtensionService({
    load: () => (dir ? loadExtension(dir, app.isPackaged ? undefined : process.env.CHUTE_EXTENSION_KEY) : undefined),
    createHost: (ext, gate, died) => new ExtensionHost(ext, gate, died, preload('extension.js'), getAppIcon()),
    bar: sessionBar,
    settings: {
      on: () => store.getSettingValue('extensionOn', false),
      setOn: (on) => store.setSettingValue('extensionOn', on),
      devices: () => store.getSettingValue<Device[]>('extensionDevices', []),
      saveDevices: (devices) => store.setSettingValue('extensionDevices', devices),
    },
    changed: () => hudWindow?.webContents.send(IPC_CHANNELS.EXTENSION_CHANGED, service.state()),
    gate: {
      busy: () => orchestrator.busy,
      run: async (prompt, device) => {
        automations.userStarts();
        const res = await orchestrator.runCommand({ prompt, origin: { kind: 'extension', id: 'extension', device } });
        return { status: res.status === 'completed' ? 'idle' : res.status, answer: res.answerText || res.summary || res.error, undoable: res.undoable };
      },
      note: (text) => orchestrator.queueSteering(text, false, OWNER, true),
      stop: () => void orchestrator.interrupt(),
      undo: async () => {
        const { ok, message } = await orchestrator.undoLastRun();
        return { ok, message };
      },
      answer: (id, answer) => orchestrator.answerQuestion(id, answer, undefined, true),
      perform: (action) => aroundInput(action, () => osDriver.execute(action), true),
      pointer: pointerStep,
      screens: deviceScreens,
      toScreen: (id, x, y) => {
        const display = screen.getAllDisplays().find((d) => String(d.id) === id);
        if (!display) throw new Error('That screen is gone.');
        const { originX = 0, originY = 0, screenWidth, screenHeight } = geometryOf(display);
        // The last pixel, not the first one next to the screen.
        return { x: Math.round(originX + x * (screenWidth - 1)), y: Math.round(originY + y * (screenHeight - 1)) };
      },
      covered: (id, x, y) => {
        const b = screen.getAllDisplays().find((d) => String(d.id) === id)?.bounds;
        const bar = sessionBar?.bounds();
        if (!b || !bar) return false;
        const at = { x: b.x + x * b.width, y: b.y + y * b.height };
        return at.x >= bar.x && at.y >= bar.y && at.x <= bar.x + bar.width && at.y <= bar.y + bar.height;
      },
      ownKeys: (keys) => {
        const { globalHotkey, modeCycleHotkey } = store.getSettings();
        return [globalHotkey, modeCycleHotkey, 'CommandOrControl+Shift+Escape', DISCONNECT_KEYS].some((own) => own && sameShortcut(keys, own, process.platform));
      },
      previewOnly: () => store.getSettings().dryRun,
      transcribe: async (audioBase64, mimeType) => {
        const heard = await ttsService.transcribe({ audioBase64, mimeType });
        if (!heard.ok) throw new Refused('Chute could not turn this into text. Choose speech recognition in its settings, under Voice.');
        return heard.text;
      },
      scrub: async (text) => (await identities.scrub([text]))[0],
      secrets: {
        keys: () => kept.keys(),
        get: (key) => kept.getSecret(key),
        set: async (key, value) => {
          if (value === null) kept.deleteSecret(key);
          else kept.setSecret(key, value);
          await kept.flush();
        },
      },
      openLink: (url) => void shell.openExternal(url),
    },
  });
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(event as 'display-added', () => service.screensChanged());
  return service;
}

const POWER_EVENTS = { locked: 'lock-screen', unlocked: 'unlock-screen', woken: 'resume', plugged: 'on-ac', unplugged: 'on-battery' } as const;

function createAutomations(): AutomationService {
  powerMonitor.on('lock-screen', () => {
    screenLocked = true;
    extensions?.block('locked', true);
    ruleBook.permissions.locked();
    if (people.state().byHand) people.choose(null);
  });
  powerMonitor.on('unlock-screen', () => {
    screenLocked = false;
    extensions?.block('locked', false);
  });
  // Everything that listens for these also works on Linux this way.
  if (process.platform === 'linux') watchLock((locked) => void powerMonitor.emit(locked ? 'lock-screen' : 'unlock-screen')).then((stop) => app.once('will-quit', stop), () => undefined);
  return new AutomationService({
    store,
    now: () => new Date(),
    platform: process.platform,
    sources: {
      idleSeconds: () => powerMonitor.getSystemIdleTime(),
      awake: async () => osDriver.keepsAwake?.(),
      apps: async () => ((await osDriver.listApps?.()) ?? []).filter((name) => !ruleBook.hides({ app: name })),
      online: () => net.isOnline(),
      plugged: () => !powerMonitor.isOnBatteryPower(),
      on: (event, fn) => {
        const name = POWER_EVENTS[event] as 'resume';
        powerMonitor.on(name, fn);
        return () => powerMonitor.removeListener(name, fn);
      },
      battery: (fn) => {
        batteryHeard = fn;
        return () => (batteryHeard = undefined);
      },
    },
    // It may have been locked before Chute started, which gives no event.
    locked: () => screenLocked || powerMonitor.getSystemIdleState(3600) === 'locked',
    engine: orchestrator,
    driver: osDriver,
    forbids: (need) => ruleBook.permissions.forbids(need),
    runSystem: async (command, args) => {
      // For trying it out without the computer going off.
      if (!app.isPackaged && process.env.CHUTE_SYSTEM_LOG) return fs.appendFileSync(process.env.CHUTE_SYSTEM_LOG, `${[command, ...args].join(' ')}\n`);
      await promisify(execFile)(command, args, { windowsHide: true });
    },
    changed: (state: AutomationState) => {
      hudWindow?.webContents.send(IPC_CHANNELS.AUTOMATIONS_CHANGED, state);
      overlayWindow?.webContents.send(IPC_CHANNELS.AUTOMATIONS_CHANGED, state);
    },
    // In view, but the keyboard stays with what the user is doing.
    attention: () => {
      if (!hudWindow) return;
      if (!hudWindow.isVisible()) hudWindow.showInactive();
      hudWindow.moveTop();
    },
  });
}

/** The page plays the transition and moves the window at the right moment, so it only gets told what is wanted. */
function showHud(level: HudDisplayLevel): void {
  if (!hudWindow) return;
  hudWindow.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, { ...store.getSettings(), hudLevel: level });
  if (isOrb(level)) {
    hudWindow.showInactive();
  } else {
    hudWindow.show();
    hudWindow.focus();
  }
  hudWindow.moveTop();
}

function buildTrayMenu(): Menu {
  const settings = store.getSettings();
  return Menu.buildFromTemplate([
    { label: `Chute v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Open Chute', click: () => showHud('full') },
    { label: 'Shrink to the orb', click: () => showHud('edge-pill') },
    {
      label: 'Move the bar back to the top',
      click: () => {
        hudPlacement?.reset();
        showHud('full');
      },
    },
    { type: 'separator' },
    ...(settings.wakeWord && wake.state().phrase
      ? [
          {
            label: `${settings.wakeWordPaused ? 'Listen again for' : 'Pause'} "${wake.state().phrase!.say}"`,
            click: () => {
              const updated = store.updateSettings({ wakeWordPaused: !settings.wakeWordPaused });
              if (updated.wakeWordPaused) wake.stop();
              hudWindow?.webContents.send(IPC_CHANNELS.SETTINGS_UPDATED, updated);
              tray?.setContextMenu(buildTrayMenu());
            },
          },
        ]
      : []),
    {
      label: settings.dryRun ? 'Let Chute click and type' : 'Preview only, no clicks',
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
    showHud('full');
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('dev.chute.app');
}

// Allow direct local-network WebRTC connections without mDNS address obfuscation.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

// Two copies would overwrite each other's database and fight over the shortcuts.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerExtensionScheme();
  app.on('second-instance', () => showHud('full'));
  void app.whenReady().then(bootstrap);
}

app.on('before-quit', () => {
  isQuitting = true;
});

let lettingGo = false;
app.on('will-quit', (event) => {
  // A button that is held has to be let go first; then this comes round again.
  const letGo = extensions?.stop();
  if (letGo && !lettingGo) {
    // Once: a mouse that does not answer may not keep Chute open.
    lettingGo = true;
    event.preventDefault();
    void Promise.race([letGo, new Promise((r) => setTimeout(r, 1500))]).then(() => app.quit());
    return;
  }
  network?.end();
  voices?.stop();
  wake?.stop();
  computerSound?.stop();
  if (identities?.state.status === 'open') {
    // A copied password still has to be cleared; then this comes round again.
    event.preventDefault();
    void identities.stop().then(() => app.quit());
    identities.state = { status: 'locked' };
    return;
  }
  void identities?.stop();
  hudPlacement?.dispose();
  updater?.stopBackgroundSchedule();
  automations?.stop();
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
