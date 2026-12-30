import { BrowserWindow, screen } from 'electron';
import { BarState } from '../../shared/extensions';
import { BarDeps, BarWindow } from './sessionBar';

const SIZE = { bar: { width: 460, height: 64 }, ask: { width: 480, height: 360 } };
/** The same words as in preload/sessionBar.ts. */
const STATE = 'chute:bar:state';
const ANSWER = 'chute:bar:answer';

/** The real window behind the bar and the question. */
export function openBarWindow(state: BarState, on: Parameters<BarDeps['open']>[1], preload: string, load: (win: BrowserWindow) => Promise<void>): BarWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const { width, height } = SIZE[state.kind];
  const bar = state.kind === 'bar';
  const win = new BrowserWindow({
    width,
    height,
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: bar ? workArea.y + workArea.height - height - 12 : Math.round(workArea.y + (workArea.height - height) / 3),
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: !bar,
    backgroundColor: '#17191d',
    title: 'Chute',
    webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (ev) => ev.preventDefault());
  win.webContents.ipc.handle(STATE, () => state);
  win.webContents.ipc.on(ANSWER, (ev, yes: unknown) => {
    if (ev.senderFrame === win.webContents.mainFrame) on.answer(yes === true);
  });
  let ready = false;
  const gone = () => {
    if (ready || win.isDestroyed()) on.closed();
  };
  win.on('closed', () => on.closed());
  // Hidden is as good as gone: nobody can see it then.
  win.on('hide', gone);
  win.on('minimize', gone);
  win.webContents.on('render-process-gone', () => on.closed());
  return {
    ready: load(win).then(() => {
      if (bar) win.showInactive();
      else win.show();
      if (!win.isVisible()) throw new Error('The window is not visible.');
      ready = true;
    }),
    destroy: () => {
      if (!win.isDestroyed()) win.destroy();
    },
    bounds: () => (win.isDestroyed() ? { x: 0, y: 0, width: 0, height: 0 } : win.getBounds()),
    passThrough: (through) => {
      if (!win.isDestroyed()) win.setIgnoreMouseEvents(through);
    },
  };
}
