import React from 'react';
import { Device, ExtensionInfo } from '../../shared/extensions';
import { useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';
import { Sentence } from './Sentence';
import { Sure } from './Sure';

type Store = ReturnType<typeof useChuteStore.getState>;

const used = (at?: number): string => {
  if (!at) return 'Not used yet';
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString() ? `Last used today at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `Last used on ${d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}`;
};

const DeviceRow: React.FC<{ device: Device; connected: boolean }> = ({ device, connected }) => {
  const ask = useChuteStore((s) => s.askExtension);
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px]">{device.name}</span>
        <span className="block text-[13px] text-slate-400">{connected ? 'Connected now' : used(device.lastUsedAt)}</span>
      </span>
      {connected && (
        <button type="button" className="btn" onClick={() => void ask({ do: 'disconnect' })}>
          Disconnect
        </button>
      )}
      <Sure button={`Remove ${device.name}`} question="It has to be added again before it can connect." onYes={() => void ask({ do: 'remove', id: device.id })} />
    </li>
  );
};

const Extension: React.FC<{ info: ExtensionInfo }> = ({ info }) => {
  const ask = useChuteStore((s) => s.askExtension);
  return (
    <div className="space-y-4">
      {info.problem && <p role="alert" className="text-[15px] text-amber-300">{info.problem}</p>}
      {info.version && (
        <Sentence
          parts={[
            `${info.name} `,
            {
              name: info.name, label: info.on ? 'is on' : 'is off', value: info.on ? 'yes' : 'no',
              choices: [{ value: 'yes', label: 'is on', note: 'Devices you add can give Chute tasks, see this screen, and use the mouse and keyboard. A bar shows when one is connected.' }, { value: 'no', label: 'is off', note: 'Nothing of it runs.' }],
              onChange: (v) => void ask({ do: 'on', on: v === 'yes' }),
            },
            '.',
          ]}
        />
      )}
      {info.on && info.settingsPage && (
        <button type="button" className="btn" onClick={() => void ask({ do: 'open' })}>
          Open {info.name}
        </button>
      )}
      {info.devices.length > 0 && (
        <section>
          <h3 className="pb-2 text-[13px] font-medium text-slate-400">Your devices</h3>
          <ul className="space-y-3">
            {info.devices.map((d) => (
              <DeviceRow key={d.id} device={d} connected={info.session === d.id} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export const extensionNote = (s: Pick<Store, 'extension'>): string | undefined => s.extension?.problem ? 'Not running' : s.extension?.session ? 'A device is connected' : s.extension?.on ? 'On' : 'Off';

export function extensionStops(s: Store): Stop[] {
  return s.extension ? [{ id: 'extension', title: s.extension.name, note: extensionNote(s), problem: Boolean(s.extension.problem), body: <Extension info={s.extension} /> }] : [];
}

/** For everybody, also without an extension. */
export const AwakeSetting: React.FC = () => {
  const { settings, updateSettings } = useChuteStore();
  return (
    <div className="space-y-3">
      <Sentence
        parts={[
          'While it is plugged in, this computer ',
          {
            name: 'While plugged in', label: settings.stayAwake ? 'keeps its screen on' : 'may switch the screen off', value: settings.stayAwake ? 'yes' : 'no',
            choices: [{ value: 'yes', label: 'keeps its screen on' }, { value: 'no', label: 'may switch the screen off' }],
            onChange: (v) => void updateSettings({ stayAwake: v === 'yes' }),
          },
          '.',
        ]}
      />
      <p className="text-sm text-slate-400">With its screen on it does not lock by itself, unless your system or workplace decides otherwise. Chute cannot work on a locked computer. Anyone near it can use it.</p>
    </div>
  );
};
