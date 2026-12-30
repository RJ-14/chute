import { contextBridge, ipcRenderer } from 'electron';
import type { BarState } from '../shared/extensions';

// Sandboxed: no imports of our own at run time, so these words are also in main/extensions/barWindow.ts.
contextBridge.exposeInMainWorld('chuteBar', {
  state: (): Promise<BarState> => ipcRenderer.invoke('chute:bar:state'),
  answer: (yes: boolean) => ipcRenderer.send('chute:bar:answer', yes),
});
