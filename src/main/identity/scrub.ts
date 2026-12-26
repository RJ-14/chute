export const DOTS = '••••';
/** The helpers cut the text of a control at 80 characters, so a longer password also counts by its beginning. */
const BEGINNING = 40;
/** Shorter than this, a password is also an ordinary part of words. */
const SHORT = 4;

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const html = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The ways one text can appear in an address, in JSON and in the source of a page. */
function forms(text: string): string[] {
  const url = encodeURIComponent(text);
  return [text, url, url.replace(/%20/g, '+'), new URLSearchParams([['', text]]).toString().slice(1), JSON.stringify(text).slice(1, -1), html(text), html(text).replace(/"/g, '&quot;').replace(/'/g, '&#39;')];
}

/** Remembers what was filled in, until the vault locks, and takes it out of text that leaves this computer. */
export class Scrubber {
  private patterns = new Map<string, RegExp>();

  remember(secret: string): void {
    if (!secret || this.patterns.has(secret)) return;
    const whole = secret.length < SHORT || /^\d{4,10}$/.test(secret);
    const parts = new Set(forms(secret));
    if (secret.length > BEGINNING) forms(secret.slice(0, BEGINNING)).forEach((f) => parts.add(f));
    // The longest first, or its beginning would leave the rest behind.
    const any = [...parts].sort((a, b) => b.length - a.length).map(escaped).join('|');
    if (whole) {
      // Pages show codes in groups: "123 456".
      const spaced = /^\d+$/.test(secret) ? `|${[...secret].join('[ \\-\\u00a0]?')}` : '';
      this.patterns.set(secret, new RegExp(`(?<![\\p{L}\\p{N}])(?:${any}${spaced})(?![\\p{L}\\p{N}])`, 'giu'));
    } else this.patterns.set(secret, new RegExp(any, 'gi'));
  }

  clean(text: string): string {
    let out = text;
    for (const pattern of this.patterns.values()) out = out.replace(pattern, DOTS);
    return out;
  }

  forget(): void {
    this.patterns.clear();
  }
}
