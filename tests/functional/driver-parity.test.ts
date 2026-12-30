import os from 'node:os';
// @vitest-environment node
/** The three drivers must do the same thing for the same action. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LinuxDriver, RunTool } from '../../src/main/os/linux';
import { MacOSDriver } from '../../src/main/os/macos';
import { WindowsDriver, materializeWorkerScript } from '../../src/main/os/windows';
import { computeCaptureGeometry } from '../../src/main/os/screenGeometry';
import { NativeWorkerClient } from '../../src/main/os/workerClient';
import { toOpenableUrl, isOpenableDocument } from '../../src/main/security/urls';
import { sameShortcut } from '../../src/main/os/keys';
import { DryRunDriver } from '../../src/main/os/dryrun';
import { PointerStep } from '../../src/main/os/driver';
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
    const ops = [...new Set(sent.map((s) => String(s.op))), 'inspect', 'fingerprint', 'permissions', 'windows', 'apps', 'awake', 'clipboard_secret', 'clipboard_clear', 'identify', 'fill_secret', 'pointer'];
    for (const op of ops) {
      expect(read('macos/main.swift'), `macOS ${op}`).toContain(`case "${op}"`);
      expect(read('windows/worker.ps1'), `Windows ${op}`).toContain(`case "${op}"`);
    }
    for (const op of ['inspect', 'fingerprint', 'permissions', 'windows', 'apps', 'awake', 'find_window', 'find_app', 'identify', 'fill_secret']) {
      expect(read('linux/helper.py'), `Linux ${op}`).toContain(`"${op}":`);
    }
  });

  it('all three tell which program and page is in front in the same words; Wayland cannot, and says nothing', async () => {
    const here = { app: { name: 'Chrome', id: 'chrome', publisher: 'Google LLC', browser: true }, page: { top: 'https://a.example/', frame: 'https://a.example/' }, fields: [] };
    const drivers = [new MacOSDriver(fakeWorker(() => here).worker), new WindowsDriver(fakeWorker(() => here).worker), new LinuxDriver(fakeWorker(() => here).worker, async () => '', { XDG_SESSION_TYPE: 'x11' })];
    for (const d of drivers) expect(await d.identify?.()).toEqual(here);
    expect(linux('wayland').driver.identify).toBeUndefined();
  });

  it('the macOS helper makes every Chromium browser show its pages, Opera GX too, and counts a field once', () => {
    const swift = read('macos/main.swift');
    expect(swift).toContain('"com.operasoftware.OperaGX": "A2P9LX4JPN"');
    expect(swift).toMatch(/browserTeams\[id\] != nil, !ownEngine\.contains\(id\) \{\s+AXUIElementSetAttributeValue\(app, "AXEnhancedUserInterface"/);
    for (const once of ['guard seen.insert(el).inserted', 'guard seen.insert(at.el).inserted']) expect(swift).toContain(once);
  });

  it('the Linux helper knows a frame and a fake browser, and stops typing when another window opens', (t) => {
    const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'print(1)'], { encoding: 'utf8' }).stdout?.trim() === '1');
    if (!python) return t.skip();
    const out = JSON.parse(spawnSync(python, ['tests/functional/linux_identify.py'], { encoding: 'utf8' }).stdout) as Record<string, never>;
    expect(out).toMatchObject({
      plain: { app: { id: 'chrome', publisher: 'system', browser: true }, page: { top: 'https://a.example/login', frame: 'https://a.example/login' } },
      all: [{ typed: 'all' }, 'pä$s w', 'Return'],
      'lost letter': [{ typed: 'all' }, 'pä$s w', 'Return'],
      incomplete: [{ typed: 'stopped' }, false],
      'window opened': [{ typed: 'stopped' }, 'pä$'],
      'other page': [{ typed: 'stopped' }, null],
      frame: { top: 'https://a.example/login', frame: 'https://f.example/' },
      'filled field': [false, true], value: 'ada', 'nameless frame': true, 'firefox frame': true, 'fake chrome': { browser: false },
    });
  });

  it('no helper takes the clipboard or a program argument for a secret, or repeats one in an error', () => {
    const part = (file: string, from: string, to: string) => {
      const text = read(file);
      const at = text.indexOf(from);
      expect(at, `${file}: ${from}`).toBeGreaterThan(0);
      return text.slice(at, text.indexOf(to, at));
    };
    const fills = [part('windows/worker.ps1', 'static Obj FillSecret', '#endregion'), part('macos/main.swift', 'func fillSecret', '// MARK'), part('linux/helper.py', 'def fill_secret', '\nOPS')];
    for (const fill of fills) expect(fill).not.toMatch(/Clipboard\.|NSPasteboard|xclip|wl-copy/);
    expect(fills[2]).toMatch(/"--file", "-"/);
  });

  it.each(['x11', 'wayland'] as const)('Linux on %s carries out every action', async (session) => {
    for (const a of ACTIONS.filter((x) => x.type !== 'open_url' && !(session === 'wayland' && x.type === 'focus_window'))) {
      const { driver, ran } = linux(session);
      await driver.execute(a);
      expect(ran.length, a.type).toBeGreaterThan(0);
    }
  });

  describe('press, move and release as separate steps', () => {
    const STEPS: PointerStep[] = [{ phase: 'down', x: 10, y: 20 }, { phase: 'move', x: 30.4, y: 40 }, { phase: 'up', x: 50, y: 60 }];

    it('macOS and Windows get them one by one', async () => {
      for (const Driver of [MacOSDriver, WindowsDriver]) {
        const { worker, sent } = fakeWorker();
        const driver = new Driver(worker);
        for (const s of STEPS) await driver.pointer(s);
        expect(sent).toEqual(STEPS.map((s) => ({ op: 'pointer', ...s })));
      }
    });

    it('Linux holds the button in between', async () => {
      const lines = async (session: 'x11' | 'wayland') => {
        const { driver, ran } = linux(session);
        for (const s of STEPS) await driver.pointer(s);
        return ran.map((r) => r.line);
      };
      expect(await lines('x11')).toEqual(['xdotool mousemove 10 20', 'xdotool mousedown 1', 'xdotool mousemove 30 40', 'xdotool mousemove 50 60', 'xdotool mouseup 1']);
      expect(await lines('wayland')).toEqual(['ydotool mousemove --absolute -x 10 -y 20', 'ydotool click 0x40', 'ydotool mousemove --absolute -x 30 -y 40', 'ydotool mousemove --absolute -x 50 -y 60', 'ydotool click 0x80']);
    });

    it('Linux releases the button also when the pointer cannot move', async () => {
      const ran: string[] = [];
      const driver = new LinuxDriver(fakeWorker().worker, async (cmd, args) => {
        ran.push(args[0]);
        if (args[0] === 'mousemove') throw new Error('no');
        return '';
      }, { XDG_SESSION_TYPE: 'x11' });
      await expect(driver.pointer({ phase: 'up', x: 1, y: 1 })).rejects.toThrow('no');
      expect(ran).toEqual(['mousemove', 'mouseup']);
    });

    it('the helpers let go when Chute is gone', () => {
      expect(read('macos/main.swift')).toMatch(/letGo\(\)\s+exit\(0\)/);
      expect(read('windows/worker.ps1')).toMatch(/if \(line == null\) \{ LetGo\(\); break; \}/);
    });

    it('a simulation only writes them down', async () => {
      const driver = new DryRunDriver();
      for (const s of STEPS) await driver.pointer(s);
      expect(driver.pointerSteps).toEqual(STEPS);
      expect(driver.executedActions).toEqual([]);
    });
  });

  it('knows the keys of a shortcut however they are written', () => {
    expect(sameShortcut(['shift', 'control', 'M'], 'CommandOrControl+Shift+M', 'win32')).toBe(true);
    expect(sameShortcut(['cmd+shift+m'], 'CommandOrControl+Shift+M', 'darwin')).toBe(true);
    expect(sameShortcut(['ctrl', 'shift', 'm'], 'CommandOrControl+Shift+M', 'darwin')).toBe(false);
    expect(sameShortcut(['ctrl', 'm'], 'CommandOrControl+Shift+M', 'linux')).toBe(false);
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

  it('Linux refuses a point outside the screen and a password field, as the other two do', async () => {
    const ran: string[] = [];
    const answers: Record<string, unknown> = { screen_size: { width: 1280, height: 800 }, password_focused: true };
    for (const session of ['x11', 'wayland']) {
      const driver = new LinuxDriver(fakeWorker((p) => answers[String(p.op)]).worker, async (c) => (ran.push(c), ''), { XDG_SESSION_TYPE: session });
      for (const a of [{ type: 'click', x: 5000, y: 10 }, { type: 'drag', fromX: 1, fromY: 1, toX: 1, toY: 900 }, { type: 'move', x: -40, y: 0 }] as ComputerAction[]) await expect(driver.execute(a), a.type).rejects.toThrow('is outside every display');
      await expect(driver.execute({ type: 'type', text: 'x' })).rejects.toThrow('This is a password field');
    }
    expect(ran).toEqual([]);
  });

  it('Linux puts back a copied picture or file after it pasted text', async () => {
    const png = '\x89PNG\xff\x00';
    for (const [kind, data] of [['image/png', png], ['x-special/gnome-copied-files', 'copy\nfile:///home/me/a']]) {
      const put: unknown[] = [];
      const run: RunTool = async (_c, args, stdin, encoding) => {
        if (stdin !== undefined) put.push([args.at(-1), stdin, encoding]);
        return args.includes('TARGETS') ? `TARGETS\n${kind}\n` : args.includes('-o') && args.includes(kind) ? data : '';
      };
      await new LinuxDriver(fakeWorker().worker, run, { XDG_SESSION_TYPE: 'x11' }).execute({ type: 'type', text: 'é' });
      expect(put).toEqual([['clipboard', 'é', undefined], [kind, data, 'latin1']]);
    }
  });

  it('every helper tells the folder, where windows are, and whether a box or button is on', () => {
    for (const file of ['macos/main.swift', 'windows/worker.ps1', 'linux/helper.py']) {
      const text = read(file);
      for (const word of ['"folder"', '"openWindows"', '"bounds"', '"checked"', '"RadioButton"']) expect(text, `${word} in ${file}`).toContain(word);
    }
  });

  it('the Linux helper wakes Chromium and finds the folder of the window in front', (t) => {
    const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'print(1)'], { encoding: 'utf8' }).stdout?.trim() === '1');
    if (!python) return t.skip();
    const out = JSON.parse(spawnSync(python, ['tests/functional/linux_look.py'], { encoding: 'utf8' }).stdout) as Record<string, unknown>;
    expect(out).toEqual({
      'woken once': 1, tabs: '/home/me/Tax/2026', 'other window': '/srv/a, b', 'not a file manager': '', 'save window': true, 'folder that is gone': 'Gone',
      'open windows': [{ title: 'W', processName: 'A', bounds: { x: 9, y: 0, width: 102, height: 60 } }, { title: 'B', processName: 'B' }],
      'password': [true, false],
    });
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
