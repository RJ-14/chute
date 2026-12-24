import React, { useState } from 'react';
import { SessionStatus } from '../../shared/types';
import { ChuteOrb, ORB_STYLES } from '../components/ChuteOrb';
import { useChuteStore } from '../store/useChuteStore';
import { Group, Tabs, Toggle } from './controls';

const STATES: Array<[SessionStatus, string]> = [
  ['idle', 'Ready'],
  ['listening', 'Listening'],
  ['thinking', 'Thinking'],
  ['acting', 'Working'],
  ['question', 'Asking'],
];

export const AppearancePanel: React.FC = () => {
  const { settings, updateSettings } = useChuteStore();
  const [preview, setPreview] = useState<SessionStatus>('idle');
  return (
    <div className="panel-stack">
      <Group title="Your orb">
        <div role="radiogroup" aria-label="Orb style" className="grid grid-cols-4 gap-2 py-3">
          {ORB_STYLES.map((o) => {
            const selected = settings.orbStyle === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={selected}
                title={o.tagline}
                onClick={() => void updateSettings({ orbStyle: o.id })}
                className={`flex flex-col items-center gap-1.5 rounded-xl px-1 py-3 text-[13px] ${
                  selected ? 'bg-slate-800 text-slate-50 ring-2 ring-sky-400' : 'text-slate-300 hover:bg-slate-900'
                }`}
              >
                <ChuteOrb status={preview} style={o.id} hasQuestion={preview === 'question'} isListeningVoice={preview === 'listening'} preview />
                {o.name}
              </button>
            );
          })}
        </div>
        <Tabs label="Preview the orb while" value={preview} options={STATES} onChange={setPreview} />
        <Toggle
          label="Shrink to the orb while working"
          hint="The bar comes back when Chute has a question or something goes wrong."
          checked={settings.autoOrbMode !== false}
          onChange={(autoOrbMode) => void updateSettings({ autoOrbMode })}
        />
        <Toggle
          label="Show answers on screen while Chute is an orb"
          checked={settings.liveCaptionsEnabled}
          onChange={(liveCaptionsEnabled) => void updateSettings({ liveCaptionsEnabled })}
        />
      </Group>
    </div>
  );
};
