import { expecting, FocusIdentity } from '../os/driver';
import type { NativeWorkerClient } from '../os/workerClient';

export interface TypeRequest {
  text: string;
  ref: string;
  where: FocusIdentity;
  password: boolean;
  enter: boolean;
  /** Boxes for one digit each move the cursor themselves: then the page has to stay the same, not the field. */
  moves: boolean;
}
export type TypeInto = (r: TypeRequest) => Promise<'all' | 'stopped'>;

export const typer = (worker: Pick<NativeWorkerClient, 'send'>): TypeInto => async ({ where, ...r }) =>
  (await worker.send<{ typed: 'all' | 'stopped' }>({ op: 'fill_secret', ...r, expect: expecting(where) }, 30_000)).typed;
