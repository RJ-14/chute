/** Devices on the user's own network, and what they offer. */
export type ServiceKind = 'web' | 'files' | 'database' | 'printer' | 'media' | 'camera' | 'home' | 'remote' | 'model' | 'other';
export type DeviceKind = ServiceKind | 'router' | 'computer' | 'phone';

export interface Service {
  kind: ServiceKind;
  name: string;
  port?: number;
  /** A page that can be opened. */
  url?: string;
  /** A place in the file manager. */
  path?: string;
}
export interface NetworkDevice {
  id: string;
  /** As the device calls itself; `given` is what the user calls it. */
  name: string;
  given?: string;
  kind: DeviceKind;
  /** Empty when another device has the address now. */
  address: string;
  /** Hardware address and name on the network, once known. */
  mac?: string;
  host?: string;
  services: Service[];
  firstSeen: number;
  lastSeen: number;
}
export interface NetworkState {
  on: boolean;
  /** Say it when a new device appears. */
  news: boolean;
  /** The network the computer is in. `allowed` is undefined until the user has answered. */
  here?: { id: string; label: string; allowed?: boolean; isPublic: boolean; devices: NetworkDevice[] };
  busy?: 'listening' | 'looking';
  /** Why there is nothing to show. */
  problem?: string;
  earlier: Array<{ id: string; label: string; devices: number }>;
}
export type NetworkRequest =
  | { do: 'state' | 'listen' | 'look' }
  | { do: 'on' | 'news'; on: boolean }
  | { do: 'allow'; id: string; yes: boolean }
  | { do: 'rename'; id: string; name: string }
  | { do: 'forgetDevice' | 'forgetNetwork'; id: string };

export const KIND_NAMES: Record<DeviceKind, string> = {
  router: 'Router', computer: 'Computer', phone: 'Phone', web: 'Web page', files: 'Storage', database: 'Database', printer: 'Printer', media: 'Media player', camera: 'Camera', home: 'Smart home', remote: 'Computer', model: 'Model server', other: 'Device',
};
export const callIt = (d: Pick<NetworkDevice, 'name' | 'given'>): string => d.given || d.name;
export const deviceTarget = (id: string): string => `net:${id}`;

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** What people call these things. */
const SAID: Partial<Record<DeviceKind, RegExp>> = {
  files: /\b(nas|file ?server|server|storage|shared? folders?|opslag|netwerkschijf|gedeelde map(pen)?)\b/i, printer: /\b(print|printer|scan|scanner|afdrukken|drucker)\b/i, router: /\b(router|modem|gateway)\b/i,
  camera: /\b(camera|webcam)\b/i, media: /\b(tv|television|speakers?|chromecast|sonos|media|televisie|luidsprekers?)\b/i, home: /\b(smart home|home assistant|hue|lights?|thermostat|lampen|verlichting)\b/i,
  database: /\b(database|databank|postgres|mysql|mongo|redis)\b/i, model: /\b(ollama|model server|lm studio)\b/i, remote: /\b(ssh|remote desktop|vnc|server)\b/i,
};
/** The devices a task is about. A model hears of no others. */
export function devicesFor(prompt: string, devices: NetworkDevice[], most = 5): NetworkDevice[] {
  const said = new Set(words(prompt));
  const score = (d: NetworkDevice) => {
    const name = words(callIt(d)).filter((w) => w.length > 2);
    if (d.address && prompt.includes(d.address)) return 3;
    if (name.length > 0 && name.every((w) => said.has(w))) return 3;
    return [d.kind, ...d.services.map((s) => s.kind)].some((k) => SAID[k]?.test(prompt)) ? 1 : 0;
  };
  return devices.map((d) => ({ d, n: score(d) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, most).map((x) => x.d);
}
