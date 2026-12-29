import { contextBridge, ipcRenderer } from 'electron';
import type { ExtensionEvent, ExtensionReply, ExtensionRequest } from '../shared/extensions';

// Sandboxed: no imports of our own at run time, so these words are also in main/extensions/host.ts.
const ASK = 'chute:extension:ask';
const EVENT = 'chute:extension:event';

contextBridge.exposeInMainWorld('chute', {
  ask: (request: ExtensionRequest): Promise<ExtensionReply> => ipcRenderer.invoke(ASK, request),
  on: (fn: (event: ExtensionEvent) => void) => {
    const listener = (_: unknown, event: ExtensionEvent) => fn(event);
    ipcRenderer.on(EVENT, listener);
    return () => void ipcRenderer.removeListener(EVENT, listener);
  },
});
