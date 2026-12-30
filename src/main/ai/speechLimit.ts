/**
 * How much a speech service still takes. A free key allows about twenty requests a minute, and the words that show
 * while somebody talks may not use up what is needed for the sentence itself.
 */
const MINUTE_MS = 60_000;
/** So many in a minute may be for live words together with everything else; the rest is for finished sentences. */
const FOR_LIVE = 10;
/** When it does not say how long to wait. */
const UNKNOWN_MS = 10_000;

export class SpeechLimit {
  private readonly sent = new Map<string, number[]>();
  private readonly full = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Ms to wait before this is worth asking; 0 when it can go. */
  wait(service: string, live: boolean): number {
    const now = this.now();
    const until = (this.full.get(service) ?? 0) - now;
    if (until > 0) return until;
    const lately = (this.sent.get(service) ?? []).filter((t) => now - t < MINUTE_MS);
    return live && lately.length >= FOR_LIVE ? lately[lately.length - FOR_LIVE] + MINUTE_MS - now : 0;
  }

  asked(service: string): void {
    const now = this.now();
    this.sent.set(service, [...(this.sent.get(service) ?? []).filter((t) => now - t < MINUTE_MS), now]);
  }

  /** It had enough. Gives back for how long. */
  refused(service: string, header: string | null | undefined, text: string): number {
    const ms = Math.min(24 * 60 * MINUTE_MS, waitIn(header, text) ?? UNKNOWN_MS);
    this.full.set(service, this.now() + ms);
    return ms;
  }
}

/** "7", "try again in 7.66s", "in 1m2.5s", "in 1h3m0s" */
export function waitIn(header: string | null | undefined, text: string): number | undefined {
  const seconds = Number(header);
  if (header && Number.isFinite(seconds) && seconds >= 0) return Math.max(250, Math.ceil(seconds * 1000));
  const m = /try again in\s+(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)(ms|s))?/i.exec(text);
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
  const last = Number(m[3] ?? 0) * (m[4]?.toLowerCase() === 'ms' ? 1 : 1000);
  return Math.max(250, Math.ceil(Number(m[1] ?? 0) * 60 * MINUTE_MS + Number(m[2] ?? 0) * MINUTE_MS + last));
}

/** "40 seconds", "12 minutes" */
export function inWords(ms: number): string {
  const [n, unit] = ms < 90_000 ? [Math.max(1, Math.ceil(ms / 1000)), 'second'] : ms < 90 * MINUTE_MS ? [Math.ceil(ms / MINUTE_MS), 'minute'] : [Math.ceil(ms / (60 * MINUTE_MS)), 'hour'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
