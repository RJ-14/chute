import { PowerAction } from '../../shared/automation';

export interface SystemCommand {
  command: string;
  args: string[];
}

/** The system's own way, which lets an app with unsaved work hold it back. Never a forced one. */
export function powerCommand(what: PowerAction, platform: NodeJS.Platform, desktop = ''): SystemCommand {
  if (platform === 'win32') {
    return {
      // With a delay above 0, shutdown.exe closes apps by force.
      shutdown: { command: 'shutdown.exe', args: ['/s', '/t', '0'] },
      restart: { command: 'shutdown.exe', args: ['/r', '/t', '0'] },
      sleep: { command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"] },
      lock: { command: 'rundll32.exe', args: ['user32.dll,LockWorkStation'] },
    }[what];
  }
  if (platform === 'darwin') {
    const tell = (words: string) => ({ command: 'osascript', args: ['-e', `tell application "System Events" to ${words}`] });
    return {
      shutdown: tell('shut down'),
      restart: tell('restart'),
      sleep: { command: 'pmset', args: ['sleepnow'] },
      lock: tell('keystroke "q" using {control down, command down}'),
    }[what];
  }
  const gnome = /gnome|unity/i.test(desktop);
  return {
    shutdown: gnome ? { command: 'gnome-session-quit', args: ['--power-off', '--no-prompt'] } : { command: 'systemctl', args: ['poweroff', '--check-inhibitors=yes'] },
    restart: gnome ? { command: 'gnome-session-quit', args: ['--reboot', '--no-prompt'] } : { command: 'systemctl', args: ['reboot', '--check-inhibitors=yes'] },
    sleep: { command: 'systemctl', args: ['suspend'] },
    lock: { command: 'loginctl', args: ['lock-session'] },
  }[what];
}
