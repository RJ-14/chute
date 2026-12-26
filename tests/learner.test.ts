// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { Did, FinishedRun, Learner } from '../src/main/engine/learner';

let store: LocalStore;
const ask = vi.fn();
let learner: Learner;
const did = (text: string, ok = true, place = 'chrome'): Did => ({ text, ok, place });
const run = (o: Partial<FinishedRun> = {}): FinishedRun => ({
  prompt: 'Download the invoice from Example', sessionId: 's1', end: 'worked', answer: 'Downloaded.', ms: 90_000,
  done: [did('Open example.com'), did('Click “Help”'), did('Click “Invoices”', false), did('Click “Account”'), did('Click “Download”')], ...o,
});

beforeEach(async () => {
  store = new LocalStore(null);
  await store.init();
  ask.mockReset().mockResolvedValue({ worked: true, general: true, keep: [1, 4, 5] });
  learner = new Learner(store, ask);
});

describe('learning from a task that worked', () => {
  it('keeps only the steps that led to the result, and finds them for the same task', async () => {
    const said = await learner.finished(run());
    expect(learner.recall('download the invoice from example!')).toMatchObject({ same: true, steps: ['In chrome: Open example.com', 'Click “Account”', 'Click “Download”'] });
    expect(said).toBe('Chute learned how to do this. Next time it skips 2 of the 5 steps it tried.');
  });

  it('never keeps a step that failed or did not happen, whatever the model says', async () => {
    ask.mockResolvedValue({ worked: true, general: true, keep: [5, 3, 1, 99, 1, 'x'] });
    await learner.finished(run());
    expect(learner.list()[0].steps).toEqual(['In chrome: Open example.com', 'Click “Download”']);
  });

  it('learns nothing from what did not work, was stopped, or makes no sense later', async () => {
    for (const end of ['failed', 'unsure'] as const) await learner.finished(run({ end }));
    expect(ask).not.toHaveBeenCalled();
    ask.mockResolvedValueOnce({ worked: false, general: true, keep: [1] }).mockResolvedValueOnce({ worked: true, general: false, keep: [1] }).mockResolvedValueOnce({ worked: true, general: true, keep: [] });
    for (let i = 0; i < 3; i++) await learner.finished(run());
    expect(learner.list()).toEqual([]);
  });

  it('without a model it drops only what surely was no use, and does not guess after a correction', async () => {
    ask.mockResolvedValue(null);
    await learner.finished(run({ corrected: true }));
    await learner.finished(run({ answer: 'I could not find the invoice.' }));
    expect(learner.list()).toEqual([]);
    await learner.finished(run({ done: [did('Open a'), did('Open a'), did('Click “x”', false), did('Click “y”')] }));
    expect(learner.list()[0].steps).toEqual(['In chrome: Open a', 'Click “y”']);
  });

  it('does not ask the model about a task of one step, such as signing in', async () => {
    await learner.finished(run({ prompt: 'Sign in on this page', done: [did('Sign in')] }));
    expect(ask).not.toHaveBeenCalled();
    expect(learner.list()).toEqual([]);
  });

  it('switched off, it neither learns nor uses anything', async () => {
    await learner.finished(run());
    store.updateSettings({ learnTasks: false });
    expect(learner.recall(run().prompt)).toBeUndefined();
    await learner.finished(run({ prompt: 'Something else entirely here' }));
    expect(learner.list()).toHaveLength(1);
  });
});

describe('recognizing a task', () => {
  it('sees a similar one, and says it is not the same', async () => {
    await learner.finished(run({ prompt: 'Send a message to Anna in Slack' }));
    expect(learner.recall('Send Bob a message in Slack')).toMatchObject({ same: false, goal: 'Send a message to Anna in Slack' });
    for (const other of ['Play some music in Spotify', 'Slack', 'What is on my screen?', '']) expect(learner.recall(other), other).toBeUndefined();
  });

  it('prefers the one that is the same', async () => {
    await learner.finished(run({ prompt: 'Turn on dark mode in Windows' }));
    await learner.finished(run({ prompt: 'Turn off dark mode in Windows', sessionId: 's2' }));
    expect(learner.recall('turn on dark mode in windows')).toMatchObject({ same: true, goal: 'Turn on dark mode in Windows' });
  });
});

describe('getting better', () => {
  const known = () => learner.recall(run().prompt)!;
  it('counts, takes a shorter way, and says how much faster it was', async () => {
    await learner.finished(run());
    const said = await learner.finished(run({ sessionId: 's2', used: known(), ms: 20_000, done: [did('Open example.com/account'), did('Click “Download”')] }));
    expect(said).toBe('Chute did this the way it learned: 20 seconds, 1 minute 30 seconds the first time.');
    expect(learner.list()).toMatchObject([{ runs: 2, firstMs: 90_000, lastMs: 20_000, steps: ['In chrome: Open example.com/account', 'Click “Download”'] }]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('takes no credit when nothing had to be done, or when it was not clearly faster', async () => {
    await learner.finished(run({ ms: 1400 }));
    expect(await learner.finished(run({ used: known(), done: [], ms: 500 }))).toBeUndefined();
    expect(learner.list()).toMatchObject([{ runs: 1, lastMs: 1400 }]);
    expect(await learner.finished(run({ used: known(), done: [did('a')], ms: 900 }))).toBe('Chute did this the way it learned.');
  });

  it('learns the way anew when the page has changed', async () => {
    await learner.finished(run());
    ask.mockResolvedValue({ worked: true, general: true, keep: [1, 3, 4, 5] });
    await learner.finished(run({ sessionId: 's2', used: known(), done: ['a', 'b', 'c', 'd', 'e'].map((x) => did(x)) }));
    expect(learner.list()).toMatchObject([{ steps: ['In chrome: a', 'c', 'd', 'e'] }]);
  });

  it('a similar task that went the same way does not fill the list', async () => {
    await learner.finished(run());
    await learner.finished(run({ prompt: 'Download the invoice from Other', used: learner.recall('Download the invoice from Other'), done: [did('a'), did('b')] }));
    expect(learner.list()).toMatchObject([{ goal: run().prompt, runs: 2, steps: { length: 3 } }]);
  });

  it('forgets a way that failed twice in a row', async () => {
    await learner.finished(run());
    await learner.finished(run({ end: 'failed', used: known() }));
    await learner.finished(run({ end: 'unsure', used: known() }));
    expect(known()).toBeDefined();
    await learner.finished(run({ end: 'failed', used: known() }));
    expect(known()).toBeUndefined();
  });

  it('goes with the task it came from, and keeps a hundred', async () => {
    await learner.finished(run());
    learner.forgetSession('s1');
    expect(learner.list()).toEqual([]);
    for (let i = 0; i < 105; i++) await learner.finished(run({ prompt: `Alpha${i} beta${i} gamma${i}`, sessionId: `n${i}` }));
    expect(learner.list()).toHaveLength(100);
    expect(learner.recall('Alpha104 beta104 gamma104')).toBeDefined();
    expect(learner.recall('Alpha0 beta0 gamma0')).toBeUndefined();
  });
});
