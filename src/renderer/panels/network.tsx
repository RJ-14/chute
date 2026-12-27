import React, { useEffect, useState } from 'react';
import { callIt, deviceTarget, KIND_NAMES, NetworkDevice, NetworkState } from '../../shared/network';
import { answerWords, atLevel, PermissionAnswer } from '../../shared/permissions';
import { useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';
import { Sentence } from './Sentence';

type Store = ReturnType<typeof useChuteStore.getState>;
const seen = (at: number): string => {
  const d = new Date(at);
  if (Date.now() - at < 15 * 60_000) return 'just now';
  return d.toDateString() === new Date().toDateString() ? `today at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `on ${d.toLocaleDateString([], { day: 'numeric', month: 'long' })}`;
};

const Device: React.FC<{ device: NetworkDevice }> = ({ device: d }) => {
  const { askNetwork, openService, permissions, savePermission, settings } = useChuteStore();
  const [name, setName] = useState(d.given ?? '');
  useEffect(() => setName(d.given ?? ''), [d.id, d.given]);
  const target = deviceTarget(d.id);
  const rule = permissions.find((r) => r.kind === 'device' && r.target === target);
  const usual = { never: 'does not use', once: 'asks before using', ask: 'asks before using', yes: 'may use' }[atLevel(settings.level, 'open')];
  const words = (a: PermissionAnswer) => answerWords({ kind: 'device', target }, a);
  return (
    <div className="space-y-4">
      <Sentence
        parts={[
          'Chute ',
          {
            name: 'Permission', label: rule ? words(rule.answer) : usual, value: rule?.answer,
            choices: (['never', 'ask', 'yes'] as const).map((a) => ({ value: a, label: words(a), note: a === 'never' ? 'Also in God mode.' : undefined })),
            onChange: (answer) => void savePermission({ kind: 'device', target, name: callIt(d), answer: answer as PermissionAnswer }),
          },
          ' this device.',
        ]}
      />
      {d.services.length > 0 ? (
        <ul className="space-y-1 text-[15px]">
          {d.services.map((s, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              {s.port !== undefined && <span className="shrink-0 text-[13px] text-slate-400">port {s.port}</span>}
              {(s.url || s.path) && (
                <button type="button" className="btn-quiet shrink-0" aria-label={`Open ${s.name}`} onClick={() => void openService(d.id, i)}>
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-400">It does not say what it offers. “Look further” may find more.</p>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void askNetwork({ do: 'rename', id: d.id, name });
        }}
      >
        <input type="text" className="field min-w-0 flex-1" aria-label="What you call it" placeholder="Give it your own name" value={name} onChange={(e) => setName(e.target.value)} />
        {name.trim() !== (d.given ?? '') && (
          <button type="submit" className="btn">
            Save
          </button>
        )}
      </form>
      <div className="flex items-center justify-between gap-2 text-[13px] text-slate-400">
        <span>
          {[d.given && d.name, d.address, `seen ${seen(d.lastSeen)}`].filter(Boolean).join(', ')}
        </span>
        <button type="button" className="btn-quiet" onClick={() => void askNetwork({ do: 'forgetDevice', id: d.id })}>
          Forget it
        </button>
      </div>
    </div>
  );
};

const TurnOn: React.FC = () => {
  const { askNetwork } = useChuteStore();
  return (
    <div className="space-y-3">
      <p className="text-[15px]">Chute can find the printers, storage, media players and other devices on your network, so you can say “print this” or “put it on the NAS”.</p>
      <p className="text-[13px] leading-relaxed text-slate-400">It asks you about each network first. It listens to what devices say about themselves, signs in nowhere and never looks outside your own network. The list stays on this computer; a model hears of a device only when a task is about it.</p>
      <button type="button" className="btn-primary" onClick={() => void askNetwork({ do: 'on', on: true })}>
        Turn it on
      </button>
    </div>
  );
};

const Allow: React.FC<{ here: NonNullable<NetworkState['here']> }> = ({ here }) => {
  const { askNetwork } = useChuteStore();
  return (
    <div className="space-y-3">
      <p className="text-[15px]">May Chute look for devices on “{here.label}”?</p>
      <p className="text-[13px] text-slate-400">{here.isPublic ? 'Your system calls this a public network. Say yes only when it is yours.' : 'Say yes only when it is your own network, or when you may do this there.'}</p>
      <div className="flex gap-2">
        <button type="button" className="btn" onClick={() => void askNetwork({ do: 'allow', id: here.id, yes: true })}>
          Yes, here
        </button>
        <button type="button" className="btn-quiet" onClick={() => void askNetwork({ do: 'allow', id: here.id, yes: false })}>
          Not here
        </button>
      </div>
    </div>
  );
};

const Further: React.FC<{ state: NetworkState }> = ({ state }) => {
  const { askNetwork } = useChuteStore();
  return (
    <div className="space-y-3">
      <p className="text-[15px]">Chute tries every address in this network, and about 40 well-known ports on the devices that are there. It reads the name a service gives, and signs in nowhere.</p>
      <p className="text-[13px] text-slate-400">It takes a minute or two. {state.here?.isPublic ? 'This is a public network. Looking around in a network of somebody else may not be allowed.' : 'Do this only in a network where you may.'}</p>
      <button type="button" className="btn" disabled={state.busy === 'looking'} onClick={() => void askNetwork({ do: 'look' })}>
        {state.busy === 'looking' ? 'Looking around' : 'Start looking'}
      </button>
    </div>
  );
};

const Options: React.FC<{ state: NetworkState }> = ({ state }) => {
  const { askNetwork } = useChuteStore();
  return (
    <div className="space-y-3">
      <Sentence
        parts={[
          'When a new device appears, Chute ',
          { name: 'New devices', label: state.news ? 'says so' : 'only adds it', value: state.news ? 'yes' : 'no', choices: [{ value: 'yes', label: 'says so' }, { value: 'no', label: 'only adds it' }], onChange: (v) => void askNetwork({ do: 'news', on: v === 'yes' }) },
          '.',
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {state.here && (
          <button type="button" className="btn-quiet" onClick={() => void askNetwork({ do: 'forgetNetwork', id: state.here!.id })}>
            Forget this network
          </button>
        )}
        <button type="button" className="btn-quiet" onClick={() => void askNetwork({ do: 'on', on: false })}>
          Turn it off
        </button>
      </div>
    </div>
  );
};

const count = (n: number): string => (n === 1 ? '1 device' : `${n} devices`);
export const networkNote = (n: NetworkState): string => (!n.on ? 'Off' : n.here?.allowed ? count(n.here.devices.length) : n.here && n.here.allowed === undefined ? 'Waits for your answer' : 'Nothing here');

export function networkStops(s: Store): Stop[] {
  const n = s.network;
  if (!n.on) return [{ id: 'on', title: 'Find devices on your network', note: 'Off', body: <TurnOn /> }];
  const { here } = n;
  const earlier: Stop[] = n.earlier.map((e) => ({
    id: `net:${e.id}`, title: e.label, note: `Another network, ${count(e.devices)}`,
    body: (
      <button type="button" className="btn" onClick={() => void s.askNetwork({ do: 'forgetNetwork', id: e.id })}>
        Forget this network
      </button>
    ),
  }));
  const options: Stop = { id: 'options', title: 'Options', body: <Options state={n} /> };
  if (!here) return [{ id: 'none', title: n.problem ?? 'Looking which network this is', problem: Boolean(n.problem), note: n.busy ? 'One moment' : 'Try again', onOpen: () => void s.askNetwork({ do: 'listen' }) }, ...earlier, options];
  if (!here.allowed) return [{ id: 'allow', title: `May Chute look around on “${here.label}”?`, note: here.allowed === false ? 'You said no' : 'Waits for your answer', body: <Allow here={here} /> }, ...earlier, options];
  return [
    ...(n.problem ? [{ id: 'problem', title: n.problem, problem: true, note: 'Try again', onOpen: () => void s.askNetwork({ do: 'listen' }) }] : []),
    ...here.devices.map((d) => ({
      id: d.id, title: callIt(d), note: [KIND_NAMES[d.kind], d.services[0]?.name !== KIND_NAMES[d.kind] && d.services[0]?.name].filter(Boolean).join(', '),
      words: [d.name, d.address, KIND_NAMES[d.kind], ...d.services.map((x) => `${x.name} ${x.port ?? ''}`)].join(' '),
      body: <Device device={d} />,
    })),
    { id: 'further', title: 'Look further', note: n.busy === 'looking' ? 'Busy' : n.busy ? 'Listening' : 'Also finds quiet devices, web servers and databases', body: <Further state={n} /> },
    ...earlier,
    options,
  ];
}
