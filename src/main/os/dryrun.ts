import { A11ySnapshot, ComputerAction, OSCapabilities, OSPlatform } from '../../shared/types';
import { OSDriver, PointerStep } from './driver';

export class DryRunDriver implements OSDriver {
  readonly platform: OSPlatform =
    process.platform === 'darwin' || process.platform === 'linux' ? process.platform : 'win32';
  public executedActions: ComputerAction[] = [];
  readonly pointerSteps: PointerStep[] = [];

  getCapabilities(): OSCapabilities {
    return {
      platform: this.platform,
      driverName: 'DryRun Simulated Driver',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'Simulated OS driver for safe previews and automated testing.',
    };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    return {
      platform: this.platform,
      windowTitle: 'Chute Demo Workspace',
      processName: 'chute-demo',
      capturedAt: Date.now(),
      captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
      openWindows: [
        { title: 'New Tab - Google Chrome', processName: 'chrome' },
        { title: 'Chute - Visual Studio Code', processName: 'Code' },
      ],
      nodes: [
        {
          id: 'el-search',
          role: 'Edit',
          name: 'Search or jump to...',
          bounds: { x: 420, y: 56, width: 420, height: 34 },
          focused: false,
          enabled: true,
        },
        {
          id: 'el-new-tab',
          role: 'Button',
          name: 'New Tab',
          bounds: { x: 260, y: 14, width: 32, height: 28 },
          enabled: true,
        },
        {
          id: 'el-run',
          role: 'Button',
          name: 'Run',
          bounds: { x: 1120, y: 64, width: 84, height: 32 },
          enabled: true,
        },
        {
          id: 'el-save',
          role: 'Button',
          name: 'Save',
          bounds: { x: 1020, y: 64, width: 84, height: 32 },
          enabled: true,
        },
        {
          id: 'el-terminal',
          role: 'Document',
          name: 'Terminal Output',
          bounds: { x: 180, y: 540, width: 960, height: 260 },
          enabled: true,
        },
      ],
    };
  }

  async pointer(step: PointerStep): Promise<void> {
    this.pointerSteps.push(step);
  }

  async execute(action: ComputerAction): Promise<void> {
    this.executedActions.push(action);
    if (action.type === 'wait') {
      await new Promise((r) => setTimeout(r, Math.min(action.ms, 50)));
    }
  }

  dispose(): void {
    this.executedActions = [];
  }
}
