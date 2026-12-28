// @vitest-environment node
/** Whose turn it is, when it ends, and what in it is from somebody else. */
import { describe, expect, it } from 'vitest';
import { UNKNOWN } from '../src/shared/people';
import { Piece } from '../src/shared/voice';
import { both, ListenTo, NOT, SURE, Turn, TurnEnd } from '../src/shared/voiceTurn';

type P = [spoken: number, scores?: Record<string, number>, gap?: number];
const ME = { me: 0.7, anna: 0.1 };
const ANNA = { me: 0.1, anna: 0.7 };
const TV = { me: 0.05, anna: 0.1 };
const VAGUE = { me: 0.37, anna: 0.1 };

/** Pieces one after the other, with a pause of half a second between them unless said otherwise. */
function turn(pieces: P[], o: { listenTo?: ListenTo; last?: { who: string; ago: number } } = {}) {
  const t = new Turn({ listenTo: ['me'], ...o });
  let at = 0;
  const made = pieces.map(([spoken, scores, gap = 500], n): Piece => {
    const from = at + gap;
    at = from + spoken;
    return { n, from, to: at, open: false, spoken, scores };
  });
  t.take({ at, pieces: made });
  return { t, made, end: t.end() };
}
const outcome = (pieces: P[], o?: Parameters<typeof turn>[1]) => {
  const { verdict, who } = turn(pieces, o).end;
  return [verdict, who];
};

describe('only me', () => {
  it.each<[string, P[], string[]]>([
    ['my voice', [[2000, ME]], ['mine', 'me']],
    ['just enough', [[2000, { me: SURE }]], ['mine', 'me']],
    ['just not enough', [[2000, { me: SURE - 0.01 }]], ['doubt', 'me']],
    ['hardly like me', [[2000, { me: NOT }]], ['doubt', 'me']],
    ['not like me', [[2000, { me: NOT - 0.01 }]], ['other', UNKNOWN]],
    ['a television', [[2000, TV], [2000, TV]], ['other', UNKNOWN]],
    ['Anna, whom Chute knows', [[2000, ANNA]], ['other', UNKNOWN]],
    ['Anna, who sounds a bit like me', [[2000, { me: 0.46, anna: 0.7 }]], ['other', UNKNOWN]],
    ['a short command that is mine', [[700, ME]], ['mine', 'me']],
    ['a short one that is not', [[700, TV]], ['doubt', 'me']],
    ['a word', [[300]], ['doubt', 'me']],
    ['a click', [[100]], ['none', UNKNOWN]],
    ['nothing', [], ['none', UNKNOWN]],
    ['Chute itself', [[2000, { me: 0.1, 'chute:Emma': 0.8 }]], ['other', UNKNOWN]],
    ['the end of my own sentence', [[2000, ME], [300, undefined, 0]], ['mine', 'me']],
  ])('%s', (_what, pieces, says) => expect(outcome(pieces)).toEqual(says));

  it('a word right after I was recognized is mine, unless it sounds different or it is long ago', () => {
    const last = { who: 'me', ago: 5000 };
    expect(outcome([[300]], { last })).toEqual(['mine', 'me']);
    expect(outcome([[800, VAGUE]], { last })).toEqual(['mine', 'me']);
    expect(outcome([[800, TV]], { last })[0]).toBe('doubt');
    expect(outcome([[2000, VAGUE]], { last })[0]).toBe('doubt');
    expect(outcome([[300]], { last: { who: 'me', ago: 20_001 } })[0]).toBe('doubt');
    expect(outcome([[300]], { last: { who: 'anna', ago: 5000 } })[0]).toBe('doubt');
    expect(outcome([[300]], { last: { who: UNKNOWN, ago: 5000 } })[0]).toBe('doubt');
  });
});

