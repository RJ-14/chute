import { UNKNOWN } from './people';
import { isChute, Part, PAUSE_MS, Piece, Update } from './voice';

/** From here on it is that person. Measured on two seconds of speech: somebody else gets this far less than once in 400 times. */
export const SURE = 0.45;
/** Below this it is somebody else. */
export const NOT = 0.3;
/** With another voice in the same turn one piece has to say more, or two have to agree. */
const SURE_AMONG = 0.5;
const TWICE = 0.43;
/** And this little is then no reason to ask. */
const LIKE_AMONG = 0.36;
/** Within a piece that is the user's, one second has to be this unlike them: with a television underneath they sound less like themselves. */
const NOT_WITHIN = 0.18;
/** Shorter is not worth a cut. */
const CUT_MS = 400;
/** Less speech than this can be somebody the scores do not recognize. */
export const TELLING_MS = 1200;
/** A short command is from whoever was recognized this short ago. */
export const RECENT_MS = 20_000;
/** A click or a cough. */
const SPEECH_MS = 160;

export type ListenTo = 'everyone' | string[];
export interface TurnEnd {
  /** none: nobody said anything. */
  verdict: 'mine' | 'other' | 'doubt' | 'none';
  /** Whose words these are. In doubt: who it sounds like most. */
  who: string;
  /** Parts by somebody else, to leave out. */
  cut: Array<[from: number, to: number]>;
  /** It could still be somebody saying "stop": there are sounds too short to say whose they are. */
  short: boolean;
}

type Label = 'mine' | 'doubt' | 'unlike' | 'other' | 'short';

/** One turn of talking: whose it is, how long it goes on, and what in it is from somebody else. Only from pieces with scores. */
export class Turn {
  private pieces: Piece[] = [];
  private parts: Part[] = [];
  /** Up to where has been listened, in ms. */
  at = 0;

  /** `strict`: this is not the microphone itself but a voice taken out of it, and what leaks through can sound like the user. */
  constructor(private o: { listenTo: ListenTo; last?: { who: string; ago: number }; strict?: boolean }) {}

  take({ at, pieces, parts }: Update): void {
    this.at = Math.max(this.at, at);
    if (parts) this.parts.push(...parts);
    for (const p of pieces) this.pieces[p.n] = p;
  }

  /** What was said from this moment on, for a turn that starts later. */
  since(ms: number): Update {
    return { at: this.at, pieces: this.all.filter((p) => p.to > ms), parts: this.parts.filter((p) => p.from >= ms) };
  }

  /** How much what was said last sounds like this person. */
  latest(id: string): number | undefined {
    return this.all.filter((p) => p.scores && p.spoken >= TELLING_MS).at(-1)?.scores?.[id];
  }

  /** Somebody may be talking through the user, or instead of them. */
  get unclear(): boolean {
    return !this.everyone && this.all.some((p) => p.scores !== undefined && p.spoken >= TELLING_MS && this.label(p) !== 'mine');
  }
  /** Who of the people Chute listens to this sounds like most. */
  get likely(): string | undefined {
    const all = this.all.filter((p) => p.scores).map((p) => this.best(p)).sort((a, b) => b.score - a.score);
    return all[0]?.who;
  }

  /** Nothing in it but this one voice, beyond doubt. */
  get clean(): boolean {
    const who = this.sure()?.who;
    return who !== undefined && this.all.every((p) => {
      // A short bit without a score of its own, after a pause, can be anybody.
      if (!p.scores) return this.label(p) === 'mine';
      return this.best(p).who === who && this.label(p) === 'mine';
    });
  }

