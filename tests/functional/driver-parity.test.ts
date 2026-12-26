import os from 'node:os';
// @vitest-environment node
/** The three drivers must do the same thing for the same action. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LinuxDriver, RunTool } from '../../src/main/os/linux';
import { MacOSDriver } from '../../src/main/os/macos';
import { WindowsDriver, materializeWorkerScript } from '../../src/main/os/windows';
import { computeCaptureGeometry } from '../../src/main/os/screenGeometry';
import { NativeWorkerClient } from '../../src/main/os/workerClient';
import { toOpenableUrl, isOpenableDocument } from '../../src/main/security/urls';
import { ComputerAction } from '../../src/shared/types';

const read = (p: string) => fs.readFileSync(path.resolve('native', p), 'utf8');

function fakeWorker(answer: (p: Record<string, unknown>) => unknown = () => null) {
  const sent: Record<string, unknown>[] = [];
  const worker = { ensure: async () => {}, dispose: () => {}, send: async (p: Record<string, unknown>) => (sent.push(p), answer(p)) };
  return { worker: worker as unknown as NativeWorkerClient, sent };
}
function linux(session: 'x11' | 'wayland') {
  const ran: Array<{ line: string; stdin?: string }> = [];
  const run: RunTool = async (cmd, args, stdin) => (ran.push({ line: [cmd, ...args].join(' '), stdin }), '');
  const { worker } = fakeWorker((p) => (p.op === 'find_window' ? { windowId: '77' } : null));
  return { driver: new LinuxDriver(worker, run, { XDG_SESSION_TYPE: session }), ran };
}

const ACTIONS: ComputerAction[] = [
  { type: 'click', x: 10, y: 20 },
  { type: 'click', x: 10, y: 20, button: 'double' },
  { type: 'click', x: 10, y: 20, button: 'right' },
  { type: 'move', x: 5, y: 6 },
  { type: 'type', text: 'hi', pressEnter: true },
  { type: 'type', text: 'Een langere tekst\nmet één nieuwe regel' },
  { type: 'hotkey', keys: ['ctrl', 'Enter'] },
  { type: 'key_hold', key: 'ArrowRight', durationMs: 50 },
  { type: 'scroll', x: 1, y: 2, deltaY: 360 },
  { type: 'drag', fromX: 0, fromY: 0, toX: 24, toY: 24, durationMs: 100 },
  { type: 'clipboard_write', text: '$(touch /tmp/pwned) "quoted"' },
  { type: 'focus_window', appName: 'Notes' },
  { type: 'open_url', url: 'https://example.com' },
];

describe('Driver parity', () => {
  it('macOS and Windows send identical commands for every action', async () => {
    const mac = fakeWorker();
    const win = fakeWorker();
    for (const a of ACTIONS) {
      await new MacOSDriver(mac.worker).execute(a);
      await new WindowsDriver(win.worker).execute(a);
    }
    expect(mac.sent).toEqual(win.sent);
    expect(mac.sent).toHaveLength(ACTIONS.length);
  });

  it('every native helper implements every operation it is sent', async () => {
    const { worker, sent } = fakeWorker();
    const mac = new MacOSDriver(worker);
    for (const a of ACTIONS) await mac.execute(a);
    const ops = [...new Set(sent.map((s) => String(s.op))), 'inspect', 'fingerprint', 'permissions', 'windows', 'apps', 'awake', 'clipboard_secret', 'clipboard_clear'];
    for (const op of ops) {
      expect(read('macos/main.swift'), `macOS ${op}`).toContain(`case "${op}"`);
      expect(read('windows/worker.ps1'), `Windows ${op}`).toContain(`case "${op}"`);
    }
    for (const op of ['inspect', 'fingerprint', 'permissions', 'windows', 'apps', 'awake', 'find_window', 'find_app']) {
      expect(read('linux/helper.py'), `Linux ${op}`).toContain(`"${op}":`);
    }
  });

  it.each(['x11', 'wayland'] as const)('Linux on %s carries out every action', async (session) => {
    for (const a of ACTIONS.filter((x) => x.type !== 'open_url' && !(session === 'wayland' && x.type === 'focus_window'))) {
      const { driver, ran } = linux(session);
      await driver.execute(a);
      expect(ran.length, a.type).toBeGreaterThan(0);
    }
  });

  it('Linux uses real key names, the pointer position and the scroll distance', async () => {
    const { driver, ran } = linux('x11');
    await driver.execute({ type: 'hotkey', keys: ['ctrl', 'Enter'] });
    await driver.execute({ type: 'scroll', x: 100, y: 200, deltaY: 360 });
    expect(ran.map((r) => r.line)).toEqual(['xdotool key --clearmodifiers ctrl+Return', 'xdotool mousemove 100 200', 'xdotool click --repeat 3 --delay 8 5']);
  });

  it('Linux passes clipboard text on stdin, never through a shell', async () => {
    const { driver, ran } = linux('x11');
    await driver.execute({ type: 'clipboard_write', text: '$(touch /tmp/pwned)' });
    expect(ran).toEqual([{ line: 'xclip -selection clipboard', stdin: '$(touch /tmp/pwned)' }]);
  });

  it('uses the same role names everywhere', () => {
    for (const role of ['Button', 'Hyperlink', 'Edit', 'CheckBox', 'ComboBox', 'MenuItem', 'TabItem']) {
      for (const file of ['macos/main.swift', 'windows/worker.ps1', 'linux/helper.py']) expect(read(file), `${role} in ${file}`).toContain(`"${role}"`);
    }
  });

  it('refuses links and files that would run something', () => {
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-settings:', '-a Calculator', 'C:\\Windows\\cmd.exe']) expect(() => toOpenableUrl(bad), bad).toThrow();
    for (const bad of ['a.exe', 'a.command', 'a.app', 'a.sh', 'a.ps1', 'a']) expect(isOpenableDocument(bad), bad).toBe(false);
    expect(isOpenableDocument('report.md')).toBe(true);
  });

  it('describes displays in the space each system clicks in', () => {
    const bounds = { x: 1470, y: 0, width: 1920, height: 1080 };
    expect(computeCaptureGeometry({ bounds, scaleFactor: 2 }, 'darwin')).toMatchObject({ screenWidth: 1920, originX: 1470, scaleFactor: 1, imageWidth: 1600 });
    const physicalBounds = { x: 3440, y: 0, width: 2880, height: 1620 };
    expect(computeCaptureGeometry({ bounds, scaleFactor: 1.5, physicalBounds }, 'win32')).toMatchObject({ screenWidth: 2880, originX: 3440, scaleFactor: 1.5 });
  });

  it('replaces a tampered worker script instead of running it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-ps-'));
    const file = materializeWorkerScript('Write-Host ok', dir);
    fs.writeFileSync(file, 'evil');
    expect(materializeWorkerScript('Write-Host ok', dir)).toBe(file);
    expect(fs.readFileSync(file, 'utf8')).toBe('\uFEFFWrite-Host ok');
    fs.rmSync(dir, { recursive: true });
  });
});
