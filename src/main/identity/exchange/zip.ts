import zlib from 'node:zlib';
import { Say } from '../say';

const BAD = 'This file is damaged. Export it again.';

/** One file out of a zip, and not more than `limit` bytes of it. */
export function unzipOne(zip: Buffer, name: string, limit: number): Buffer {
  // The table of contents is at the end, before a comment of at most 64 KB.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff) && end < 0; i--) if (zip.readUInt32LE(i) === 0x06054b50) end = i;
  if (end < 0) throw new Say(BAD);
  try {
    let at = zip.readUInt32LE(end + 16);
    for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
      if (zip.readUInt32LE(at) !== 0x02014b50) throw new Say(BAD);
      const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20);
      const [nameLength, extra, comment] = [28, 30, 32].map((o) => zip.readUInt16LE(at + o));
      const here = zip.toString('utf8', at + 46, at + 46 + nameLength);
      if (here === name) {
        const local = zip.readUInt32LE(at + 42);
        const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
        const body = zip.subarray(start, start + size);
        if (body.length !== size || (method !== 0 && method !== 8)) throw new Say(BAD);
        return method === 0 ? body : zlib.inflateRawSync(body, { maxOutputLength: limit });
      }
      at += 46 + nameLength + extra + comment;
    }
  } catch (err) {
    if (err instanceof Say) throw err;
    throw new Say((err as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? 'What is inside this file is too large.' : BAD);
  }
  throw new Say('Chute does not recognize what is in this file.');
}
