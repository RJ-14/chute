import { bonjour, Finding, upnp, windowsDevices } from './listen';
import { look } from './look';
import { networkId, surroundings, Surroundings } from './system';

/** Runs apart from the rest of Chute: what strangers on the network answer is read here, and only here. */
export type ToScanner = { do: 'where' } | { do: 'listen'; on: string } | { do: 'look'; on: string; known: string[] } | { do: 'stop' };
export type FromScanner = { is: 'where'; here: Surroundings } | { is: 'found'; finding: Finding } | { is: 'done'; error?: string };

const { parentPort } = process;
const send = (m: FromScanner) => parentPort.postMessage(m);
let round = 0;

parentPort.on('message', (e) => {
  const m = e.data as ToScanner;
  const mine = ++round;
  const found = (finding: Finding) => mine === round && send({ is: 'found', finding });
  if (m.do === 'stop') return;
  void (async () => {
    // Asked anew each time: the computer may have moved to another network meanwhile.
    const here = await surroundings();
    if (mine !== round) return;
    send({ is: 'where', here });
    const { lan } = here;
    // The yes of the user is for one network. In another one, nobody is contacted.
    if (m.do === 'where' || !lan || networkId(here) !== m.on) return send({ is: 'done' });
    if (m.do === 'listen') await Promise.all([bonjour(lan, found), upnp(lan, found), windowsDevices(lan, found)]);
    if (m.do === 'look') await look(lan, m.known, async () => Object.keys((await surroundings()).neighbours), found, () => mine !== round);
    // The system has met more devices by now.
    const after = await surroundings();
    // A newer round has its own end.
    if (mine !== round) return;
    send({ is: 'where', here: after });
    send({ is: 'done' });
    return undefined;
  })().catch((err: unknown) => mine === round && send({ is: 'done', error: err instanceof Error ? err.message : String(err) }));
});
