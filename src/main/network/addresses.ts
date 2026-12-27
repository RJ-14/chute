import os from 'node:os';

/** The network the computer is in, as far as Chute may look around in it. */
export interface Lan {
  /** Of this computer. */
  address: string;
  /** Length of the network part. */
  bits: number;
  gateway?: string;
}

const VIRTUAL = /^(tun|tap|wg|utun|ppp|ipsec|zt|docker|br-|veth|virbr|vmnet|vboxnet)|vpn|wireguard|tailscale|zerotier|nordlynx|proton|mullvad|openvpn|hamachi|vethernet|hyper-v|virtualbox|vmware|wsl|docker|loopback/i;
export const MOST_ADDRESSES = 1024;

export const toNumber = (ip: string): number | undefined => {
  const parts = ip.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) < 256 && String(Number(p)) === p)) return undefined;
  return parts.reduce((n, p) => n * 256 + Number(p), 0);
};
export const toAddress = (n: number): string => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

/** Addresses that only exist inside homes and offices. */
export function isPrivate(ip: string): boolean {
  const n = toNumber(ip);
  if (n === undefined) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168);
}

/** At most 1,024 addresses: in a larger network only the part around this computer. */
const bitsOf = (lan: Lan): number => Math.max(lan.bits, 32 - Math.log2(MOST_ADDRESSES));
function range(lan: Lan): [first: number, last: number] | undefined {
  const me = toNumber(lan.address);
  if (me === undefined || !isPrivate(lan.address) || lan.bits < 8 || lan.bits > 30) return undefined;
  const size = 2 ** (32 - bitsOf(lan));
  const start = Math.floor(me / size) * size;
  return [start + 1, start + size - 2];
}

/** The one check before anything is sent to an address. */
export function mayContact(address: string, lan: Lan): boolean {
  const n = toNumber(address);
  const r = range(lan);
  return n !== undefined && r !== undefined && isPrivate(address) && n >= r[0] && n <= r[1] && address !== lan.address;
}

export function allAddresses(lan: Lan): string[] {
  const r = range(lan);
  return r ? Array.from({ length: r[1] - r[0] + 1 }, (_, i) => toAddress(r[0] + i)).filter((a) => mayContact(a, lan)) : [];
}

const bitsFrom = (netmask: string): number => (toNumber(netmask) ?? 0).toString(2).replace(/0+$/, '').length;

/** The real network card that leads outside, never a VPN. */
export function pickLan(routes: Array<{ name: string; gateway: string }>, cards = os.networkInterfaces()): (Lan & { name: string }) | undefined {
  const usable = (name: string) => (VIRTUAL.test(name) ? undefined : cards[name]?.find((c) => c.family === 'IPv4' && !c.internal && isPrivate(c.address)));
  for (const { name, gateway } of routes) {
    const card = usable(name);
    if (card) return { name, address: card.address, bits: bitsFrom(card.netmask), ...(isPrivate(gateway) && { gateway }) };
  }
  return undefined;
}

/** A host without brackets, and IPv4 that is written as IPv6 as IPv4. */
export function plainHost(host: string): string {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\.$/, '');
  const v4 = h.match(/^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/);
  return v4 ? (v4[1] ?? toAddress(parseInt(v4[2], 16) * 65536 + parseInt(v4[3], 16))) : h;
}
const LOCAL_ENDING = /\.(local|lan|home|internal|home\.arpa|fritz\.box|localdomain)$/;
/** "nas.fritz.box" and "nas.local" are both "nas". */
export const bareHost = (host: string): string => plainHost(host).replace(LOCAL_ENDING, '');

/** This computer itself, or something on its own network: nothing that a page on the internet should send Chute to. */
export function isOwn(host: string): boolean {
  const h = plainHost(host);
  return isLocalHost(h) || h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '::' || /^(127|0|169\.254)\./.test(h);
}

/** Whether a name or address in a link or path belongs to the local network. */
export function isLocalHost(host: string): boolean {
  const h = plainHost(host);
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.startsWith('127.') || h === '::1' || h === 'wsl$') return false;
  if (isPrivate(h) || /^(fe80|f[cd][0-9a-f]{2}):/.test(h)) return true;
  if (/^[\d.]+$/.test(h) || h.includes(':')) return false;
  return !h.includes('.') || LOCAL_ENDING.test(h);
}
