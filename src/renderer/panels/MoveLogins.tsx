import React, { useEffect, useState } from 'react';
import { ExportFormat, FileFormat, ImportAnswer, ImportDone, ImportPreview } from '../../shared/identity';
import { passwordProblem } from '../../shared/master';
import { useChuteStore } from '../store/useChuteStore';
import { Problem, SecretInput } from './VaultGate';
import { ask, backTo, useWork } from './vault';

const NAMES: Record<FileFormat, string> = {
  chute: 'Chute backup', 'bitwarden-json': 'Bitwarden', 'bitwarden-csv': 'Bitwarden (CSV)', 'keepass-xml': 'KeePass', cxf: 'FIDO exchange format', 'chrome-csv': 'Chrome, Edge or Brave',
  'firefox-csv': 'Firefox', 'apple-csv': 'Apple Passwords', 'lastpass-csv': 'LastPass', 'dashlane-csv': 'Dashlane', 'proton-csv': 'Proton Pass', '1password-csv': '1Password', '1pux': '1Password (1PUX)', 'other-csv': 'an unknown list',
};
const OUT: ExportFormat[] = ['chute', 'bitwarden-json', 'chrome-csv', 'apple-csv', '1password-csv', 'firefox-csv', 'lastpass-csv', 'dashlane-csv', 'proton-csv', 'keepass-xml', 'cxf'];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
type Found = Extract<ImportPreview, { needsPassword?: undefined }>;

const ANSWERS: Array<[ImportAnswer, string]> = [['mine', 'Keep mine'], ['theirs', 'Take the one from the file'], ['both', 'Keep both']];

