import { BrowserWindow, desktopCapturer, ipcMain, protocol, screen, session } from 'electron';
import { ExtensionEvent, ExtensionReply } from '../../shared/extensions';
import { ExtensionGate } from './gate';
import { LoadedExtension } from './loader';
import { mayReach, ORIGIN, pageHeaders, pickSource, SCHEME } from './page';
import { ExtensionHostLike } from './service';

/** The same words as in preload/extension.ts, which cannot import them. */
const ASK = 'chute:extension:ask';
const EVENT = 'chute:extension:event';

/** Before the app is ready. */
export function registerExtensionScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

/** A hidden page that does the work, and a page of its own that the user can open. Both can only talk to the gate. */
export class ExtensionHost implements ExtensionHostLike {
  private worker?: BrowserWindow;
  private settings?: BrowserWindow;

  constructor(
    private readonly ext: LoadedExtension,
    private readonly gate: ExtensionGate,
    private readonly died: () => void,
    private readonly preload: string,
    private readonly icon?: Electron.NativeImage,
  ) {}

  start(): void {
    const own = this.prepareSession();
    ipcMain.removeHandler(ASK);
    ipcMain.handle(ASK, (ev, request: unknown): Promise<ExtensionReply> | ExtensionReply => {
      const from = [this.worker, this.settings].find((w) => w && !w.isDestroyed() && ev.senderFrame === w.webContents.mainFrame);
      // Only the page that shows the picture can say that it stopped.
      if (!from || (from !== this.worker && (request as { do?: unknown } | null)?.do === 'paused')) return { ok: false, error: 'Not allowed.' };
      return this.gate.ask(request);
    });
    const worker = (this.worker = this.window(own, { show: false }, 'index.html'));
    // Hidden pages are slowed down otherwise, and this one sends video.
    worker.webContents.setBackgroundThrottling(false);
    worker.on('closed', () => {
      if (this.worker === worker) this.died();
    });
  }

  stop(): void {
    ipcMain.removeHandler(ASK);
    for (const w of [this.worker, this.settings]) {
      if (w === this.worker) this.worker = undefined;
      if (w && !w.isDestroyed()) w.destroy();
    }
    this.settings = undefined;
  }

  send(event: ExtensionEvent): void {
    for (const w of [this.worker, this.settings]) if (w && !w.isDestroyed()) w.webContents.send(EVENT, event);
  }

  openSettings(): void {
    const page = this.ext.manifest.settingsPage;
    if (!page || !this.worker) return;
    if (this.settings && !this.settings.isDestroyed()) return this.settings.show();
    this.settings = this.window(session.fromPartition(PARTITION), { width: 560, height: 720, title: this.ext.manifest.name, autoHideMenuBar: true, icon: this.icon }, page);
    this.settings.on('closed', () => (this.settings = undefined));
  }

  private window(own: Electron.Session, options: Electron.BrowserWindowConstructorOptions, page: string): BrowserWindow {
    const win = new BrowserWindow({ ...options, webPreferences: { session: own, preload: this.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false } });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (ev) => ev.preventDefault());
    win.webContents.on('render-process-gone', () => {
      if (win === this.worker) this.died();
      else if (!win.isDestroyed()) win.destroy();
    });
    win.loadURL(`${ORIGIN}/${page}`).catch(() => {
      if (win === this.worker) this.died();
    });
    return win;
  }

  private prepareSession(): Electron.Session {
    const own = session.fromPartition(PARTITION);
    const { manifest, files } = this.ext;
    if (own.protocol.isProtocolHandled(SCHEME)) own.protocol.unhandle(SCHEME);
    own.protocol.handle(SCHEME, (request) => {
      const { host, pathname } = new URL(request.url);
      const name = decodeURIComponent(pathname.slice(1)) || 'index.html';
      const file = host === 'app' && request.method === 'GET' ? files.get(name) : undefined;
      return file ? new Response(new Uint8Array(file), { headers: pageHeaders(manifest, name) }) : new Response(null, { status: 404 });
    });
    own.webRequest.onBeforeRequest((details, done) => done({ cancel: !mayReach(manifest, details.url) }));
    own.removeListener('will-download', refuse).on('will-download', refuse);
    const isWorker = (frame: Electron.WebFrameMain | null | undefined) => Boolean(frame && this.worker && !this.worker.isDestroyed() && frame === this.worker.webContents.mainFrame);
    own.setPermissionCheckHandler(() => false);
    own.setPermissionRequestHandler((contents, permission, done) => done(permission === 'display-capture' && contents === this.worker?.webContents && this.gate.maySee !== undefined));
    own.setDisplayMediaRequestHandler((request, done) => {
      const none = () => {
        try {
          done({} as Electron.Streams);
        } catch {
          // Display capture unavailable or denied by the OS.
        }
      };
      if (!isWorker(request.frame) || !this.gate.maySee) return none();
      desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then((sources) => {
        // Asked again now: finding the screens takes a moment.
        const source = pickSource(sources, this.gate.maySee, screen.getAllDisplays().length);
        if (source) done({ video: source });
        else none();
      }, none);
    });
    return own;
  }
}

const PARTITION = 'persist:extension';
const refuse = (ev: Electron.Event) => ev.preventDefault();
