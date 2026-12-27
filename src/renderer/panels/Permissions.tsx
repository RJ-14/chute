import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  answersFor, answerWords, DEVICES, FEATURES, GodMode, LEVELS, PermissionAnswer, PermissionInput, PermissionRule, permissionSentence, SavedLevel, targetName, toolFeature,
} from '../../shared/permissions';
import { useChuteStore } from '../store/useChuteStore';
import { Choice, Phrase, Sentence } from './Sentence';

export const godWords = (god: GodMode): string =>
  god.until === null ? 'until you turn it off' : `until ${new Date(god.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

const NOTES: Partial<Record<PermissionAnswer, string>> = { never: 'Also in God mode.', read: 'It changes nothing there.' };

/** Turned on by hand, after reading what it means. */
const GodPage: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { setGodMode } = useChuteStore();
  const start = (how: 'hour' | 'forever') => {
    void setGodMode(how);
    onDone();
  };
  return (
    <div role="group" aria-label="God mode" className="space-y-3 rounded-2xl bg-slate-800/60 p-4">
      <p className="text-[15px]">In God mode Chute asks nothing. It pays, sends, deletes and runs commands by itself.</p>
      <p className="text-[13px] leading-relaxed text-slate-400">
        A web page or a mail can try to give Chute orders, and then nobody asks you first. Your own “never” rules still count, automations and other programs keep the earlier level, and Esc stops everything.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => start('hour')}>
          Turn on for an hour
        </button>
        <button type="button" className="btn-quiet" onClick={() => start('forever')}>
          Until I turn it off or restart Chute
        </button>
        <button type="button" className="btn-quiet" autoFocus onClick={onDone}>
          Not now
        </button>
      </div>
    </div>
  );
};

const LevelChoices: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { settings, god, updateSettings } = useChuteStore();
  const [asking, setAsking] = useState(false);
  if (asking) return <GodPage onDone={onDone} />;
  const now = god ? 'god' : settings.level;
  return (
    <div role="radiogroup" aria-label="Level" className="flex flex-wrap gap-2">
      {LEVELS.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={l.id === now}
          tabIndex={l.id === now ? 0 : -1}
          className="choice max-w-64"
          onClick={() => {
            if (l.id === now) return onDone();
            if (l.id === 'god') return setAsking(true);
            void updateSettings({ level: l.id as SavedLevel });
            return onDone();
          }}
        >
          <span>{l.name}</span>
          <span className="text-[13px] leading-snug text-slate-400">{l.note}</span>
        </button>
      ))}
    </div>
  );
};

/** "It works at Sensible." */
export function useLevelPhrase(): Phrase {
  const { settings, god } = useChuteStore();
  const level = LEVELS.find((l) => l.id === (god ? 'god' : settings.level)) ?? LEVELS[1];
  return { name: 'Level', label: god ? `God mode, ${godWords(god)}` : level.name, body: (close) => <LevelChoices onDone={close} /> };
}

/** The rules for folders, files, features and devices, each as a sentence. */
export const PermissionList: React.FC = () => {
  const { permissions, savePermission, removePermission, loadPermissions } = useChuteStore();
  // A task may have added one with "Always".
  useEffect(() => void loadPermissions(), [loadPermissions]);
  return (
    <>
      {permissions.map((r) => (
        <Sentence
          key={r.id}
          parts={[
            'It ',
            { name: targetName(r), label: answerWords(r, r.answer), value: r.answer, choices: choices(r), onChange: (answer) => void savePermission({ kind: r.kind, target: r.target, name: r.name, answer: answer as PermissionAnswer }) },
            ` ${targetName(r)}.`,
          ]}
          after={
            r.id !== 'own-documents' && (
              <button type="button" className="ml-1 rounded-lg p-1 align-middle text-slate-400 hover:text-slate-50" aria-label={`Remove the permission for ${targetName(r)}`} title={r.kind === 'file' ? r.target : 'Remove this permission'} onClick={() => void removePermission(r.id)}>
                <X className="h-4 w-4" />
              </button>
            )
          }
        />
      ))}
    </>
  );
};

const choices = (r: Pick<PermissionRule, 'kind' | 'target'>): Choice[] => answersFor(r).map((answer) => ({ value: answer, label: answerWords(r, answer), note: NOTES[answer] }));

export type About = 'folder' | 'file' | 'feature' | 'device';

/** Asks for the folder, file, feature or device, and then what Chute may do with it. */
export const NewPermission: React.FC<{ about: About; dropped?: string; onDone: () => void }> = ({ about, dropped, onDone }) => {
  const { mcpServers, savePermission } = useChuteStore();
  const [target, setTarget] = useState(dropped ?? '');
  useEffect(() => setTarget(dropped ?? ''), [about, dropped]);
  const isPath = about === 'folder' || about === 'file';
  const kind = isPath ? 'file' : about;
  const options = about === 'device' ? DEVICES : [...FEATURES, ...mcpServers.map((s) => ({ id: toolFeature(s.config.id), name: `the tool ${s.config.name}` }))];
  const name = isPath ? undefined : options.find((o) => o.id === target)?.name;
  const rule: Omit<PermissionInput, 'answer'> = { kind, target, ...(target.startsWith('tool:') && name && { name }) };
  return (
    <div className="space-y-3">
      {isPath ? (
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" className="btn" onClick={() => void window.chute?.pickPath(about).then((p) => p && setTarget(p))}>
            {target ? 'Choose another' : `Choose a ${about}`}
          </button>
          <span className="min-w-0 truncate text-sm text-slate-400" title={target}>
            {target || 'You can also drop it here.'}
          </span>
        </div>
      ) : (
        <select aria-label={about === 'device' ? 'Device' : 'Feature'} className="field" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose one</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
      {target && (
        <div role="radiogroup" aria-label={`Permission for ${targetName(rule)}`} className="flex flex-wrap gap-2">
          {choices(rule).map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={false}
              className="choice max-w-64"
              onClick={() => {
                void savePermission({ ...rule, answer: c.value as PermissionAnswer });
                onDone();
              }}
            >
              <span>{permissionSentence({ ...rule, answer: c.value as PermissionAnswer, id: '', createdAt: 0 }).replace(/\.$/, '')}</span>
              {c.note && <span className="text-[13px] leading-snug text-slate-400">{c.note}</span>}
            </button>
          ))}
        </div>
      )}
      {isPath && <p className="text-[13px] text-slate-400">Chute keeps to this itself. A command in a terminal or a connected tool can still reach a folder, so those have their own permission.</p>}
    </div>
  );
};
