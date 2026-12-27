// @vitest-environment node
/** What Windows tells by itself, asked from macOS and Linux. */
import { describe, expect, it } from 'vitest';
import { labelFrom, printersFrom, sharesFrom } from '../src/main/network/system';
import { needsOf, Places } from '../src/main/permissions/needs';
import { Follow, tellsLock, watchLock } from '../src/main/system/lock';
import { A11ySnapshot } from '../src/shared/types';

describe('a locked screen on Linux', () => {
  const start = async (locked: boolean) => {
    const heard: boolean[] = [];
    let line: (text: string) => void = () => {};
    let args: string[] = [];
    let stopped = false;
    const listen: Follow = (_c, a, l) => ((args = a), (line = l), () => void (stopped = true));
    const run = async (_c: string, a: string[]) => (a.includes('Id') ? "(<'2'>,)" : a.includes('LockedHint') ? `(<${locked}>,)` : "(objectpath '/org/freedesktop/login1/session/_32',)");
    const stop = await watchLock((l) => heard.push(l), run, listen);
    const says = (value: boolean) => line(`/org/freedesktop/login1/session/_32: org.freedesktop.DBus.Properties.PropertiesChanged ('org.freedesktop.login1.Session', {'LockedHint': <${value}>}, @as [])`);
    return { heard, says, stop, args, line: (t: string) => line(t), stopped: () => stopped };
  };

  it('is heard once for each change, of this session only', async () => {
    const s = await start(false);
    expect(s.args.at(-1)).toBe('/org/freedesktop/login1/session/_32');
    s.says(true);
    s.says(true);
    s.line("x: org.freedesktop.DBus.Properties.PropertiesChanged ('org.freedesktop.login1.Session', {'IdleHint': <false>}, @as [])");
    s.says(false);
    expect(s.heard).toEqual([true, false]);
    s.stop();
    expect(s.stopped()).toBe(true);
  });

  it('counts when it was locked before Chute started', async () => expect((await start(true)).heard).toEqual([true]));

  it('fails when the system does not know the session', async () => {
    await expect(watchLock(() => {}, async () => '', () => () => {})).rejects.toThrow('which session');
  });

  it('is promised only on desktops that tell', () => {
    for (const d of ['ubuntu:GNOME', 'KDE']) expect(tellsLock('linux', d)).toBe(true);
    for (const d of ['XFCE', '', undefined]) expect(tellsLock('linux', d)).toBe(false);
    for (const p of ['win32', 'darwin'] as const) expect(tellsLock(p)).toBe(true);
  });
});

describe('what is in use on the network', () => {
  it('finds printers with a local address', () => {
    expect(printersFrom('device for Office_HP: ipp://192.168.1.9:631/ipp/print\ndevice for Far: socket://8.8.8.8:9100\ndevice for Air: dnssd://HP._ipp._tcp.local/\n')).toEqual([
      { host: '192.168.1.9', service: { kind: 'printer', name: 'Office HP' } },
    ]);
  });

  it('finds shared folders on Linux, also those a file manager opened', () => {
    const mounts = '//nas/my\\040photos /mnt/p cifs rw 0 0\nbox:/export /mnt/e nfs4 rw 0 0\n/dev/sda1 / ext4 rw 0 0';
    expect(sharesFrom(mounts, ['smb-share:server=nas,share=music'], '/run/user/1000/gvfs').map((s) => [s.host, s.service.name, s.service.path])).toEqual([
      ['nas', 'Shared folder my photos', '/mnt/p'], ['box', 'Shared folder export', '/mnt/e'], ['nas', 'Shared folder music', '/run/user/1000/gvfs/smb-share:server=nas,share=music'],
    ]);
  });

  it('names the network of the right card', () => {
    expect(labelFrom('Home: upstairs:wlan0\nWork VPN:tun0\n', 'wlan0')).toBe('Home: upstairs');
    expect(labelFrom('', 'wlan0')).toBeUndefined();
  });
});

it('judges a window to open or save on macOS by its folder, though it has no field for a name', () => {
  const places: Places = { documents: '/d', home: '/Users/me', resolve: (f) => f };
  const screen = (windowTitle: string) => ({ platform: 'darwin', processName: 'TextEdit', windowTitle, folder: '/Users/me/Tax/2026', nodes: [], capturedAt: 0, captureDurationMs: 1 }) as A11ySnapshot;
  for (const [title, change] of [['Open', false], ['Save', true]] as const) {
    expect(needsOf({ type: 'hotkey', keys: ['enter'] }, screen(title), places)).toEqual([{ kind: 'file', change, path: '/Users/me/Tax/2026' }]);
  }
});
