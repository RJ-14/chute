// @vitest-environment node
/** Which words are meant for Chute, and the process that waits for them. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WakeService } from '../src/main/voice/wake';
import type { FromWake, ToWake } from '../src/main/voice/wakeProcess';
import { afterWake, isWireless, wakePhrase, WakePhrase, WakeState } from '../src/shared/wake';

const PHRASE: WakePhrase = { say: 'Hey Chute', names: ['chute', 'shoot', 'shute', 'shoots', 'sjoet', 'choot'], threshold: 0.5 };
const TWO: WakePhrase = { say: 'Hey LiveKit', names: ['livekit', 'live kit', 'life kit'], threshold: 0.5 };

describe('the waking words in a text', () => {
  it.each([
    ['Hey Chute, what is on my calendar?', 'What is on my calendar?'],
    ['hey shoot what is on my calendar', 'What is on my calendar'],
    ['Hey, Shoot. Open Safari.', 'Open Safari.'],
    ['Hé Sjoet, zet de tv uit', 'Zet de tv uit'],
    ['HeyChute, stop', 'Stop'],
    ['Chute, stop', 'Stop'],
    ['okay. Hey Chute, stop', 'Stop'],
    ['Hey Chute…', ''],
    ['Hey shoot. Hey shoot.', ''],
    ['Hey Chute, hey Chute, hey Chute, open Safari', 'Open Safari'],
    ['Hey Chute, chute is a word', 'Chute is a word'],
    ['Hey Chute, 5 minutes', '5 minutes'],
  ])('%s', (text, rest) => expect(afterWake(text, PHRASE)).toBe(rest));

  it.each(['', 'Shoot the photo', 'A chute is a slide', 'Hey you, open the door', 'I should go', 'They said hey to me and then hey shoot', 'What about hey Jude', 'Open Safari, hey, now, please, Chute'])('not in: %s', (text) => expect(afterWake(text, PHRASE)).toBeUndefined());

  it('a name can be two words', () => {
    expect(afterWake('Hey LiveKit, open Safari', TWO)).toBe('Open Safari');
    expect(afterWake('Hey live kit open Safari', TWO)).toBe('Open Safari');
    expect(afterWake('Hey life', TWO)).toBeUndefined();
  });

  it('knows a wireless headset by its name', () => {
    expect(['Sam’s AirPods Pro', 'Headset (WH-1000XM5 Hands-Free)', 'Jabra Evolve2 65', 'WF-1000XM4', 'Galaxy Buds'].every(isWireless)).toBe(true);
    expect(['MacBook Pro Microphone', 'Yeti Stereo Microphone', 'Built-in Audio'].some(isWireless)).toBe(false);
  });

  it('takes no phrase that is not complete', () => {
    expect(wakePhrase(PHRASE)).toEqual(PHRASE);
    expect(wakePhrase({ ...PHRASE, threshold: 7 })?.threshold).toBe(0.5);
    for (const bad of [null, {}, { say: 'x' }, { say: 'x', names: [] }, { say: 'x', names: [''] }, { say: '', names: ['x'] }]) expect(wakePhrase(bad)).toBeUndefined();
  });
});

describe('waiting for them', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-wake-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  function setup(o: { model?: boolean; locked?: boolean } = {}) {
    if (o.model !== false) {
      fs.writeFileSync(path.join(dir, 'model.onnx'), 'x');
      fs.writeFileSync(path.join(dir, 'phrase.json'), JSON.stringify(PHRASE));
    }
    const forks: Array<{ got: ToWake[]; say: (m: FromWake) => void; die: () => void; killed: boolean }> = [];
    const states: WakeState[] = [];
    let woke = 0;
    const service = new WakeService({
      dir, locked: o.locked ?? false, woke: () => woke++, changed: (s) => states.push(s),
      fork: () => {
        const on: Record<string, (m?: never) => void> = {};
        const me = { got: [] as ToWake[], say: (m: FromWake) => on.message?.(m as never), die: () => on.exit?.(), killed: false };
        forks.push(me);
        return { postMessage: (m) => me.got.push(m), on: (event: string, fn: never) => (on[event] = fn), kill: () => (me.killed = true) };
      },
    });
    return { service, forks, states, woke: () => woke };
  }

  it('without a model there is nothing to turn on', () => {
    const { service, forks } = setup({ model: false });
    expect(service.state()).toEqual({ away: false });
    expect(service.start()).toBe(false);
    expect(forks).toEqual([]);
  });

  it('hears, says so, and stops with everything it started', () => {
    const { service, forks, woke } = setup();
    service.hear(new Float32Array(800));
    expect(forks).toEqual([]);
    expect(service.start()).toBe(true);
    expect(forks[0].got).toEqual([{ do: 'load', file: path.join(dir, 'model.onnx'), threshold: 0.5 }]);
    service.hear(new Float32Array(800));
    for (const no of [new Float32Array(0), new Float32Array(99_999), 'x', null]) service.hear(no);
    expect(forks[0].got).toHaveLength(2);
    forks[0].say({ is: 'woke', score: 0.9 });
    expect(woke()).toBe(1);
    service.stop();
    expect(forks[0].killed).toBe(true);
    forks[0].say({ is: 'woke', score: 0.9 });
    expect(woke()).toBe(1);
  });

  it('closes when the computer is locked or sleeps, and waits for both to be over', () => {
    const { service, forks, states } = setup();
    service.start();
    service.away({ asleep: true });
    expect([forks[0].killed, states.at(-1)?.away, service.start()]).toEqual([true, true, false]);
    service.away({ locked: true });
    service.away({ asleep: false });
    expect(service.state().away).toBe(true);
    expect(states).toHaveLength(1);
    service.away({ locked: false });
    expect([states.at(-1)?.away, service.start()]).toEqual([false, true]);
  });

  it('a computer that is locked already when Chute starts', () => expect(setup({ locked: true }).service.state().away).toBe(true));

  it('gives up after falling over a few times, until the switch is used again', () => {
    const { service, forks, states } = setup();
    for (let i = 0; i < 3; i++) {
      expect(service.state().problem).toBeUndefined();
      service.start();
      forks.at(-1)!.die();
    }
    expect(states.at(-1)?.problem).toMatch(/does not start/);
    service.again();
    expect(service.state().problem).toBeUndefined();
    service.start();
    forks.at(-1)!.say({ is: 'failed', error: 'no' });
    expect(service.state().problem).toMatch(/does not start/);
  });
});
