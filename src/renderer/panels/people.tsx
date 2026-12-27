import React, { useCallback, useEffect, useState } from 'react';
import { MailboxView, Person, PERSON_KEYS, PERSON_WORDS, PersonInput, PersonKey } from '../../shared/person';
import { Problem, SecretInput } from './VaultGate';
import { ask, useWork } from './vault';

/** What the vault has, kept only by the component that shows it. */
export function useVaultList<T>(load: () => Promise<T[]>): [T[] | undefined, () => Promise<void>] {
  const [list, setList] = useState<T[]>();
  // The function is new at each drawing, what it asks is not.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => load().then(setList, () => setList(undefined)), []);
  useEffect(() => void refresh(), [refresh]);
  return [list, refresh];
}
export const usePeople = () => useVaultList<Person>(() => ask({ do: 'people' }));

const COMPLETE: Partial<Record<PersonKey, string>> = { birthday: 'YYYY-MM-DD', phone: '+31612345678' };

export const PersonFields: React.FC<{ value: PersonInput; keys: readonly PersonKey[]; onChange: (p: PersonInput) => void; autoFocus?: boolean }> = ({ value, keys, onChange, autoFocus }) => (
  <div className="grid grid-cols-2 gap-3">
    {keys.map((k, i) => (
      <label key={k} className="block space-y-1">
        <span className="text-[13px] text-slate-400">{PERSON_WORDS[k]}</span>
        <input
          type="text" data-secret="" autoComplete="off" spellCheck={false} className="field w-full" autoFocus={autoFocus && i === 0}
          placeholder={COMPLETE[k]} value={value[k] ?? ''} onChange={(e) => onChange({ ...value, [k]: e.target.value })}
        />
      </label>
    ))}
  </div>
);

const PersonForm: React.FC<{ person?: Person; onDone: () => void; onCancel?: () => void }> = ({ person, onDone, onCancel }) => {
  const [value, setValue] = useState<PersonInput>(person ?? { label: '' });
  const { busy, problem, run } = useWork();
  return (
    <form
      className="max-w-xl space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const { id: _id, ...input } = value as Person;
          await ask({ do: 'savePerson', id: person?.id, person: input });
          onDone();
        });
      }}
    >
      <label className="block space-y-1">
        <span className="text-[13px] text-slate-400">Call it</span>
        <input type="text" autoFocus autoComplete="off" className="field w-full" placeholder="Personal, Work" value={value.label} onChange={(e) => setValue({ ...value, label: e.target.value })} />
      </label>
      <PersonFields value={value} keys={PERSON_KEYS} onChange={setValue} />
      <p className="text-[13px] text-slate-400">Fill in what you want. Chute shows what a site asks for before it gives anything, and never fills in payment details.</p>
      <Problem>{problem}</Problem>
      <div className="flex gap-1">
        <button type="submit" className="btn-primary" disabled={busy}>Save</button>
        {onCancel && <button type="button" className="btn-quiet" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
};

export const People: React.FC = () => {
  const [people, refresh] = usePeople();
  const [doing, setDoing] = useState<Person | 'new'>();
  const { busy, problem, run } = useWork();
  const done = () => (setDoing(undefined), void refresh());
  if (!people) return null;
  if (doing || people.length === 0) return <PersonForm person={typeof doing === 'object' ? doing : undefined} onDone={done} onCancel={people.length ? done : undefined} />;
  return (
    <div className="space-y-3">
      {people.map((p) => (
        <div key={p.id} className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[15px]">
            {p.label} <span className="text-[13px] text-slate-400">{[[p.given, p.family].filter(Boolean).join(' '), p.email].filter(Boolean).join(', ')}</span>
          </p>
          <button type="button" className="btn" aria-label={`Change ${p.label}`} onClick={() => setDoing(p)}>Change</button>
          <button type="button" className="btn-quiet" aria-label={`Remove ${p.label}`} disabled={busy} onClick={() => void run(() => ask({ do: 'removePerson', id: p.id })).then(refresh)}>Remove</button>
        </div>
      ))}
      <Problem>{problem}</Problem>
      <button type="button" className="btn" onClick={() => setDoing('new')}>Add another</button>
    </div>
  );
};

export const Mailboxes: React.FC = () => {
  const [boxes, refresh] = useVaultList<MailboxView>(() => ask({ do: 'mailboxes' }));
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [host, setHost] = useState('');
  const { busy, problem, run } = useWork();
  const needsHost = Boolean(host) || /mail server/.test(problem ?? '');
  return (
    <div className="max-w-xl space-y-3">
      {boxes?.map((b) => (
        <div key={b.id} className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[15px]">{b.address}</p>
          <button type="button" className="btn-quiet" aria-label={`Remove ${b.address}`} onClick={() => void run(() => ask({ do: 'removeMailbox', id: b.id })).then(refresh)}>Remove</button>
        </div>
      ))}
      <p className="text-[15px] text-slate-300">After a sign-up Chute looks here for the code or link of that site. It reads nothing at any other time, changes nothing, and shows no mail to a model.</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const given = password;
          if (!address.trim() || !given || busy) return;
          void run(() => ask({ do: 'addMailbox', address, password: given, host: host.trim() || undefined })).then((ok) => {
            if (!ok) return;
            setAddress('');
            setPassword('');
            setHost('');
            void refresh();
          });
        }}
      >
        <input type="text" aria-label="Email address" placeholder="Email address" autoComplete="off" spellCheck={false} className="field w-full" value={address} onChange={(e) => setAddress(e.target.value)} />
        <SecretInput label="App password" value={password} onChange={setPassword} hint="Gmail, iCloud and most others make one for you in the security settings of your account. Your normal password usually does not work." />
        {needsHost && <input type="text" aria-label="Mail server" placeholder="imap.example.com" autoComplete="off" spellCheck={false} className="field w-full" value={host} onChange={(e) => setHost(e.target.value)} />}
        <Problem>{problem}</Problem>
        <button type="submit" className="btn-primary" disabled={!address.trim() || !password}>{busy ? 'Trying it' : 'Connect'}</button>
      </form>
    </div>
  );
};
