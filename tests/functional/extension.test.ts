// @vitest-environment node
/** The whole route: a signed extension, the gate, the real engine and a simulated desktop. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { loadExtension } from '../../src/main/extensions/loader';
import { ExtensionService } from '../../src/main/extensions/service';
import { DryRunDriver } from '../../src/main/os/dryrun';
import { Device, ExtensionEvent, ExtensionRequest } from '../../src/shared/extensions';
import { OWNER } from '../../src/shared/people';
import { signExtension } from '../extensionFixture';
import { SimDesktop, startSim } from './simDesktop';

let dir: string;
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-ext-'))));
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('a device is added, gives a task, answers, takes the mouse, drops out and is removed', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id: 'sample', name: 'Sample', version: '1.0.0', api: 1, connect: [], links: [] }));
  fs.writeFileSync(path.join(dir, 'index.html'), '');
  signExtension(dir, privateKey);

  const sent: string[] = [];
  const desktop = new SimDesktop([{
    app: 'Mail', title: 'New message',
    controls: [
      { id: 'ax-0', role: 'Edit', name: 'Message', x: 300, y: 100, width: 800, height: 400 },
      { id: 'ax-1', role: 'Button', name: 'Send', x: 20, y: 20, onClick: (d) => void sent.push(d.find('Message')?.value ?? '') },
      { id: 'ax-2', role: 'Edit', name: 'To', x: 20, y: 600, value: 'noor@x.nl' },
    ],
  }]);
  let service!: ExtensionService;
  const { orchestrator, store } = await startSim({
    desktop,
    plans: [{ summary: 'Sent', answer: 'It is sent.', done: true, actions: [{ type: 'click', elementId: 'ax-0' }, { type: 'type', text: 'Hi Noor' }, { type: 'click', elementId: 'ax-1' }] }],
    settings: { level: 'sensible', dryRun: false },
    hooks: { onSessionEvent: (e) => service.heard(e) },
  });
  const mouse = new DryRunDriver();
  const events: ExtensionEvent[] = [];
  let devices: Device[] = [];
  const bar: string[] = [];
  service = new ExtensionService({
    load: () => loadExtension(dir, publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')),
    createHost: (_ext, gate) => ({
      start: () => {}, stop: () => {}, openSettings: () => {},
      send: (e) => {
        events.push(e);
        if (e.type === 'pause' || e.type === 'closed') void gate.ask({ do: 'paused' });
      },
    }),
    bar: { show: async (d) => void bar.push(d), hide: () => void bar.push('-'), ask: async (_name, pictures) => pictures.join('') === '🍎🚲🌙', cancelAsk: () => {}, onDisconnect: () => {} },
    settings: { on: () => true, setOn: () => {}, devices: () => devices, saveDevices: (d) => void (devices = d) },
    changed: () => {},
    gate: {
      busy: () => orchestrator.busy,
      run: async (prompt, device) => {
        const res = await orchestrator.runCommand({ prompt, origin: { kind: 'extension', id: 'sample', device } });
        return { status: res.status === 'completed' ? 'idle' : res.status, answer: res.answerText, undoable: res.undoable };
      },
      note: (t) => orchestrator.queueSteering(t, false, OWNER),
      stop: () => void orchestrator.interrupt(),
      undo: () => orchestrator.undoLastRun(),
      answer: (id, a) => orchestrator.answerQuestion(id, a),
      perform: (a) => mouse.execute(a),
      pointer: (s) => mouse.pointer(s),
      screens: () => [{ id: '1', name: 'Main', width: 1000, height: 1000 }],
      toScreen: (_id, x, y) => ({ x: x * 1000, y: y * 1000 }),
      covered: () => false,
      ownKeys: () => false,
      previewOnly: () => store.getSettings().dryRun,
      transcribe: async () => '',
      scrub: async (t) => t,
      secrets: { keys: () => [], get: () => undefined, set: async () => {} },
      openLink: () => {},
    },
  });
  service.begin();
  const ask = async (r: ExtensionRequest) => {
    const reply = await service.gate!.ask(r);
    if (!reply.ok) throw new Error(reply.error);
    return reply.data;
  };
  const point = (phase: 'down' | 'move' | 'up', x: number) => ask({ do: 'input', input: { type: 'pointer', phase, x, y: 0.5 } });

  await ask({ do: 'addDevice', id: 'tablet-01', name: 'Tablet', pictures: ['🍎', '🚲', '🌙'] });
  await ask({ do: 'open', device: 'tablet-01' });
  expect(bar).toEqual(['Tablet']);

  await ask({ do: 'task', prompt: 'Say hi to Noor' });
  await expect.poll(() => events.find((e) => e.type === 'question')).toMatchObject({ kind: 'approval', draft: 'Hi Noor' });
  await expect(point('down', 0.1)).rejects.toThrow('Chute is working');
  const { id } = events.find((e) => e.type === 'question') as Extract<ExtensionEvent, { type: 'question' }>;
  expect(sent).toEqual([]);
  await ask({ do: 'answer', question: id, answer: 'yes' });
  await expect.poll(() => events.at(-1)).toMatchObject({ type: 'task', status: 'idle', answer: 'It is sent.' });
  expect(sent).toEqual(['Hi Noor']);
  expect(store.listSessions(1)[0].askedBy).toBe('Tablet');

  await point('down', 0.2);
  await point('move', 0.4);
  // Nothing more is heard from the device.
  await expect.poll(() => mouse.pointerSteps.at(-1), { timeout: 3000 }).toEqual({ phase: 'up', x: 400, y: 500 });
  expect(mouse.pointerSteps.map((s) => s.phase)).toEqual(['down', 'move', 'up']);

  service.removeDevice('tablet-01');
  expect([devices, events.at(-1), bar]).toEqual([[], { type: 'closed', why: 'removed' }, ['Tablet', '-']]);
  await expect(ask({ do: 'open', device: 'tablet-01' })).rejects.toThrow('does not know this device');
});
