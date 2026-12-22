import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { A11yNode, A11ySnapshot, ComputerAction, OSCapabilities } from '../../shared/types';
import { OSDriver } from './driver';

const execFileAsync = promisify(execFile);

function runJxa(script: string): Promise<string> {
  return execFileAsync('osascript', ['-l', 'JavaScript', '-e', script], { timeout: 4000 }).then(
    (res) => res.stdout.trim(),
  );
}

export class MacOSDriver implements OSDriver {
  readonly platform = 'darwin' as const;

  getCapabilities(): OSCapabilities {
    return {
      platform: 'darwin',
      driverName: 'macOS JXA + CoreGraphics / AXUIElement Bridge',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'Requires Accessibility & Screen Recording permissions in System Settings > Privacy & Security.',
    };
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    const script = `
      const se = Application('System Events');
      const front = se.applicationProcesses.whose({ frontmost: true })[0];
      const procName = front.name();
      let winTitle = procName;
      const nodes = [];
      try {
        const win = front.windows[0];
        winTitle = win.name() || procName;
        const els = win.entireContents();
        const limit = Math.min(els.length, 60);
        for (let i = 0; i < limit; i++) {
          try {
            const el = els[i];
            const pos = el.position();
            const size = el.size();
            const name = el.name() || el.title() || el.description() || '';
            if (name && size[0] > 4 && size[1] > 4) {
              nodes.push({
                id: 'ax-' + i,
                role: el.role(),
                name: String(name),
                bounds: { x: pos[0], y: pos[1], width: size[0], height: size[1] },
                enabled: true
              });
            }
          } catch (e) {}
        }
      } catch (e) {}
      JSON.stringify({ windowTitle: winTitle, processName: procName, nodes });
    `;
    try {
      const raw = await runJxa(script);
      const parsed = JSON.parse(raw) as { windowTitle?: string; processName?: string; nodes?: A11yNode[] };
      return {
        platform: 'darwin',
        windowTitle: parsed.windowTitle || 'Desktop',
        processName: parsed.processName || 'Finder',
        capturedAt: Date.now(),
        captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
        nodes: parsed.nodes || [],
      };
    } catch {
      return {
        platform: 'darwin',
        windowTitle: 'Desktop (Grant Accessibility Permission)',
        processName: 'Finder',
        capturedAt: Date.now(),
        captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
        nodes: [],
      };
    }
  }

  async execute(action: ComputerAction): Promise<void> {
    switch (action.type) {
      case 'move': {
        await runJxa(`
          ObjC.import('CoreGraphics');
          const pt = $.CGPointMake(${Math.round(action.x)}, ${Math.round(action.y)});
          const ev = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, $.kCGMouseButtonLeft);
          $.CGEventPost($.kCGHIDEventTap, ev);
        `);
        break;
      }
      case 'click': {
        const isRight = action.button === 'right';
        const down = isRight ? 'kCGEventRightMouseDown' : 'kCGEventLeftMouseDown';
        const up = isRight ? 'kCGEventRightMouseUp' : 'kCGEventLeftMouseUp';
        const btn = isRight ? 'kCGMouseButtonRight' : 'kCGMouseButtonLeft';
        const clicks = action.button === 'double' ? 2 : 1;
        await runJxa(`
          ObjC.import('CoreGraphics');
          const pt = $.CGPointMake(${Math.round(action.x)}, ${Math.round(action.y)});
          for (let i = 0; i < ${clicks}; i++) {
            const d = $.CGEventCreateMouseEvent(null, $.${down}, pt, $.${btn});
            const u = $.CGEventCreateMouseEvent(null, $.${up}, pt, $.${btn});
            $.CGEventPost($.kCGHIDEventTap, d);
            $.CGEventPost($.kCGHIDEventTap, u);
          }
        `);
        break;
      }
      case 'type': {
        const escaped = JSON.stringify(action.text);
        await runJxa(`
          const se = Application('System Events');
          se.keystroke(${escaped});
          ${action.pressEnter ? 'se.keyCode(36);' : ''}
        `);
        break;
      }
      case 'hotkey': {
        const mods: string[] = [];
        let key = '';
        for (const k of action.keys) {
          const low = k.toLowerCase();
          if (low === 'cmd' || low === 'meta' || low === 'command') mods.push('command down');
          else if (low === 'ctrl' || low === 'control') mods.push('control down');
          else if (low === 'alt' || low === 'option') mods.push('option down');
          else if (low === 'shift') mods.push('shift down');
          else key = low;
        }
        await runJxa(`
          const se = Application('System Events');
          se.keystroke(${JSON.stringify(key)}, { using: ${JSON.stringify(mods)} });
        `);
        break;
      }
      case 'scroll': {
        await runJxa(`
          ObjC.import('CoreGraphics');
          const ev = $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitPixel, 1, ${Math.round(-action.deltaY)});
          $.CGEventPost($.kCGHIDEventTap, ev);
        `);
        break;
      }
      case 'focus_window': {
        const appName = action.appName.toLowerCase().includes('chrome')
          ? 'Google Chrome'
          : action.appName;
        await runJxa(`Application(${JSON.stringify(appName)}).activate();`);
        break;
      }
      case 'open_url': {
        const args = action.browser?.toLowerCase().includes('chrome')
          ? ['-a', 'Google Chrome', action.url]
          : [action.url];
        await execFileAsync('open', args);
        break;
      }
      case 'drag': {
        await runJxa(`
          ObjC.import('CoreGraphics');
          const p1 = $.CGPointMake(${Math.round(action.fromX)}, ${Math.round(action.fromY)});
          const p2 = $.CGPointMake(${Math.round(action.toX)}, ${Math.round(action.toY)});
          $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDown, p1, $.kCGMouseButtonLeft));
          $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseDragged, p2, $.kCGMouseButtonLeft));
          $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventLeftMouseUp, p2, $.kCGMouseButtonLeft));
        `);
        break;
      }
      case 'key_hold': {
        await runJxa(`
          const se = Application('System Events');
          se.keyDown(${JSON.stringify(action.key)});
          delay(${Math.max(0.05, Math.min(2.5, action.durationMs / 1000))});
          se.keyUp(${JSON.stringify(action.key)});
        `);
        break;
      }
      case 'clipboard_write': {
        await runJxa(`
          const app = Application.currentApplication();
          app.includeStandardAdditions = true;
          app.setTheClipboardTo(${JSON.stringify(action.text)});
        `);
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
    // Stateless osascript calls
  }
}