  /** When the first word of somebody Chute listens to began. */
  get first(): number | undefined {
    return this.all.find((p) => this.label(p) !== 'other')?.from;
  }
  /** Sounds that are too short to say whose they are. One of them may be "stop". */
  get bits(): Array<[from: number, to: number]> {
    return this.all.filter((p) => p.spoken < TELLING_MS && ['short', 'unlike'].includes(this.label(p))).map((p) => [Math.max(0, p.from - 100), p.to + 100]);
  }
  /** Up to where it is known who talks. */
  get known(): number {
    const open = this.all.at(-1);
    return open?.open && !open.scores ? open.from : this.at;
  }
  /** Every piece is over, with a pause behind it. */
  get settled(): boolean {
    const last = this.all.at(-1);
    return last !== undefined && !last.open && this.at - last.to > PAUSE_MS;
  }
  /** Somebody else is heard in it too. */
  get others(): boolean {
    return this.mixed;
  }

  private get everyone(): boolean {
    return this.o.listenTo === 'everyone';
  }
  private get all(): Piece[] {
    return this.pieces.filter(Boolean);
  }

  private listed(id: string): boolean {
    return !isChute(id) && (this.o.listenTo === 'everyone' || this.o.listenTo.includes(id));
  }

  /** The best of the people Chute listens to, and the best of all others it knows. */
  private best(p: Pick<Piece, 'scores'>): { who?: string; score: number; other: number } {
    const all = Object.entries(p.scores ?? {});
    const top = all.filter(([id]) => this.listed(id)).sort((a, b) => b[1] - a[1])[0];
    return { who: top?.[0], score: top?.[1] ?? -1, other: Math.max(-1, ...all.filter(([id]) => !this.listed(id)).map(([, s]) => s)) };
  }

  private label(p: Piece): Label {
    if (!p.scores) {
      // The end of something longer belongs to it.
      const before = this.pieces[p.n - 1];
      return before && p.from - before.to < PAUSE_MS ? this.label(before) : 'short';
    }
    const { score, other } = this.best(p);
    if (other >= SURE && other > score) return 'other';
    if (score >= SURE) return 'mine';
    if (this.everyone || score >= NOT) return 'doubt';
    return p.spoken >= TELLING_MS ? 'other' : 'unlike';
  }

  private get mixed(): boolean {
    return this.o.strict || this.all.some((p) => this.label(p) === 'other');
  }

  /** Who it is beyond doubt, with how much they said. */
  private sure(): { who: string; ms: number } | undefined {
    const said = new Map<string, { ms: number; twice: number; one: boolean }>();
    const { mixed } = this;
    for (const p of this.all) {
      const { who, score, other } = this.best(p);
      if (!who || other > score || score < TWICE) continue;
      const s = said.get(who) ?? { ms: 0, twice: 0, one: false };
      said.set(who, { ms: s.ms + p.spoken, twice: s.twice + 1, one: s.one || score >= (mixed ? SURE_AMONG : SURE) });
    }
    const [top] = [...said].filter(([, s]) => s.one || s.twice > 1).sort((a, b) => b[1].ms - a[1].ms);
    return top && { who: top[0], ms: top[1].ms };
  }

  get who(): string | undefined {
    return this.sure()?.who;
  }
  /** How much was said by somebody Chute listens to, beyond doubt. */
  get sureMs(): number {
    return this.sure()?.ms ?? 0;
  }
  get spoken(): number {
    return this.all.reduce((sum, p) => sum + p.spoken, 0);
  }

  /** Whether a speech engine on the internet may have it already. */
  get maySend(): boolean {
    return this.everyone || this.sure() !== undefined;
  }

  /** When somebody Chute listens to was heard last, as far as is known now. Undefined: not yet. */
  get lastMine(): number | undefined {
    const { mixed } = this;
    const last = this.all.filter((p) => {
      const l = this.label(p);
      // The first second can sound unlike anybody. Until it is sure, the user may be in the middle of a sentence.
      return l === 'mine' || l === 'doubt' || (l !== 'other' && (p.open || !mixed));
    }).at(-1);
    return last?.to;
  }

  /** Nobody Chute listens to has said a word yet, and somebody else has. */
  get clearlyOther(): boolean {
    return this.spoken >= TELLING_MS && this.end().verdict === 'other';
  }

