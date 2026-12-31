import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { A11ySnapshot, ComputerAction, OSCapabilities } from '../../shared/types';
import { FocusIdentity, OSDriver, OSPermissions, PointerStep, ScreenFingerprint, ScreenWindow } from './driver';
import { resolveNativeAsset } from './nativeAssets';
import { executeViaWorker, failedSnapshot, RawSnapshot, toSnapshot } from './snapshot';
import { NativeWorkerClient, WorkerCommand } from './workerClient';
import { ParallelWorkerClient, WorkerLike } from './workerPool';

/**
 * Writes the worker next to its content hash and returns the path.
 * It must run with `-File`: `-EncodedCommand` exceeds the 32,767 character limit of CreateProcess.
 * An existing file is compared, not trusted: the temp folder is writable by every program of the user.
 */
export function materializeWorkerScript(script: string, dir = os.tmpdir()): string {
  const body = `\uFEFF${script.replace(/^\uFEFF/, '')}`;
  const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 16);
  const file = path.join(dir, `chute-win32-worker-${hash}.ps1`);
  let current: string | undefined;
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    // Not written yet.
  }
  if (current !== body) fs.writeFileSync(file, body, 'utf8');
  return file;
}

export function windowsCommand(env: NodeJS.ProcessEnv = { ...process.env, CHUTE_OWN_PIDS: String(process.pid) }): WorkerCommand {
  const script = fs.readFileSync(resolveNativeAsset('windows/worker.ps1'), 'utf8');
  return {
    command: 'powershell.exe',
    args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-File', materializeWorkerScript(script)],
    env,
  };
}

/** Talks to native/windows/worker.ps1: UI Automation and SendInput in one warm process. */
export class WindowsDriver implements OSDriver {
  readonly platform = 'win32' as const;

  // The first start compiles the C# part, which takes a few seconds on a slow machine.
  /** The first look loads all of Windows' accessibility, which takes a slow computer some seconds. */
  private looked = false;

  constructor(
    private readonly worker: WorkerLike = new ParallelWorkerClient(
      () => new NativeWorkerClient('Windows', () => windowsCommand(), 25_000),
    ),
  ) {}

  getCapabilities(): OSCapabilities {
    return {
      platform: 'win32',
      driverName: 'Windows native helper (UI Automation + SendInput)',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'Windows running as administrator can only be controlled when Chute runs as administrator too.',
    };
  }

  async warmUp(): Promise<void> {
    await this.worker.ensure();
  }

  setReadWorkers(count: number): void {
    this.worker.setReadWorkers?.(count);
  }

  async permissions(): Promise<OSPermissions> {
    return { accessibility: true, screen: true };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    try {
      const seen = await this.worker.send<RawSnapshot>({ op: 'inspect', budgetMs: 400 }, this.looked ? 3000 : 12_000);
      this.looked = true;
      return toSnapshot('win32', seen, start);
    } catch (err) {
      return failedSnapshot('win32', err, start);
    }
  }

  async listWindows(): Promise<ScreenWindow[]> {
    return this.worker.send<ScreenWindow[]>({ op: 'windows' }, 1000);
  }

  async listApps(): Promise<string[]> {
    return this.worker.send<string[]>({ op: 'apps' }, 2000);
  }

  async keepsAwake(): Promise<boolean | undefined> {
    return (await this.worker.send<boolean | null>({ op: 'awake' }, 3000)) ?? undefined;
  }

  async fingerprint(): Promise<ScreenFingerprint> {
    return this.worker.send<ScreenFingerprint>({ op: 'fingerprint' }, 1000);
  }

  async identify(): Promise<FocusIdentity | null> {
    return (await this.worker.send<FocusIdentity | null>({ op: 'identify' }, 6000)) ?? null;
  }

  async execute(action: ComputerAction): Promise<void> {
    await executeViaWorker(this.worker, action);
  }

  async pointer(step: PointerStep): Promise<void> {
    await this.worker.send({ op: 'pointer', phase: step.phase, x: step.x, y: step.y });
  }

  dispose(): void {
    this.worker.dispose();
  }
}
