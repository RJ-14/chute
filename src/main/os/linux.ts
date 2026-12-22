import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { A11yNode, A11ySnapshot, ComputerAction, OSCapabilities } from '../../shared/types';
import { OSDriver } from './driver';

const execFileAsync = promisify(execFile);

const ATSPI_PY = `
import json
try:
  import pyatspi
  desktop = pyatspi.Registry.getDesktop(0)
  nodes = []
  win_title = "Desktop"
  proc_name = "linux"
  for app in desktop:
    if not app: continue
    for win in app:
      try:
        st = win.getState()
        if st.contains(pyatspi.STATE_ACTIVE):
          win_title = win.name or app.name
          proc_name = app.name or "linux"
          def walk(el, depth=0):
            if depth > 5 or len(nodes) >= 70: return
            try:
              comp = el.queryComponent()
              ext = comp.getExtents(pyatspi.DESKTOP_COORDS)
              if el.name and ext.width > 4 and ext.height > 4:
                nodes.append({
                  "id": f"atspi-{len(nodes)}",
                  "role": el.getRoleName(),
                  "name": el.name,
                  "bounds": {"x": ext.x, "y": ext.y, "width": ext.width, "height": ext.height},
                  "enabled": True
                })
            except Exception:
              pass
            for child in el:
              walk(child, depth + 1)
          walk(win)
          break
      except Exception:
        pass
  print(json.dumps({"windowTitle": win_title, "processName": proc_name, "nodes": nodes}))
except Exception as e:
  print(json.dumps({"windowTitle": "Desktop", "processName": "linux", "nodes": []}))
`;

export class LinuxDriver implements OSDriver {
  readonly platform = 'linux' as const;
  private isWayland = Boolean(process.env.WAYLAND_DISPLAY);

  getCapabilities(): OSCapabilities {
    return {
      platform: 'linux',
      driverName: this.isWayland ? 'Linux Wayland (ydotool + AT-SPI2)' : 'Linux X11 (xdotool + AT-SPI2)',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: this.isWayland
        ? 'Uses ydotool for Wayland input and python3-pyatspi for AT-SPI2 accessibility trees.'
        : 'Uses xdotool for X11 input and python3-pyatspi for AT-SPI2 accessibility trees.',
    };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    try {
      const { stdout } = await execFileAsync('python3', ['-c', ATSPI_PY], { timeout: 4000 });
      const parsed = JSON.parse(stdout.trim()) as {
        windowTitle?: string;
        processName?: string;
        nodes?: A11yNode[];
      };
      return {
        platform: 'linux',
        windowTitle: parsed.windowTitle || 'Desktop',
        processName: parsed.processName || 'linux',
        capturedAt: Date.now(),
        captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
        nodes: parsed.nodes || [],
      };
    } catch {
      return {
        platform: 'linux',
        windowTitle: 'Desktop (Install python3-pyatspi for A11y)',
        processName: 'linux',
        capturedAt: Date.now(),
        captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
        nodes: [],
      };
    }
  }

  async execute(action: ComputerAction): Promise<void> {
    const tool = this.isWayland ? 'ydotool' : 'xdotool';
    switch (action.type) {
      case 'move':
        await execFileAsync(tool, ['mousemove', String(Math.round(action.x)), String(Math.round(action.y))]);
        break;
      case 'click': {
        await execFileAsync(tool, ['mousemove', String(Math.round(action.x)), String(Math.round(action.y))]);
        if (this.isWayland) {
          await execFileAsync('ydotool', ['click', action.button === 'right' ? '0xC1' : '0xC0']);
        } else {
          const btn = action.button === 'right' ? '3' : '1';
          const args = action.button === 'double' ? ['click', '--repeat', '2', btn] : ['click', btn];
          await execFileAsync('xdotool', args);
        }
        break;
      }
      case 'type':
        await execFileAsync(tool, ['type', '--', action.text]);
        if (action.pressEnter) {
          await execFileAsync(tool, ['key', 'Return']);
        }
        break;
      case 'hotkey': {
        const combo = action.keys.join('+');
        await execFileAsync(tool, ['key', combo]);
        break;
      }
      case 'scroll': {
        const btn = action.deltaY > 0 ? '5' : '4';
        await execFileAsync(tool, ['click', btn]);
        break;
      }
      case 'focus_window': {
        if (!this.isWayland) {
          await execFileAsync('xdotool', ['search', '--name', action.appName, 'windowactivate']).catch(() => {});
        }
        break;
      }
      case 'open_url': {
        const cmd = action.browser?.toLowerCase().includes('chrome') ? 'google-chrome' : 'xdg-open';
        await execFileAsync(cmd, [action.url]).catch(() => execFileAsync('xdg-open', [action.url]));
        break;
      }
      case 'drag': {
        if (!this.isWayland) {
          await execFileAsync('xdotool', [
            'mousemove',
            String(Math.round(action.fromX)),
            String(Math.round(action.fromY)),
            'mousedown',
            '1',
            'mousemove',
            '--sync',
            String(Math.round(action.toX)),
            String(Math.round(action.toY)),
            'mouseup',
            '1',
          ]);
        }
        break;
      }
      case 'key_hold': {
        if (!this.isWayland) {
          await execFileAsync('xdotool', ['keydown', action.key]);
          await new Promise((r) => setTimeout(r, Math.max(50, Math.min(2500, action.durationMs))));
          await execFileAsync('xdotool', ['keyup', action.key]);
        }
        break;
      }
      case 'clipboard_write': {
        await execFileAsync('sh', ['-c', `printf %s ${JSON.stringify(action.text)} | xclip -selection clipboard`]).catch(
          () => {},
        );
        break;
      }
      case 'wait':
        await new Promise((r) => setTimeout(r, action.ms));
        break;
      default:
        break;
    }
  }

  dispose(): void {
    // Stateless CLI calls
  }
}
