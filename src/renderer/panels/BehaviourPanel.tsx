import React from 'react';
import { ExecutionModeId, ProviderId, VerbosityLevel } from '../../shared/types';
import { ModeSelector } from '../components/ModeSelector';
import { useChuteStore } from '../store/useChuteStore';
import { Group, Row, Toggle } from './controls';

const MODE_HINT: Record<ExecutionModeId, string> = {
  hybrid: 'The names of controls plus a picture of the screen. Best for most tasks.',
  'live-stream': 'Only a picture of the screen, for games, drawings and apps that hide their controls.',
  'fast-path': 'Only the names of controls. Fastest, and no picture of your screen is sent.',
};

export const BehaviourPanel: React.FC = () => {
  const { settings, metrics, providers, setMode, updateSettings } = useChuteStore();
  return (
    <div className="panel-stack">
      <Group title="Safety">
        <Toggle
          label="Let Chute click and type"
          hint="Off means preview only: Chute shows what it would do."
          checked={!settings.dryRun}
          onChange={(on) => void updateSettings({ dryRun: !on })}
        />
        <Toggle
          label="Ask before sending, paying or deleting"
          hint="You see the text first and can change it."
          checked={settings.confirmRisky !== false}
          onChange={(confirmRisky) => void updateSettings({ confirmRisky })}
        />
        <Toggle
          label="Block dangerous commands"
          hint="Never types commands that wipe files, and never logs you out."
          checked={settings.guardrailsEnabled}
          onChange={(guardrailsEnabled) => void updateSettings({ guardrailsEnabled })}
        />
      </Group>
      <Group title="How Chute looks at the screen">
        <div className="py-2.5">
          <ModeSelector activeMode={settings.activeMode} metrics={metrics} onSelect={(m) => void setMode(m)} />
          <p className="pt-2 text-[13px] leading-snug text-slate-400">{MODE_HINT[settings.activeMode]}</p>
        </div>
      </Group>
      <Group title="Finishing a task">
        <Toggle
          label="Check the result before saying it is done"
          checked={settings.verifierEnabled}
          onChange={(verifierEnabled) => void updateSettings({ verifierEnabled })}
        />
        {settings.verifierEnabled && (
          <Row label="Model that checks">
            <select
              aria-label="Verifier Model"
              className="field w-52"
              value={settings.verifierProvider}
              onChange={(e) => void updateSettings({ verifierProvider: e.target.value as ProviderId | 'auto' })}
            >
              <option value="auto">Automatic</option>
              {providers
                .filter((p) => p.id !== 'demo-instant')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name.replace(/\s*\(.*?\)/g, '')}
                  </option>
                ))}
            </select>
          </Row>
        )}
        <Row label="Most steps per task">
          <input
            type="number"
            min={2}
            max={20}
            className="field w-20 text-center"
            value={settings.maxAgentSteps}
            onChange={(e) => void updateSettings({ maxAgentSteps: Math.max(2, Math.min(20, Number(e.target.value) || 12)) })}
          />
        </Row>
        <Row label="Detail while working">
          <select
            aria-label="Verbosity Level"
            className="field w-52"
            value={settings.verbosity}
            onChange={(e) => void updateSettings({ verbosity: e.target.value as VerbosityLevel })}
          >
            <option value="minimal">Only the result</option>
            <option value="normal">Current step</option>
            <option value="detailed">Every action</option>
          </select>
        </Row>
      </Group>
    </div>
  );
};
