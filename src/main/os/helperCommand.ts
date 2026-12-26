import { resolveNativeAsset } from './nativeAssets';
import { windowsCommand } from './windows';
import { WorkerCommand } from './workerClient';

/** How to start the native helper for this system. `mainPid`: Chute itself, when another process of it asks. */
export function helperCommand(platform: NodeJS.Platform, mainPid = Number(process.env.CHUTE_MAIN_PID) || process.pid): WorkerCommand {
  const env = { ...process.env, CHUTE_OWN_PIDS: [...new Set([mainPid, process.pid])].join(',') };
  if (platform === 'win32') return windowsCommand(env);
  if (platform === 'darwin') return { command: resolveNativeAsset('bin/chute-mac-helper'), args: [], env };
  return { command: 'python3', args: ['-u', resolveNativeAsset('linux/helper.py')], env };
}