  /** What only somebody else said. In doubt it stays: the user's words are worth more than a clean text. */
  private cuts(theirs: Piece[], ours: Piece[]): Array<[number, number]> {
    const strange = (p: Part) => {
      const { score, other } = this.best(p);
      const middle = (p.from + p.to) / 2;
      const within = ours.some((x) => x.scores && x.from <= middle && x.to >= middle);
      return score < (within ? NOT_WITHIN : NOT) || (other >= SURE && other > score);
    };
    const inside = (p: Piece) => this.parts.some((x) => x.from < p.to && x.to > p.from);
    // Where there was enough speech for a closer look, that decides; elsewhere the piece as a whole.
    const out = [...this.parts.filter(strange), ...theirs.filter((p) => !inside(p))].sort((a, b) => a.from - b.from);
    const keep = [...this.parts.filter((p) => !strange(p)), ...ours.filter((p) => !inside(p))];
    let cuts: Array<[number, number]> = [];
    for (const { from, to } of out) {
      const last = cuts.at(-1);
      if (last && from <= last[1]) last[1] = Math.max(last[1], to);
      else cuts.push([from, to]);
    }
    for (const k of keep) cuts = cuts.flatMap(([from, to]): Array<[number, number]> => (k.to <= from || k.from >= to ? [[from, to]] : [[from, k.from], [k.to, to]]));
    return cuts.filter(([from, to]) => to - from >= CUT_MS);
  }

  end(): TurnEnd {
    const all = this.all;
    const { mixed, spoken } = this;
    const label = new Map(all.map((p) => [p, this.label(p)]));
    const theirs = (p: Piece) => label.get(p) === 'other' || (mixed && label.get(p) === 'unlike');
    const left = all.filter((p) => !theirs(p));
    const end = (verdict: TurnEnd['verdict'], who: string): TurnEnd => ({ verdict, who, cut: mixed && (verdict === 'mine' || verdict === 'doubt') ? this.cuts(all.filter(theirs), left) : [], short: this.bits.length > 0 });
    if (spoken < SPEECH_MS) return end('none', UNKNOWN);

    const sure = this.sure();
    if (sure) return end('mine', sure.who);
    const { last } = this.o;
    const again = last && last.ago <= RECENT_MS && last.who !== UNKNOWN && this.listed(last.who) ? last.who : undefined;
    const fits = again !== undefined && left.length > 0 && left.every((p) => !p.scores || (p.scores[again] ?? -1) >= NOT);
    if (this.everyone) return left.length === 0 ? end('other', UNKNOWN) : end('mine', fits ? again : UNKNOWN);

    const like = left.map((p) => this.best(p)).filter((b) => b.score >= (mixed ? LIKE_AMONG : NOT)).sort((a, b) => b.score - a.score)[0];
    const ms = left.reduce((sum, p) => sum + p.spoken, 0);
    if (!mixed && ms < TELLING_MS && fits) return end('mine', again);
    // Bits between the words of a television, or enough speech that is like nobody.
    if (left.length === 0 || (!like && (mixed || ms >= TELLING_MS))) return end('other', UNKNOWN);
    return end('doubt', like?.who ?? again ?? (this.o.listenTo as string[])[0] ?? UNKNOWN);
  }
}

/**
 * One answer from the sound of the room and the voice that was taken out of it. Taking out proves nothing by itself, so
 * it only counts with a voice that is recognized in it. `lone`: use what was taken out.
 */
export function both(room: TurnEnd, lone?: TurnEnd): TurnEnd & { lone: boolean } {
  if (!lone || room.verdict === 'none') return { ...room, lone: false };
  if (lone.verdict === 'mine') return { ...lone, lone: true };
  // The room is beyond doubt; the separator may have lost it.
  if (room.verdict === 'mine') return { ...room, lone: false };
  if (lone.verdict === 'doubt') return { ...lone, short: room.short, lone: true };
  // Nothing of the user is left when everything else is taken away.
  return { ...room, verdict: 'other', cut: [], lone: false };
}