describe('with a television on', () => {
  it('cuts out what is before, after and between', () => {
    const { end, made } = turn([[2000, TV], [1500, ME], [2000, TV], [1800, ME], [2000, TV], [800, TV]]);
    expect([end.verdict, end.who]).toEqual(['mine', 'me']);
    expect(end.cut).toEqual([0, 2, 4, 5].map((i) => [made[i].from, made[i].to]));
  });

  it('finds the spot where the television goes over in me, also within one piece', () => {
    const t = new Turn({ listenTo: ['me'] });
    const part = (from: number, me: number) => ({ from, to: from + 1000, scores: { me } });
    t.take({
      at: 4000,
      pieces: [{ n: 0, from: 0, to: 2000, open: false, spoken: 2000, scores: { me: 0.2 } }, { n: 1, from: 2000, to: 4000, open: false, spoken: 2000, scores: ME }],
      parts: [part(0, 0.05), part(500, 0.1), part(1000, 0.35), part(1500, 0.6), part(2000, 0.7), part(2500, 0.2), part(3000, 0.7)],
    });
    // From one second on it may be me, and a single second that sounds a bit less like me stays.
    expect(t.end()).toMatchObject({ verdict: 'mine', cut: [[0, 1000]] });
  });

  it('keeps what is in doubt: my words are worth more than a clean text', () => {
    const { end } = turn([[1500, ME], [1500, VAGUE], [300]]);
    expect(end.cut).toEqual([]);
  });

  it('wants more before it believes it is me', () => {
    expect(outcome([[2000, TV], [2000, { me: 0.47 }]])).toEqual(['doubt', 'me']);
    expect(outcome([[2000, TV], [2000, { me: 0.5 }]])).toEqual(['mine', 'me']);
    expect(outcome([[2000, TV], [2000, { me: 0.44 }], [2000, { me: 0.43 }]])).toEqual(['mine', 'me']);
  });

  it('asks nothing about bits of it, but knows that one could be "stop"', () => {
    const { end } = turn([[2000, TV], [300], [700, TV]], { last: { who: 'me', ago: 1000 } });
    expect(end).toEqual({ verdict: 'other', who: UNKNOWN, cut: [], short: true });
    expect(turn([[2000, TV]]).end.short).toBe(false);
  });

  it('does not end in the middle of a sentence because its second half begins unlike me', () => {
    const t = new Turn({ listenTo: ['me'] });
    t.take({ at: 1500, pieces: [{ n: 0, from: 0, to: 1500, open: false, spoken: 1500, scores: ME }] });
    t.take({ at: 3100, pieces: [{ n: 1, from: 2400, to: 3100, open: true, spoken: 700, scores: { me: 0.22 } }] });
    expect(t.lastMine).toBe(3100);
  });

  it('is over when I stop, however long the television goes on', () => {
    const t = new Turn({ listenTo: ['me'] });
    const give = (at: number, p: Piece) => (t.take({ at, pieces: [p] }), t.lastMine);
    expect(t.lastMine).toBeUndefined();
    expect(give(1500, { n: 0, from: 0, to: 1500, open: true, spoken: 1500, scores: ME })).toBe(1500);
    // Not known yet, so it may be me.
    expect(give(2400, { n: 1, from: 2000, to: 2400, open: true, spoken: 400 })).toBe(2400);
    // Less than a second says too little: ending now could be in the middle of my sentence.
    expect(give(2800, { n: 1, from: 2000, to: 2800, open: true, spoken: 800, scores: TV })).toBe(2800);
    // It was not me.
    expect(give(3200, { n: 1, from: 2000, to: 3200, open: true, spoken: 1200, scores: TV })).toBe(1500);
    expect(give(4000, { n: 1, from: 2000, to: 4000, open: false, spoken: 2000, scores: TV })).toBe(1500);
    // It goes on without a pause, so this is still the same voice.
    expect(give(4600, { n: 2, from: 4000, to: 4600, open: true, spoken: 600 })).toBe(1500);
    expect(t.clearlyOther).toBe(false);
  });

  it('says early that nobody of ours is talking', () => {
    const t = new Turn({ listenTo: ['me'] });
    t.take({ at: 800, pieces: [{ n: 0, from: 0, to: 800, open: true, spoken: 800, scores: TV }] });
    expect([t.clearlyOther, t.maySend]).toEqual([false, false]);
    t.take({ at: 1300, pieces: [{ n: 0, from: 0, to: 1300, open: true, spoken: 1300, scores: TV }] });
    expect([t.clearlyOther, t.maySend]).toEqual([true, false]);
    t.take({ at: 3300, pieces: [{ n: 1, from: 2000, to: 3300, open: true, spoken: 1300, scores: ME }] });
    expect([t.clearlyOther, t.maySend, t.who, t.sureMs]).toEqual([false, true, 'me', 1300]);
  });
});

