import { A11yNode, A11ySnapshot, BoundingBox, ComputerAction, OpenWindowInfo, OSPlatform } from '../../shared/types';
import { normalizeHotkey } from './keys';
import { toOpenableUrl } from '../security/urls';
import { NativeWorkerClient } from './workerClient';

export interface RawSnapshot {
  windowTitle?: string;
  processName?: string;
  activeUrl?: string;
  folder?: string;
  isForeground?: boolean;
  trusted?: boolean;
  windowBounds?: BoundingBox;
  nodes?: A11yNode[];
  openWindows?: OpenWindowInfo[];
}

/**
 * Stable node ids. The native helpers number nodes by position ("ax-3"),
 * so inserting one control renumbers everything after it and an id from
 * the previous step silently points at a different control. Deriving the
 * id from role + name + approximate position keeps it the same across
 * snapshots while the control stays put, which is what makes snapshot
 * diffing safe: an unchanged node can be referred to by the id the model
 * already saw. Identical twins get an occurrence suffix, stable as long
 * as their relative order is.
 */
export function stableNodeIds(nodes: A11yNode[]): A11yNode[] {
  const seen = new Map<string, number>();
  return nodes.map((node) => {
    const cx = Math.round((node.bounds.x + node.bounds.width / 2) / 16);
    const cy = Math.round((node.bounds.y + node.bounds.height / 2) / 16);
    const key = `${node.role}|${node.name}|${cx},${cy}`;
    let hash = 5381;
    for (let i = 0; i < key.length; i++) hash = ((hash << 5) + hash + key.charCodeAt(i)) >>> 0;
    const base = `n-${hash.toString(36)}`;
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return { ...node, id: occurrence === 1 ? base : `${base}-${occurrence}` };
  });
}

export function toSnapshot(platform: OSPlatform, data: RawSnapshot | undefined, startedAt: number): A11ySnapshot {
  return {
    platform,
    windowTitle: data?.windowTitle || data?.processName || 'Desktop',
    processName: data?.processName || 'Desktop',
    activeUrl: data?.activeUrl || undefined,
    ...(data?.folder && { folder: data.folder }),
    isForeground: data?.isForeground !== false,
    windowBounds: data?.windowBounds || undefined,
    accessibilityDenied: data?.trusted === false || undefined,
    capturedAt: Date.now(),
    captureDurationMs: Math.max(1, Math.round(performance.now() - startedAt)),
    nodes: Array.isArray(data?.nodes) ? stableNodeIds(data.nodes) : [],
    openWindows: Array.isArray(data?.openWindows) ? data.openWindows : [],
  };
}

/** The empty snapshot keeps the reason, so the model and the user learn why there are no controls. */
export function failedSnapshot(platform: OSPlatform, err: unknown, startedAt: number): A11ySnapshot {
  return {
    ...toSnapshot(platform, undefined, startedAt),
    error: err instanceof Error ? err.message : String(err),
  };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Maps an action to the worker protocol. macOS and Windows share it, so they cannot drift apart. */
export async function executeViaWorker(worker: Pick<NativeWorkerClient, 'send'>, action: ComputerAction): Promise<void> {
  switch (action.type) {
    case 'move':
      await worker.send({ op: 'move', x: action.x, y: action.y });
      return;
    case 'click':
      await worker.send({ op: 'click', x: action.x, y: action.y, button: action.button ?? 'left' });
      return;
    case 'scroll':
      await worker.send({ op: 'scroll', x: action.x, y: action.y, deltaY: action.deltaY });
      return;
    case 'type':
      await worker.send({ op: 'type', text: action.text, pressEnter: Boolean(action.pressEnter) }, 12_000);
      return;
    case 'hotkey': {
      const { modifiers, key } = normalizeHotkey(action.keys);
      if (!key && modifiers.length === 0) throw new Error('hotkey needs at least one key');
      await worker.send({ op: 'hotkey', modifiers, key });
      return;
    }
    case 'key_hold': {
      const { modifiers, key } = normalizeHotkey([action.key]);
      await worker.send({ op: 'key_hold', modifiers, key, durationMs: action.durationMs });
      return;
    }
    case 'drag':
      await worker.send({
        op: 'drag',
        fromX: action.fromX,
        fromY: action.fromY,
        toX: action.toX,
        toY: action.toY,
        durationMs: action.durationMs ?? 240,
      });
      return;
    case 'clipboard_write':
      await worker.send({ op: 'clipboard_write', text: action.text });
      return;
    case 'focus_window':
      await worker.send({ op: 'focus_window', appName: action.appName, titleContains: action.titleContains ?? '' }, 9000);
      return;
    case 'open_url':
      await worker.send({ op: 'open_url', url: toOpenableUrl(action.url), browser: action.browser ?? '' }, 8000);
      return;
    case 'wait':
      await sleep(Math.min(5000, Math.max(0, action.ms)));
      return;
    default:
      // annotate, speak, ask_user, ... are handled by the engine, not the OS.
      return;
  }
}
