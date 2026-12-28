/** Who talks to Chute, and whose memory is whose. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { People } from '../src/main/people/people';
import { mayAnswer, nameOf, OWNER, SHARED, speechOf, UNKNOWN } from '../src/shared/people';
import { DEFAULT_SETTINGS } from '../src/main/db/store';

const setup = async (file: string | null = null) => {
  const store = new LocalStore(file);
  await store.init();
  return { store, people: new People(store) };
};
const said = (store: LocalStore, whose?: string) => store.listMemories(50, whose).map((m) => m.content).sort();

describe('people', () => {
  it('starts with only the owner, who cannot be removed', async () => {
    const { people } = await setup();
    expect(people.list()).toEqual([{ id: OWNER, name: '', createdAt: 0 }]);
    expect(() => people.remove(OWNER)).toThrow();
    people.save({ id: OWNER, name: 'Sam' });
    expect(people.asker()).toEqual({ id: OWNER, name: 'Sam', owner: true });
  });

  it('keeps names apart and brings back what makes no sense', async () => {
    const { people } = await setup();
    expect(() => people.save({ name: '  ' })).toThrow('needs a name');
    const anna = people.save({ name: ' Anna ', ttsRate: 9, language: 'nl-NL' }).at(-1)!;
    expect(anna).toMatchObject({ name: 'Anna', ttsRate: 2, language: 'nl-NL' });
    expect(() => people.save({ name: 'anna' })).toThrow('already');
    expect(people.save({ id: anna.id, language: undefined }).at(-1)).toMatchObject({ name: 'Anna', language: undefined });
    expect(() => people.save({ id: 'gone', name: 'X' })).toThrow('no longer there');
  });

  it('never takes somebody unknown for the owner', async () => {
    const { people } = await setup();
    const anna = people.save({ name: 'Anna' }).at(-1)!;
    expect(people.asker(anna.id)).toEqual({ id: anna.id, name: 'Anna', owner: false });
    people.remove(anna.id);
    for (const who of [anna.id, UNKNOWN, '', 'nobody']) expect(people.asker(who)).toMatchObject({ id: UNKNOWN, owner: false });
  });

  it('lets somebody be chosen by hand; a recognized voice still goes first', async () => {
    const { people } = await setup();
    const anna = people.save({ name: 'Anna' }).at(-1)!;
    people.choose(anna.id);
    expect([people.asker().id, people.asker(OWNER).id, people.state().byHand]).toEqual([anna.id, OWNER, anna.id]);
    people.remove(anna.id);
    expect([people.asker().id, people.state().byHand]).toEqual([OWNER, null]);
    people.choose('nobody');
    expect(people.state().byHand).toBeNull();
  });
});

describe('memories', () => {
  it('belong to somebody, or to everybody', async () => {
    const { store, people } = await setup();
    const anna = people.save({ name: 'Anna' }).at(-1)!.id;
    store.addMemory('Likes tea');
    const lamp = store.addMemory('The lamp is at 10.0.0.9');
    store.addMemory('Likes tea', 'fact', undefined, anna);
    store.addMemory('Has a dog', 'fact', undefined, anna);
    store.shareMemory(lamp.id, true);
    expect(said(store)).toEqual(['Likes tea', 'The lamp is at 10.0.0.9']);
    expect(said(store, anna)).toEqual(['Has a dog', 'Likes tea', 'The lamp is at 10.0.0.9']);
    expect(said(store, UNKNOWN)).toEqual(['The lamp is at 10.0.0.9']);
    expect(said(store, 'all')).toHaveLength(4);
    expect(store.listMemories(1, UNKNOWN)).toHaveLength(1);
    expect(() => store.addMemory('x', 'fact', undefined, UNKNOWN)).toThrow();
    // Already known to everybody.
    expect(store.addMemory('the lamp is at 10.0.0.9', 'fact', undefined, anna).of).toBe(SHARED);
    store.shareMemory(lamp.id, false);
    expect(said(store, UNKNOWN)).toEqual([]);
  });

  it('go when the person goes, with what was learned from their tasks', async () => {
    const { store, people } = await setup();
    const anna = people.save({ name: 'Anna' }).at(-1)!.id;
    store.addMemory('Has a dog', 'fact', undefined, anna);
    store.addMemory('Likes tea');
    store.setSettingValue('learned', [{ id: '1', by: anna }, { id: '2' }]);
    people.remove(anna);
    expect(said(store, 'all')).toEqual(['Likes tea']);
    expect(store.getSettingValue('learned', [])).toEqual([{ id: '2' }]);
  });

  it('of an older version are all the owner’s', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chute-people-')), 'chute.sqlite');
    const db = new (await initSqlJs()).Database();
    db.run('CREATE TABLE memories (id TEXT PRIMARY KEY, category TEXT NOT NULL, content TEXT NOT NULL, app_scope TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
    db.run('CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT NOT NULL, mode TEXT NOT NULL, provider TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
    db.run("INSERT INTO memories VALUES ('m', 'fact', 'Likes tea', NULL, 1, 1)");
    db.run("INSERT INTO sessions VALUES ('s', 'Open it', 'hybrid', 'x', 1, 1)");
    fs.writeFileSync(file, Buffer.from(db.export()));
    const { store } = await setup(file);
    expect(said(store)).toEqual(['Likes tea']);
    expect(said(store, UNKNOWN)).toEqual([]);
    expect(store.listSessions()[0].askedBy).toBeUndefined();
    store.createSession('Hello', 'hybrid', 'gemini-live', 'Anna');
    store.close();
    // Opening it again adds nothing twice.
    const again = await setup(file);
    expect(again.store.listSessions().map((s) => s.askedBy)).toEqual(['Anna', undefined]);
    again.store.close();
  });
});

describe('how Chute talks, and who may answer', () => {
  it('uses their own language and voice, else the owner’s', () => {
    const members = [{ id: OWNER, name: 'Sam', createdAt: 0 }, { id: 'a', name: 'Anna', language: 'nl-NL', ttsVoice: 'nl-NL-FennaNeural', createdAt: 0 }];
    expect(speechOf(DEFAULT_SETTINGS, members, 'a')).toEqual({ ttsProvider: 'edge-neural', ttsVoice: 'nl-NL-FennaNeural', ttsRate: 1.05, voiceLanguage: 'nl-NL' });
    for (const who of [undefined, OWNER, UNKNOWN]) expect(speechOf(DEFAULT_SETTINGS, members, who).ttsVoice).toBe(DEFAULT_SETTINGS.ttsVoice);
    expect([nameOf(members, OWNER), nameOf(members, 'a'), nameOf([], OWNER), nameOf(members, 'x')]).toEqual(['Sam', 'Anna', 'you', 'somebody Chute does not know']);
  });

  it.each([
    [{ leave: true as const }, undefined, true],
    [{ leave: true as const }, OWNER, true],
    [{ leave: true as const }, 'a', false],
    [{ leave: true as const }, UNKNOWN, false],
    [{ leave: true as const, by: 'a' }, OWNER, false],
    [{ leave: true as const, by: 'a' }, 'a', false],
    [{ leave: true as const, by: 'a' }, undefined, false],
    [{}, undefined, true],
    [{}, 'a', false],
    [{ by: 'a' }, 'a', true],
    [{ by: 'a' }, OWNER, true],
    [{ by: 'a' }, UNKNOWN, false],
  ])('%o answered by %s: %s', (question, speaker, may) => expect(mayAnswer(question, speaker)).toBe(may));
});