describe('more people', () => {
  it('chosen people: whoever said most', () => {
    expect(outcome([[900, ANNA], [2000, ME]], { listenTo: ['me', 'anna'] })).toEqual(['mine', 'me']);
    expect(outcome([[900, ME], [2000, ANNA]], { listenTo: ['me', 'anna'] })).toEqual(['mine', 'anna']);
    expect(outcome([[2000, TV]], { listenTo: ['me', 'anna'] })[0]).toBe('other');
  });

  it('everyone: somebody Chute knows, or nobody it knows, and never a question', () => {
    const all = { listenTo: 'everyone' as const };
    expect(outcome([[2000, ANNA]], all)).toEqual(['mine', 'anna']);
    expect(outcome([[2000, TV]], all)).toEqual(['mine', UNKNOWN]);
    expect(outcome([[300]], all)).toEqual(['mine', UNKNOWN]);
    expect(outcome([[300]], { ...all, last: { who: 'anna', ago: 1000 } })).toEqual(['mine', 'anna']);
    expect(outcome([[2000, TV]], { ...all, last: { who: 'me', ago: 1000 } })).toEqual(['mine', UNKNOWN]);
    expect(outcome([[2000, { me: 0.1, 'chute:Emma': 0.8 }]], all)[0]).toBe('other');
    const { t, end } = turn([[2000, TV], [2000, ME]], all);
    expect([t.maySend, end.cut, t.lastMine]).toEqual([true, [], 5000]);
  });
});

describe('a voice that was taken out of others', () => {
  const end = (verdict: TurnEnd['verdict'], who = 'me', cut: TurnEnd['cut'] = [[1, 2]]): TurnEnd => ({ verdict, who, cut, short: true });

  it('needs more to be believed: what leaks through a separator can sound like me', () => {
    const t = (score: number) => {
      const x = new Turn({ listenTo: ['me'], strict: true });
      x.take({ at: 2500, pieces: [{ n: 0, from: 0, to: 2000, open: false, spoken: 2000, scores: { me: score } }] });
      return x.end().verdict;
    };
    expect([t(0.51), t(0.47), t(0.33)]).toEqual(['mine', 'doubt', 'other']);
  });

  it.each<[TurnEnd['verdict'], TurnEnd['verdict'] | undefined, TurnEnd['verdict'], boolean]>([
    ['mine', undefined, 'mine', false], ['doubt', undefined, 'doubt', false], ['other', undefined, 'other', false],
    ['other', 'mine', 'mine', true], ['doubt', 'mine', 'mine', true], ['mine', 'mine', 'mine', true],
    ['mine', 'other', 'mine', false], ['mine', 'doubt', 'mine', false], ['mine', 'none', 'mine', false],
    ['doubt', 'doubt', 'doubt', true], ['other', 'doubt', 'doubt', true],
    ['doubt', 'other', 'other', false], ['doubt', 'none', 'other', false], ['other', 'none', 'other', false],
    ['none', 'mine', 'none', false],
  ])('the room says %s and the voice by itself %s: %s', (room, lone, verdict, used) => {
    const e = both(end(room), lone && end(lone, 'me', []));
    expect([e.verdict, e.lone]).toEqual([verdict, used]);
    // Nothing is cut from what has the others out of it already, or from what is not used.
    expect(e.cut).toEqual(used || lone && verdict === 'other' ? [] : [[1, 2]]);
    expect(e.short).toBe(true);
  });

  it('is asked for as soon as the turn is not only me', () => {
    const t = turn([[2000, ME]]).t;
    expect([t.unclear, t.likely]).toEqual([false, 'me']);
    for (const p of [TV, VAGUE, ANNA]) expect(turn([[2000, ME], [1300, p]]).t.unclear).toBe(true);
    expect(turn([[900, TV]]).t.unclear).toBe(false);
    expect(turn([[2000, TV]], { listenTo: 'everyone' }).t.unclear).toBe(false);
  });
});
