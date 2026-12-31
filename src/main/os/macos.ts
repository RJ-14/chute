import { A11ySnapshot, ComputerAction, OSCapabilities } from '../../shared/types';
import { NativeCapture, NativeCaptureRequest, FocusIdentity, OSDriver, OSPermissions, PointerStep, ScreenFingerprint, ScreenWindow } from './driver';
import { resolveNativeAsset } from './nativeAssets';
import { executeViaWorker, failedSnapshot, RawSnapshot, toSnapshot } from './snapshot';
import { NativeWorkerClient } from './workerClient';
import { ParallelWorkerClient, WorkerLike } from './workerPool';

/** Talks to native/macos/main.swift: Accessibility API, CGEvent and ScreenCaptureKit in one warm process. */
export class MacOSDriver implements OSDriver {
  readonly platform = 'darwin' as const;

  constructor(
    private readonly worker: WorkerLike = new ParallelWorkerClient(
      () =>
        new NativeWorkerClient('macOS', () => ({
          command: resolveNativeAsset('bin/chute-mac-helper'),
          args: [],
        })),
    ),
  ) {}

  getCapabilities(): OSCapabilities {
    return {
      platform: 'darwin',
      driverName: 'macOS native helper (AXUIElement + CGEvent + ScreenCaptureKit)',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'Needs Accessibility and Screen Recording in System Settings > Privacy & Security.',
    };
  }

  async warmUp(): Promise<void> {
    await this.worker.ensure();
  }

  setReadWorkers(count: number): void {
    this.worker.setReadWorkers?.(count);
  }

  async permissions(): Promise<OSPermissions> {
    return this.worker.send<OSPermissions>({ op: 'permissions' });
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    try {
      return toSnapshot('darwin', await this.worker.send<RawSnapshot>({ op: 'inspect', budgetMs: 350 }, 3000), start);
    } catch (err) {
      return failedSnapshot('darwin', err, start);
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

  async capture(req: NativeCaptureRequest): Promise<NativeCapture> {
    return this.worker.send<NativeCapture>({ op: 'capture', ...req }, 3000);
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