const Preview: React.FC<{ found: Found; onDone: (d: ImportDone) => void; onCancel: () => void }> = ({ found, onDone, onCancel }) => {
  const [answers, setAnswers] = useState<Record<number, ImportAnswer>>({});
  const [archived, setArchived] = useState(false);
  const { busy, problem, run } = useWork();
  const open = found.different.filter((d) => !answers[d.index]).length;
  const nothing = found.fresh === 0 && found.different.length === 0 && !(archived && found.archived);
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[17px]">{`${plural(found.fresh, 'new item')}, ${found.same} you already have${found.different.length ? `, ${found.different.length} different` : ''}.`}</p>
        <p className="text-[13px] text-slate-400">{`${found.name}, read as ${NAMES[found.format]}.${found.experimental ? ' Experimental: not tried yet with a real export, so check a few logins afterwards.' : ''}`}</p>
        {found.passkeys > 0 && <p className="text-[13px] text-amber-300">{`${plural(found.passkeys, 'passkey')} cannot come along. Keep ${found.passkeys === 1 ? 'it' : 'them'} where ${found.passkeys === 1 ? 'it is' : 'they are'}.`}</p>}
      </div>
      {found.different.length > 0 && (
        <div className="space-y-3">
          {found.different.length > 1 && (
            <div className="flex flex-wrap items-center gap-1 text-[13px] text-slate-400">
              All of them:
              {ANSWERS.map(([a, label]) => (
                <button key={a} type="button" className="btn-quiet" onClick={() => setAnswers(Object.fromEntries(found.different.map((d) => [d.index, a])))}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {found.different.map((d) => (
            <div key={d.index} role="radiogroup" aria-label={d.title}>
              <p className="text-[15px]">
                {d.title}
                <span className="text-[13px] text-slate-400">{`${d.username ? `, ${d.username}` : ''}: another ${d.fields.join(' and ')}`}</span>
              </p>
              <div className="flex flex-wrap gap-1 pt-1">
                {ANSWERS.map(([a, label]) => (
                  <button key={a} type="button" role="radio" aria-checked={answers[d.index] === a} className="choice" onClick={() => setAnswers({ ...answers, [d.index]: a })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {found.archived > 0 && (
        <label className="flex items-center gap-3 text-[15px]">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
          {`Also ${plural(found.archived, 'item')} from the archive`}
        </label>
      )}
      {found.skippedCount > 0 && (
        <details className="text-[13px] text-slate-400">
          <summary className="cursor-pointer">{`${plural(found.skippedCount, 'part')} Chute cannot take`}</summary>
          <ul className="space-y-1 pt-2">
            {found.skipped.map((s, i) => (
              <li key={i}>{`${s.title}: ${s.why}`}</li>
            ))}
            {found.skippedCount > found.skipped.length && <li>{`And ${found.skippedCount - found.skipped.length} more.`}</li>}
          </ul>
        </details>
      )}
      <Problem>{problem}</Problem>
      <div className="flex items-center gap-1">
        <button type="button" className="btn-primary" disabled={busy || open > 0 || nothing} onClick={() => void run(async () => onDone(await ask({ do: 'importApply', answers, archived })))}>
          {busy ? 'One moment' : 'Bring them in'}
        </button>
        <button type="button" className="btn-quiet" onClick={onCancel}>
          {nothing ? 'Close' : 'Cancel'}
        </button>
        {open > 0 && <span className="text-[13px] text-slate-400">{`Choose for ${plural(open, 'more item')} first.`}</span>}
      </div>
    </div>
  );
};

const Export: React.FC<{ onDone: (text: string) => void; onCancel: () => void }> = ({ onDone, onCancel }) => {
  const [format, setFormat] = useState<ExportFormat>('chute');
  const [secret, setSecret] = useState('');
  const [password, setPassword] = useState('');
  const [losses, setLosses] = useState<string[]>([]);
  const { busy, problem, run } = useWork();
  useEffect(() => {
    let here = true;
    setLosses([]);
    void ask({ do: 'exportLosses', format }).then((l) => here && setLosses(l), () => undefined);
    return () => {
      here = false;
    };
  }, [format]);
  const backup = format === 'chute';
  const weak = password ? passwordProblem(password) : undefined;
  const readable = !backup && !(format === 'bitwarden-json' && password);
  return (
    <form
      className="max-w-xl space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (busy) return;
        void run(async () => {
          const done = await ask({ do: 'export', format, secret, password: password || undefined });
          if (!done) return;
          onDone(`Saved ${plural(done.count, 'item')} in ${done.name}.${losses.length ? ` Not in it: ${losses.join(', ')}.` : ''}${readable ? ' Anyone who gets this file can read your passwords, so delete it after use.' : ''}`);
        }).then((ok) => {
          if (ok) return;
          setSecret('');
          [...form.querySelectorAll<HTMLElement>('[data-secret]')].at(-1)?.focus();
        });
      }}
    >
      <label className="block space-y-1">
        <span className="text-[13px] text-slate-400">For</span>
        <select className="field w-full" value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
          {OUT.map((f) => (
            <option key={f} value={f}>
              {f === 'chute' ? 'Encrypted backup of Chute (best)' : NAMES[f]}
            </option>
          ))}
        </select>
      </label>
      {(backup || format === 'bitwarden-json') && (
        <SecretInput
          label={backup ? 'Password for this backup' : 'Password for this file (optional)'}
          value={password}
          onChange={setPassword}
          hint={weak ?? (backup ? 'You need it to open the backup. It may be your master password.' : 'With one, only Bitwarden and Chute can read the file.')}
        />
      )}
      {losses.length > 0 && <p className="text-[15px] text-amber-300">{`This format has no place for ${losses.join(', ')}. ${losses.length > 1 ? 'Those' : 'That'} will not be in the file; an encrypted backup has everything.`}</p>}
      {readable && <p className="text-[15px] text-amber-300">Anyone who gets this file can read all your passwords. Keep it out of cloud folders, and delete it after use.</p>}
      <SecretInput label="Master password of the vault" value={secret} onChange={setSecret} />
      <Problem>{problem}</Problem>
      <div className="flex gap-1">
        <button type="submit" className="btn-primary" disabled={!secret || (backup && !password) || Boolean(weak)}>
          {busy ? 'One moment' : 'Choose where to save it'}
        </button>
        <button type="button" className="btn-quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
};

/** In from another password manager, and out again: nobody is locked in. */
export const MoveLogins: React.FC = () => {
  const { refreshAccounts } = useChuteStore();
  const [step, setStep] = useState<'start' | 'export' | ImportPreview | ImportDone>('start');
  const [said, setSaid] = useState<string>();
  const [password, setPassword] = useState('');
  const { busy, problem, run } = useWork();
  // What was read and not used does not stay in the vault's memory.
  useEffect(() => () => void ask({ do: 'importCancel' }).catch(() => undefined), []);
  const restart = (text?: string) => {
    void ask({ do: 'importCancel' }).catch(() => undefined);
    setSaid(text);
    setStep('start');
  };
  const take = (preview: ImportPreview | null) => preview && setStep(preview);

  if (step === 'export') return <Export onDone={restart} onCancel={() => restart()} />;
  if (step !== 'start' && 'added' in step) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-[17px]">{`Done: ${step.added} added${step.changed ? `, ${step.changed} changed` : ''}.`}</p>
        {step.canDelete && <p className="text-[15px] text-slate-300">Anyone can read the file you brought in. Delete it? A copy may still be in a backup or a cloud folder.</p>}
        <Problem>{problem}</Problem>
        <div className="flex gap-1">
          {step.canDelete && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(() => ask({ do: 'importDelete' })).then((ok) => ok && restart('The file is deleted.'))}>
              Delete the file
            </button>
          )}
          <button type="button" className="btn-quiet" onClick={() => restart()}>
            {step.canDelete ? 'Keep it' : 'Close'}
          </button>
        </div>
      </div>
    );
  }
  if (step !== 'start' && step.needsPassword) {
    return (
      <form
        className="max-w-xl space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const given = password;
          setPassword('');
          void run(async () => take(await ask({ do: 'importPassword', password: given }))).then(backTo(e.currentTarget));
        }}
      >
        <p className="text-[17px]">{`${step.name} has a password.`}</p>
        <SecretInput label="Password of the file" value={password} onChange={setPassword} autoFocus hint="For a vault file of Chute: its master password or recovery code." />
        <Problem>{problem}</Problem>
        <div className="flex gap-1">
          <button type="submit" className="btn-primary" disabled={!password && !busy}>
            {busy ? 'Opening' : 'Open'}
          </button>
          <button type="button" className="btn-quiet" onClick={() => restart()}>
            Cancel
          </button>
        </div>
      </form>
    );
  }
  if (step !== 'start') {
    return (
      <Preview
        found={step}
        onCancel={() => restart()}
        onDone={(done) => {
          setStep(done);
          void refreshAccounts();
        }}
      />
    );
  }
  return (
    <div className="space-y-4">
      {said && <p role="status" className="text-[15px]">{said}</p>}
      <div className="space-y-1">
        <p className="text-[15px]">Export your logins in the other manager, then choose that file here. Chute first shows what it found.</p>
        <p className="text-[13px] text-slate-400">Chrome, Edge, Brave, Firefox, Apple Passwords, 1Password, Bitwarden, LastPass, Dashlane, Proton Pass, KeePass (XML), and backups of Chute.</p>
      </div>
      <Problem>{problem}</Problem>
      <div className="flex gap-1">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(async () => take(await ask({ do: 'importFile' })))}>
          Choose a file
        </button>
        <button type="button" className="btn-quiet" onClick={() => (setSaid(undefined), setStep('export'))}>
          Take my logins out
        </button>
      </div>
    </div>
  );
};
