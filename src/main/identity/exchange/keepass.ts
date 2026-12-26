import crypto from 'node:crypto';
import { ItemInput } from '../../../shared/identity';
import { Say } from '../say';
import { addressOf, collect, collected, Collected } from './common';

interface Tag {
  name: string;
  kids: Tag[];
  text: string;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? whole;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });

/** Just enough XML for one kind of file. Without document types there is nothing in it that can grow or fetch. */
function parse(xml: string): Tag {
  const root: Tag = { name: '', kids: [], text: '' };
  const open = [root];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)(?:\s[^<>]*?)?(\/?)>|([^<]+)|</g;
  for (const m of xml.matchAll(token)) {
    const here = open.at(-1)!;
    if (m[0] === '<') throw new Say('Chute cannot read this XML file.');
    if (m[1] !== undefined) here.text += m[1];
    else if (m[5] !== undefined) here.text += plain(m[5]);
    else if (m[3] && m[2]) {
      if (open.length < 2 || open.pop()!.name !== m[3]) throw new Say('This file is damaged. Export it again.');
    } else if (m[3]) {
      const tag: Tag = { name: m[3], kids: [], text: '' };
      here.kids.push(tag);
      if (!m[4]) open.push(tag);
      if (open.length > 200) throw new Say('Chute cannot read this XML file.');
    }
  }
  if (open.length !== 1) throw new Say('This file stops halfway. Export it again.');
  return root;
}

const kid = (t: Tag | undefined, name: string): Tag | undefined => t?.kids.find((k) => k.name === name);
const all = (t: Tag, name: string): Tag[] => t.kids.filter((k) => k.name === name);

/** KeePass 2.x and KeePassXC, "KeePass XML (2.x)". */
export function readKeePass(xml: string): Collected {
  if (/<!(DOCTYPE|ENTITY)/i.test(xml)) throw new Say('Chute cannot read this XML file.');
  const file = kid(parse(xml.replace(/^\uFEFF/, '')), 'KeePassFile');
  const top = kid(file, 'Root');
  if (!top) throw new Say('Chute does not recognize what is in this file.');
  const bin = kid(kid(file, 'Meta'), 'RecycleBinUUID')?.text.trim();
  const to = collected();
  const visit = (group: Tag) => {
    if (bin && kid(group, 'UUID')?.text.trim() === bin) return;
    for (const entry of all(group, 'Entry')) {
      const values = new Map(all(entry, 'String').map((s) => [kid(s, 'Key')?.text ?? '', kid(s, 'Value')?.text ?? '']));
      const take = (key: string) => {
        const v = values.get(key) ?? '';
        values.delete(key);
        return v;
      };
      const [title, username, password, url, notes] = ['Title', 'UserName', 'Password', 'URL', 'Notes'].map(take);
      const files = all(entry, 'Binary').map((b) => kid(b, 'Key')?.text || 'a file');
      if (files.length) to.skipped.push({ title: title || 'Without a name', why: `Chute does not keep attachments: ${files.join(', ')}.` });
      const code = take('otp') || take('TimeOtp-Secret-Base32');
      collect(to, { title, username, password, notes, code, addresses: [url, ...[...values.keys()].filter((k) => /^KP2A_URL/.test(k)).map(take)].filter(Boolean), extra: [...values] });
    }
    all(group, 'Group').forEach(visit);
  };
  all(top, 'Group').forEach(visit);
  return to;
}

const esc = (s: string): string =>
  // Control characters cannot be written in XML at all.
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"\r]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' })[c]!);

export function writeKeePass(items: ItemInput[]): string {
  const uuid = () => crypto.randomBytes(16).toString('base64');
  const now = new Date().toISOString().replace(/\.\d+Z/, 'Z');
  const entry = (i: ItemInput): string => {
    const [first, ...rest] = (i.sites ?? []).map(addressOf);
    const values: Array<[string, string | undefined]> = [
      ['Title', i.title], ['UserName', i.username ?? ''], ['Password', i.password ?? ''], ['URL', first ?? ''], ['Notes', i.notes ?? ''],
      ['otp', i.code && !/^otpauth:/i.test(i.code) ? `otpauth://totp/${encodeURIComponent(i.title)}?secret=${i.code.replace(/[\s-]+/g, '').toUpperCase()}` : i.code],
      ...rest.map((u, n): [string, string] => [`KP2A_URL_${n + 1}`, u]),
    ];
    const strings = values.flatMap(([k, v]) => (v === undefined ? [] : [`<String><Key>${esc(k)}</Key><Value${k === 'Password' || k === 'otp' ? ' ProtectInMemory="True"' : ''}>${esc(v)}</Value></String>`]));
    return `<Entry><UUID>${uuid()}</UUID><Times><CreationTime>${now}</CreationTime><LastModificationTime>${now}</LastModificationTime></Times>${strings.join('')}</Entry>`;
  };
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<KeePassFile><Meta><Generator>Chute</Generator><DatabaseName>Chute</DatabaseName></Meta><Root><Group><UUID>${uuid()}</UUID><Name>Chute</Name>${items.map(entry).join('\n')}</Group></Root></KeePassFile>\n`;
}
