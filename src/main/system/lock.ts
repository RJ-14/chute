import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { RunTool, runTool } from '../os/linux';

/** Desktops that tell the system when they lock the screen. Others lock it without a word. */
export const tellsLock = (platform: NodeJS.Platform, desktop = ''): boolean => platform !== 'linux' || /gnome|unity|kde|plasma/i.test(desktop);

const LOGIN = 'org.freedesktop.login1';
const call = (path: string, method: string, ...args: string[]) => ['call', '--system', '--dest', LOGIN, '--object-path', path, '--method', method, ...args];

/** Follows the lines of a program until it is told to stop. */
export type Follow = (command: string, args: string[], line: (text: string) => void) => () => void;
const follow: Follow = (command, args, line) => {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] });
  child.on('error', () => undefined);
  createInterface({ input: child.stdout }).on('line', line);
  return () => void child.kill();
};

/** Electron does not hear on Linux that the screen is locked; the login service of the system does. Returns how to stop. */
export async function watchLock(changed: (locked: boolean) => void, run: RunTool = runTool, listen: Follow = follow): Promise<() => void> {
  const own = `/org/freedesktop/login1/session/auto`;
  const ask = (name: string) => run('gdbus', call(own, 'org.freedesktop.DBus.Properties.Get', `${LOGIN}.Session`, name));
  const id = (await ask('Id')).match(/'([^']+)'/)?.[1];
  const path = id && (await run('gdbus', call('/org/freedesktop/login1', `${LOGIN}.Manager.GetSession`, id))).match(/'(\/[^']+)'/)?.[1];
  if (!path) throw new Error('The system does not say which session this is');
  let last = false;
  const tell = (locked: boolean) => {
    if (locked === last) return;
    last = locked;
    changed(locked);
  };
  const stop = listen('gdbus', ['monitor', '--system', '--dest', LOGIN, '--object-path', path], (text) => {
    const said = text.match(/PropertiesChanged .*'LockedHint': <(true|false)>/)?.[1];
    if (said) tell(said === 'true');
  });
  // It may have been locked before Chute started.
  if ((await ask('LockedHint').catch(() => '')).includes('true')) tell(true);
  return stop;
}
