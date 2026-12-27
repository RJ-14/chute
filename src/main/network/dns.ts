/** The little of DNS that Bonjour needs. Everything that comes in is from a stranger: bounded, and never thrown at the caller. */
export interface Rec {
  name: string;
  type: number;
  data: { ptr?: string; host?: string; port?: number; address?: string; text?: Record<string, string> };
}
export const PTR = 12, TXT = 16, SRV = 33, A = 1;
const MOST_RECORDS = 200;

export function question(names: Array<[name: string, type: number]>): Buffer {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(names.length, 4);
  const parts = names.map(([name, type]) => {
    const labels = name.split(/(?<!\\)\./).map((l) => Buffer.from(l.replace(/\\\./g, '.'))).map((b) => b.subarray(0, 63));
    const tail = Buffer.alloc(5);
    tail.writeUInt16BE(type, 1);
    // The answer may come straight back here, instead of to everybody.
    tail.writeUInt16BE(0x8001, 3);
    return Buffer.concat([...labels.flatMap((l) => [Buffer.from([l.length]), l]), tail]);
  });
  return Buffer.concat([head, ...parts]);
}

function readName(b: Buffer, at: number): [name: string, next: number] {
  const labels: string[] = [];
  let next = -1;
  let jumps = 0;
  for (;;) {
    const n = b.readUInt8(at);
    if (n === 0) return [labels.join('.'), next < 0 ? at + 1 : next];
    if ((n & 0xc0) === 0xc0) {
      if (++jumps > 20) throw new Error('loop');
      if (next < 0) next = at + 2;
      at = b.readUInt16BE(at) & 0x3fff;
      continue;
    }
    if (n > 63 || at + 1 + n > b.length || labels.length > 30) throw new Error('bad name');
    labels.push(b.toString('utf8', at + 1, at + 1 + n).replace(/\./g, '\\.'));
    at += n + 1;
  }
}

/** The records of an answer; as many as could be read. */
export function records(b: Buffer): Rec[] {
  const out: Rec[] = [];
  try {
    if (b.length < 12 || !(b.readUInt8(2) & 0x80)) return out;
    let at = 12;
    for (let i = b.readUInt16BE(4); i > 0; i--) at = readName(b, at)[1] + 4;
    for (let left = Math.min(MOST_RECORDS, b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10)); left > 0; left--) {
      const [name, p] = readName(b, at);
      const type = b.readUInt16BE(p);
      const size = b.readUInt16BE(p + 8);
      const from = p + 10;
      const end = from + size;
      if (end > b.length) break;
      at = end;
      const data: Rec['data'] = {};
      if (type === PTR) data.ptr = readName(b, from)[0];
      else if (type === SRV) [data.port, data.host] = [b.readUInt16BE(from + 4), readName(b, from + 6)[0]];
      else if (type === A && size === 4) data.address = [...b.subarray(from, end)].join('.');
      else if (type === TXT) {
        data.text = {};
        for (let t = from; t < end; t += b.readUInt8(t) + 1) {
          const [, key, value] = b.toString('utf8', t + 1, Math.min(end, t + 1 + b.readUInt8(t))).match(/^([^=]{1,40})=([^]{0,200})/) ?? [];
          if (key) data.text[key.toLowerCase()] = value;
        }
      } else continue;
      out.push({ name, type, data });
    }
  } catch {
    // The rest cannot be read; what came before it can.
  }
  return out;
}
