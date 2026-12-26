import { SecretClipboard } from './clipboard';
import { Envelope, FromVault, serve } from './serve';
import { IdentityVault } from './vault';
import { typer } from './typer';
import { helperCommand } from '../os/helperCommand';
import { NativeWorkerClient } from '../os/workerClient';

/** Starts in an Electron utility process of its own, so the part that talks to models never holds the key. */
const dir = process.env.CHUTE_VAULT_DIR;
if (!dir) throw new Error('No folder for the vault');
const { parentPort } = process;
// One helper of its own for copying and typing, so neither passes through the main process.
const worker = new NativeWorkerClient('Vault', () => helperCommand(process.platform), 25_000);
const clipboard = new SecretClipboard(process.platform, worker);

serve(
  new IdentityVault(dir),
  { on: (fn) => parentPort.on('message', (e) => fn(e.data as Envelope)), send: (m: FromVault) => parentPort.postMessage(m) },
  { now: Date.now, ticks: () => performance.now(), every: (ms, fn) => void setInterval(fn, ms), clipboard, fetch: globalThis.fetch, typeInto: typer(worker) },
);
