import crypto from 'node:crypto';

export const EDGE_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
export const EDGE_CHROMIUM_FULL_VERSION = '143.0.3650.75';
export const EDGE_CHROMIUM_MAJOR_VERSION = '143';
export const EDGE_SEC_MS_GEC_VERSION = `2-${EDGE_CHROMIUM_FULL_VERSION}`;

const WIN_EPOCH = 11644473600;
const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_KB = [...SHA256_K.slice(0, 14), 0xc9dc06a7, ...SHA256_K.slice(15)];
const CS64_COEFFS: Array<[number, number]> = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];

const rotr = (x: number, n: number) => ((x >>> n) | (x << (32 - n))) >>> 0;
const rol16 = (x: number) => ((x << 16) | (x >>> 16)) >>> 0;
const s0 = (x: number) => (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) >>> 0;
const s1 = (x: number) => (rotr(x, 17) ^ rotr(x, 19) ^ (x >>> 10)) >>> 0;
const S0 = (x: number) => (rotr(x, 2) ^ rotr(x, 13) ^ rotr(x, 22)) >>> 0;
const S1 = (x: number) => (rotr(x, 6) ^ rotr(x, 11) ^ rotr(x, 25)) >>> 0;
const mul = (a: number, b: number) => Math.imul(a, b) >>> 0;

function expand(w: number[], start = 16): void {
  for (let i = start; i < 64; i++) {
    w[i] = (s1(w[i - 2]) + w[i - 7] + s0(w[i - 15]) + w[i - 16]) >>> 0;
  }
}

function rounds(st: number[], w: number[], first = 0): number[] {
  let [a, b, c, d, e, f, g, h] = st;
  const ks = first === 14 ? SHA256_KB : SHA256_K;
  for (let i = first; i < 64; i++) {
    const t1 = (h + S1(e) + (g ^ (e & (f ^ g))) + ks[i] + w[i]) >>> 0;
    const t2 = (S0(a) + ((a & b) | (c & (a | b)))) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function sha256Adjusted(data: Buffer): Buffer {
  const w = new Array<number>(14).fill(0);
  w.push((data[0] << 16) | (data[1] << 8) | data[2]);
  w.push(data.readUInt32BE(3));
  for (let i = 16; i < 30; i++) {
    let v = SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) v = (v + (i === 16 ? (s1(w[i - 2]) ^ 0x000b92c0) >>> 0 : s1(w[i - 2]))) >>> 0;
    if (i - 7 >= 14) v = (v + w[i - 7]) >>> 0;
    if (i - 15 >= 14) v = (v + (i === 29 ? (s0(w[i - 15]) ^ 0x059c0b80) >>> 0 : s0(w[i - 15]))) >>> 0;
    w.push(v >>> 0);
  }
  w.push((s1(w[28]) + w[23] + s0(w[15]) + w[14] + 0xc9dc06a7 - SHA256_K[14]) >>> 0);
  expand(w, 31);
  const wk = rounds(SHA256_STATE, w, 14);
  let st = SHA256_INITIAL.map((x, i) => (x + wk[i]) >>> 0);

  const len = 57 + data.length;
  const padLen = (((55 - len) % 64) + 64) % 64;
  const padded = Buffer.concat([data.subarray(7), Buffer.from([0x80]), Buffer.alloc(padLen), Buffer.alloc(8)]);
  padded.writeBigUInt64BE(BigInt(len * 8), padded.length - 8);

  for (let o = 0; o < padded.length; o += 64) {
    const bw: number[] = [];
    for (let j = 0; j < 16; j++) bw.push(padded.readUInt32BE(o + j * 4));
    expand(bw);
    const r = rounds(st, bw, 0);
    st = st.map((x, i) => (x + r[i]) >>> 0);
  }
  const out = Buffer.alloc(32);
  st.forEach((v, i) => out.writeUInt32BE(v, i * 4));
  return out;
}

function cs64Digest(data: Buffer, dig: Buffer): string {
  const ka = (dig.readUInt32LE(0) | 1) >>> 0;
  const kb = (dig.readUInt32LE(4) | 1) >>> 0;
  const fa = mul(ka, 0x82893933);
  const fb = mul(kb, 0x82893933);
  const terms = CS64_COEFFS.map(([c], i) => mul(c, i % 2 === 0 ? fa : fb));
  const offs = CS64_COEFFS.map(([, o]) => o);

  const buf = Buffer.concat([Buffer.from([0]), data]);
  const pad = Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4)]);
  const words: number[] = [];
  for (let i = 0; i < pad.length; i += 4) words.push(pad.readUInt32LE(i));
  if (words.length % 2) words.push(0);

  words.forEach((w, i) => {
    let t = mul(w, i % 2 === 0 ? ka : kb);
    let o = mul(rol16(w), i % 2 === 0 ? 0xef0569fb : 0xc31713db);
    if (i === 0) {
      t = (t + mul(0xf2f90b1a, fa)) >>> 0;
      o = (o + 0x0b1a0000) >>> 0;
    }
    terms.push(t);
    offs.push(o);
  });

  let sa = 0;
  let sl = 0;
  let st = 0;
  let ac = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = rol16((offs[i] + x) >>> 0);
    let q = mul(t, 0x76f50f34);
    sa = (sa + mul(rol16(q), 0xc3efea97) + q) >>> 0;
    t = rol16((offs[i + 1] + y) >>> 0);
    q = mul(t, 0x1881ce3c);
    sl = (mul(rol16(q), 0x35bd1ec9) + q) >>> 0;
    sa = (sa + sl) >>> 0;

    st = (mul(st, ka) + x) >>> 0;
    st = mul(rol16(st), 0xcf98b111);
    st = mul(rol16(st), 0x87085b9f);
    st = mul(rol16(st), 0x12ceb96d);
    st = mul(rol16(st), 0x257e1d83);
    ac = (ac + st) >>> 0;

    t = (mul(st, kb) + y) >>> 0;
    t = mul(rol16(t), 0xa27416f5);
    t = mul(rol16(t), 0xd38396ff);
    st = mul(rol16(mul(rol16(t), 0x7c932b89)), 0xbfa49f69);
    ac = (ac + st) >>> 0;
  }
  const b = Buffer.alloc(8);
  b.writeUInt32LE((sl ^ st) >>> 0, 0);
  b.writeUInt32LE((sa ^ ac) >>> 0, 4);
  return b.toString('hex').toUpperCase();
}

let clockSkewSeconds = 0;

export function adjustClockSkewFromDateHeader(dateHeader?: string): boolean {
  if (!dateHeader) return false;
  const serverMs = Date.parse(dateHeader);
  if (Number.isNaN(serverMs)) return false;
  const clientSec = Date.now() / 1000 + clockSkewSeconds;
  clockSkewSeconds += serverMs / 1000 - clientSec;
  return true;
}

export function generateSecMsGecV2(unixTimestampSeconds?: number): string {
  const base =
    typeof unixTimestampSeconds === 'number'
      ? unixTimestampSeconds
      : Date.now() / 1000 + clockSkewSeconds;
  let ticks = Math.floor(base) + WIN_EPOCH;
  ticks -= ticks % 300;
  const str = Buffer.from(`${BigInt(ticks) * 10000000n}${EDGE_TRUSTED_CLIENT_TOKEN}`, 'ascii');
  const dig = sha256Adjusted(str);
  return `${cs64Digest(str, dig)}-${dig.toString('hex').toUpperCase()}`;
}

export function generateMuid(): string {
  return crypto.randomBytes(16).toString('hex').toUpperCase();
}
