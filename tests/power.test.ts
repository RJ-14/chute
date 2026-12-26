// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { powerCommand } from '../src/main/system/power';

describe('switching off', () => {
  it('never forces apps to close', () => {
    // Its own help: a delay above 0 implies /f.
    expect(powerCommand('shutdown', 'win32')).toEqual({ command: 'shutdown.exe', args: ['/s', '/t', '0'] });
    expect(powerCommand('restart', 'win32')).toEqual({ command: 'shutdown.exe', args: ['/r', '/t', '0'] });
    expect(powerCommand('shutdown', 'darwin')).toEqual({ command: 'osascript', args: ['-e', 'tell application "System Events" to shut down'] });
    expect(powerCommand('shutdown', 'linux', 'ubuntu:GNOME')).toEqual({ command: 'gnome-session-quit', args: ['--power-off', '--no-prompt'] });
    expect(powerCommand('restart', 'linux', 'KDE')).toEqual({ command: 'systemctl', args: ['reboot', '--check-inhibitors=yes'] });
    for (const os of ['win32', 'darwin', 'linux'] as const) {
      for (const what of ['shutdown', 'restart', 'sleep', 'lock'] as const) {
        const { command, args } = powerCommand(what, os);
        expect(command).toBeTruthy();
        expect(args.join(' ')).not.toMatch(/(^|\s)(\/f|--force|-f|-i|--ignore-inhibitors)(\s|$)/i);
      }
    }
  });
});
