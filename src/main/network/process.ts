import { bonjour, Finding, upnp, windowsDevices } from './listen';
import { look } from './look';
import { surroundings, Surroundings } from './system';

/** Runs apart from the rest of Chute: what strangers on the network answer is read here, and only here. */
export type ToScanner = { do: 'where' | 'listen' } | { do: 'look'; known: string[] } | { do: 'stop' };
export type FromScanner = { is: 'where'; here: Surroundings } | { is: 'found'; finding: Finding } | { is: 'done'; error?: string };

const { parentPort } = process;
const send = (m: FromScanner) => parentPort.postMessage(m);
const found = (finding: Finding) => send({ is: 'found', finding });
let round = 0;

parentPort.on('message', (e) => {
  const m = e.data as ToScanner;
  const mine = ++round;
  if (m.do === 'stop') return;
  void (async () => {
    // Asked anew each time: the computer may have moved to another network meanwhile.
    const here = await surroundings();
    if (mine !== round) return;
    send({ is: 'where', here });
    const { lan } = here;
    if (m.do === 'where' || !lan) return send({ is: 'done' });
    if (m.do === 'listen') await Promise.all([bonjour(lan, found), upnp(lan, found), windowsDevices(lan, found)]);
    if (m.do === 'look') await look(lan, m.known, async () => Object.keys((await surroundings()).neighbours), found, () => mine !== round);
    // The system has met more devices by now.
    if (mine === round) send({ is: 'where', here: await surroundings() });
    send({ is: 'done' });
    return undefined;
  })().catch((err: unknown) => send({ is: 'done', error: err instanceof Error ? err.message : String(err) }));
});
