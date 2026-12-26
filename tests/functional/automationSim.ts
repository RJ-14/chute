import { AutomationService } from '../../src/main/automation/service';
import { SignalSources } from '../../src/main/automation/signals';
import { AutomationState } from '../../src/shared/automation';
import { AgentQuestion, AppSettings, SessionStreamEvent } from '../../src/shared/types';
import { ModelReply, SimDesktop, SimWindow, startSim } from './simDesktop';

/** The whole of Chute without windows: a simulated desktop, a scripted model and a clock that is moved by hand. */
export async function startAutomations(opts: { windows?: SimWindow[]; plans?: ModelReply[]; settings?: Partial<AppSettings>; platform?: NodeJS.Platform; replies?: string[] } = {}) {
  const world = { now: new Date(2026, 11, 26, 14, 42).getTime(), input: 0, awake: false as boolean | undefined, locked: false, system: [] as string[], events: new Map<string, () => void>() };
  world.input = world.now - 60_000;
  const asked: AgentQuestion[] = [];
  const events: SessionStreamEvent[] = [];
  const replies = [...(opts.replies ?? [])];
  const desktop = new SimDesktop(opts.windows ?? [{ app: 'Notes', title: 'Notes', controls: [{ id: 'ax-0', role: 'Edit', name: 'Note', x: 100, y: 100 }] }]);
  let state: AutomationState = { automations: [], proposals: [], cards: [] };
  let service!: AutomationService;
  const s = await startSim({
    desktop,
    plans: opts.plans ?? [{ summary: 'Done', answer: 'ok', done: true, actions: [] }],
    settings: opts.settings,
    hooks: {
      automations: {
        propose: (raw, from) => service.proposeRaw(raw, from),
        power: (what, signal) => service.power(what, signal),
        allow: (id, name) => service.allow(id, name),
        remove: (id) => void service.remove(id),
        asking: (open) => service.asking(open),
        answersFor: (prompt) => service.answersFor(prompt),
      },
      onSessionEvent: (e) => {
        events.push(e);
        if (!e.pendingQuestion) return;
        asked.push(e.pendingQuestion);
        const { id } = e.pendingQuestion;
        const reply = replies.shift();
        if (reply !== undefined) setTimeout(() => s.orchestrator.answerQuestion(id, reply), 5);
      },
    },
  });
  const sources: Pick<SignalSources, 'idleSeconds' | 'awake' | 'apps' | 'online' | 'on' | 'battery'> = {
    idleSeconds: () => Math.floor((world.now - world.input) / 1000),
    awake: async () => world.awake,
    apps: async () => desktop.windows.map((w) => w.app),
    online: () => true,
    on: (event, fn) => (world.events.set(event, fn), () => {}),
    battery: () => () => {},
  };
  service = new AutomationService({
    store: s.store,
    now: () => new Date(world.now),
    platform: opts.platform ?? 'win32',
    sources,
    locked: () => world.locked,
    engine: s.orchestrator,
    driver: s.orchestrator.driver,
    runSystem: async (command, args) => void world.system.push([command, ...args].join(' ')),
    changed: (next) => {
      state = next;
    },
    attention: () => {},
  });
  await service.begin();
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    ...s, service, desktop, world, asked, events, replies,
    get state() {
      return state;
    },
    /** Time goes by, second by second, without anyone touching the computer. */
    async pass(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        world.now += 1000;
        await service.tick();
        if (i % 20 === 0) await settle();
      }
      await settle();
    },
    touch() {
      world.input = world.now;
    },
    /** Until the run that is under way has ended. */
    async idle() {
      for (let i = 0; i < 300 && (s.orchestrator.busy || service.working()); i++) await new Promise((r) => setTimeout(r, 10));
      await settle();
    },
    async say(prompt: string) {
      return s.orchestrator.runCommand({ prompt, mode: 'hybrid' });
    },
  };
}
