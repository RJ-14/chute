import React, { useEffect, useRef, useState } from 'react';
import { hostFrom, ItemInput, ItemKind, ItemView, Secrets } from '../../shared/identity';
import { useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';
import { NewMaster, Problem, RecoveryCode, SecretInput } from './VaultGate';
import { MoveLogins } from './MoveLogins';
import { Mailboxes, People } from './people';
import { ask, backTo, useSecret, useWork } from './vault';

type Store = ReturnType<typeof useChuteStore.getState>;

const date = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
const VIA = { google: 'Google', apple: 'Apple', microsoft: 'Microsoft' } as const;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Asks for the master password before something secret is shown or taken out. */
export const Confirm: React.FC<{ button: string; onDone: (secret: string) => Promise<unknown>; onCancel?: () => void }> = ({ button, onDone, onCancel }) => {
  const [secret, setSecret] = useState('');
  const { busy, problem, run } = useWork();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const given = secret;
        setSecret('');
        if (given && !busy) void run(() => onDone(given)).then(backTo(e.currentTarget));
      }}
    >
      <SecretInput label="Master password" value={secret} onChange={setSecret} autoFocus />
      <Problem>{problem}</Problem>
      <div className="flex gap-1">
        <button type="submit" className="btn-primary" disabled={!secret && !busy}>
          {busy ? 'One moment' : button}
        </button>
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
};

const Line: React.FC<{ name: string; children: React.ReactNode; action?: React.ReactNode }> = ({ name, children, action }) => (
  <div className="flex min-h-11 items-center gap-3 py-0.5">
    <dt className="w-28 shrink-0 text-[13px] text-slate-400">{name}</dt>
    <dd className="min-w-0 flex-1 break-words text-[15px]">{children}</dd>
    {action}
  </div>
);

const Copy: React.FC<{ id: string; field: 'username' | 'password' | 'code'; what: string }> = ({ id, field, what }) => {
  const [copied, setCopied] = useState(false);
  const { busy, problem, run } = useWork();
  const copy = async () => {
    if (!(await run(() => ask({ do: 'copy', id, field })))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };
  return (
    <button type="button" className="btn" disabled={busy} aria-label={`Copy ${what}`} title={problem ?? 'Chute clears it after 30 seconds. A clipboard manager may still keep it.'} onClick={() => void copy()}>
      {problem ? 'Did not work' : copied ? 'Copied for 30 seconds' : 'Copy'}
    </button>
  );
};

const Label: React.FC<{ text: string; children: React.ReactElement; note?: string }> = ({ text, children, note }) => (
  <label className="block space-y-1">
    <span className="text-[13px] text-slate-400">{text}</span>
    {children}
    {note && <span className="block text-[13px] text-slate-400">{note}</span>}
  </label>
);

/** Making a login or note, or changing one. Empty secrets mean: leave them as they are. */
export const ItemForm: React.FC<{ kind: ItemKind; item?: ItemView; secrets?: Secrets; onDone: (saved: ItemView) => void; onCancel?: () => void }> = ({ kind, item, secrets, onDone, onCancel }) => {
  const [title, setTitle] = useState(item?.title ?? '');
  const [username, setUsername] = useState(item?.username ?? '');
  const [password, setPassword] = useState('');
  const [sites, setSites] = useState((item?.sites ?? []).map((s) => s.host).join(', '));
  const [code, setCode] = useState('');
  // They hide after a while; whoever is still writing keeps the note.
  const [sawNote] = useState(Boolean(secrets));
  const [notes, setNotes] = useState(secrets?.notes ?? '');
  const { busy, problem, run, setProblem } = useWork();
  const { refreshAccounts } = useChuteStore();

  // Escape goes up, which would throw away what was written: once to say so, twice to do it.
  const now = JSON.stringify([title, username, password, sites, code, notes]);
  const [before] = useState(now);
  const warned = useRef(false);
  const changed = now !== before;
  useEffect(() => {
    warned.current = false;
    if (!changed) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || warned.current) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      warned.current = true;
      setProblem('This is not saved yet. Press Escape again to leave it.');
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // `now`: writing on after the warning means staying.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changed, now]);

  // Writing is using the vault, so it does not lock halfway.
  const told = useRef(0);
  useEffect(() => {
    if (!changed || Date.now() - told.current < 30_000) return;
    told.current = Date.now();
    void ask({ do: 'touch' }).catch(() => undefined);
  }, [changed, now]);

  const make = (what: 'characters' | 'words') =>
    void run(async () => {
      setPassword(await ask({ do: 'generate', kind: what }));
      void refreshAccounts();
    });
  const save = () => {
    const written = sites.split(/[\s,]+/).filter(Boolean);
    const bad = written.find((s) => !hostFrom(s));
    if (bad) return setProblem(`“${bad}” is not a website.`);
    const known = new Map((item?.sites ?? []).map((s) => [s.host, s]));
    const input: ItemInput = {
      kind,
      title: title.trim() || hostFrom(written[0] ?? '') || username.trim(),
      ...(kind === 'login' && { username, sites: written.map((s) => known.get(hostFrom(s)!) ?? { host: hostFrom(s)! }) }),
      ...(password && { password }),
      ...(code && { code }),
      ...((!item || sawNote || notes) && { notes }),
    };
    if (!input.title) return setProblem('Give it a name.');
    void run(async () => onDone(await (item ? ask({ do: 'change', id: item.id, patch: input }) : ask({ do: 'add', item: input }))));
  };
  const text = { type: 'text', autoComplete: 'off', spellCheck: false, className: 'field w-full' } as const;
  return (
    <form
      className="max-w-xl space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Label text="Name">
        <input {...text} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      </Label>
      {kind === 'login' && (
        <>
          <Label text="Website" note="More than one? Put a comma between them.">
            <input {...text} placeholder="example.com" value={sites} onChange={(e) => setSites(e.target.value)} />
          </Label>
          <Label text="Username or email">
            <input {...text} value={username} onChange={(e) => setUsername(e.target.value)} />
          </Label>
          <div className="space-y-1">
            <span className="text-[13px] text-slate-400">Password</span>
            <SecretInput label={item?.hasPassword ? 'New password (empty: keep the old one)' : 'Password'} value={password} onChange={setPassword} />
            <div className="flex gap-1">
              <button type="button" className="btn-quiet -ml-3" onClick={() => make('characters')}>
                Make a strong one
              </button>
              <button type="button" className="btn-quiet" onClick={() => make('words')}>
                One of words
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-[13px] text-slate-400">Key for one-time codes</span>
            <SecretInput label={item?.hasCode ? 'New key (empty: keep the old one)' : 'Only if the site gave you one'} value={code} onChange={setCode} />
          </div>
        </>
      )}
      {item?.hasNotes && !sawNote ? (
        <p className="text-[13px] text-slate-400">The note stays as it is. To change it, choose Show first.</p>
      ) : (
        <Label text="Note">
          <textarea className="field w-full" rows={kind === 'note' ? 6 : 2} spellCheck={false} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Label>
      )}
      <Problem>{problem}</Problem>
      <div className="flex gap-1">
        <button type="submit" className="btn-primary" disabled={busy}>
          Save
        </button>
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
};

/** One login or note. Its secrets are here only while they are shown. */
const Detail: React.FC<{ item: ItemView }> = ({ item }) => {
  const { attention, accounts, refreshAccounts, openAt } = useChuteStore();
  const [secrets, setSecrets] = useSecret<Secrets>();
  const [doing, setDoing] = useState<'look' | 'show' | 'edit'>('look');
  const { busy, problem, run } = useWork();
  const wrong = attention[item.id];
  const same = (wrong?.sameAs ?? []).flatMap((id) => accounts.find((a) => a.id === id)?.title ?? []);

  if (doing === 'edit') {
    return (
      <ItemForm
        kind={item.kind}
        item={item}
        secrets={secrets}
        onCancel={() => setDoing('look')}
        onDone={() => {
          setSecrets(undefined);
          setDoing('look');
          void refreshAccounts();
        }}
      />
    );
  }
  const remove = () =>
    void run(async () => {
      await ask({ do: 'remove', id: item.id });
      openAt('accounts', []);
      await refreshAccounts();
      useChuteStore.setState({
        notice: {
          text: `Removed ${item.title}.`,
          undo: () => {
            useChuteStore.setState({ notice: null });
            void ask({ do: 'putBack', id: item.id }).then(refreshAccounts, (err: Error) => useChuteStore.setState({ notice: { text: err.message } }));
          },
        },
      });
    });
  return (
    <div className="space-y-3">
      <dl>
        {item.username && (
          <Line name="Username" action={<Copy id={item.id} field="username" what="username" />}>
            {item.username}
          </Line>
        )}
        {item.hasPassword && (
          <Line name="Password" action={<Copy id={item.id} field="password" what="password" />}>
            {secrets?.password ? <span className="font-mono">{secrets.password}</span> : <span aria-label="Hidden">••••••••••</span>}
          </Line>
        )}
        {item.hasCode && (
          <Line name="One-time code" action={<Copy id={item.id} field="code" what="one-time code" />}>
            Made when you copy it
          </Line>
        )}
        {item.via && <Line name="Signs in with">{VIA[item.via]}</Line>}
        {item.sites.length > 0 && <Line name={item.sites.length > 1 ? 'Websites' : 'Website'}>{item.sites.map((s) => s.host).join(', ')}</Line>}
        {item.apps.length > 0 && <Line name="Apps">{item.apps.map((a) => a.name).join(', ')}</Line>}
        {[...item.sites.filter((s) => s.always).map((s) => ({ name: s.host, patch: { sites: item.sites.map((t) => (t.host === s.host ? { host: t.host } : t)) } })),
          ...item.apps.filter((a) => a.always).map((a) => ({ name: a.name, patch: { apps: item.apps.map((b) => (b === a ? { publisher: b.publisher, id: b.id, name: b.name } : b)) } }))].map(({ name, patch }) => (
          <Line key={name} name="Without asking">
            Chute signs in on{' '}
            <button type="button" className="phrase" aria-label={`Ask again on ${name}`} title="Ask again" disabled={busy} onClick={() => void run(async () => { await ask({ do: 'change', id: item.id, patch }); await refreshAccounts(); })}>
              {name}
            </button>
          </Line>
        ))}
        {item.hasNotes && <Line name="Note">{secrets?.notes ? <span className="whitespace-pre-wrap">{secrets.notes}</span> : <span aria-label="Hidden">••••••••••</span>}</Line>}
        {secrets?.history.map((h) => (
          <Line key={h.until} name={`Until ${date(h.until)}`}>
            <span className="font-mono text-slate-400">{h.password}</span>
          </Line>
        ))}
      </dl>
      {wrong && (
        <p className="text-[13px] text-amber-300">
          {[
            wrong.leaks && `This password was in known leaks ${plural(wrong.leaks, 'time')}. Change it.`,
            wrong.weak && 'This password is easy to guess.',
            same.length > 0 && `You also use it for ${same.slice(0, 3).join(', ')}${same.length > 3 ? ` and ${same.length - 3} more` : ''}.`,
          ].filter(Boolean).join(' ')}
        </p>
      )}
      <Problem>{problem}</Problem>
      {doing === 'show' ? (
        <Confirm
          button="Show"
          onCancel={() => setDoing('look')}
          onDone={async (secret) => {
            setSecrets(await ask({ do: 'reveal', id: item.id, secret }));
            setDoing('look');
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-1">
          {(item.hasPassword || item.hasNotes) && (
            <button type="button" className="btn" onClick={() => (secrets ? setSecrets(undefined) : setDoing('show'))}>
              {secrets ? 'Hide' : 'Show'}
            </button>
          )}
          <button type="button" className="btn-quiet" onClick={() => setDoing('edit')}>
            Change
          </button>
          <button type="button" className="btn-quiet" disabled={busy} onClick={remove}>
            Remove
          </button>
        </div>
      )}
      {item.unconfirmed && (
        <p className="text-[13px] text-amber-300">
          Chute made this during a sign-up, and does not know whether the account is there.{' '}
          <button type="button" className="phrase" disabled={busy} onClick={() => void run(async () => { await ask({ do: 'change', id: item.id, patch: { unconfirmed: undefined } }); await refreshAccounts(); })}>
            It works
          </button>
        </p>
      )}
      <p className="text-[13px] text-slate-400">{`Changed on ${date(item.changedAt)}.`}</p>
    </div>
  );
};

const Add: React.FC<{ kind: ItemKind }> = ({ kind }) => {
  const { refreshAccounts, openAt } = useChuteStore();
  return (
    <ItemForm
      kind={kind}
      onDone={(saved) => {
        void refreshAccounts().then(() => openAt('accounts', [kind === 'note' ? 'notes' : 'logins', saved.id]));
      }}
    />
  );
};

const Attention: React.FC = () => {
  const { attention, accounts, openAt } = useChuteStore();
  const { busy, problem, run } = useWork();
  const [checked, setChecked] = useState(false);
  const wrong = accounts.filter((a) => attention[a.id]);
  const why = (id: string) => {
    const w = attention[id];
    const text = [w.leaks && 'leaked', w.weak && 'easy to guess', w.sameAs.length > 0 && 'used more than once'].filter(Boolean).join(', ');
    return text[0].toUpperCase() + text.slice(1);
  };
  return (
    <div className="space-y-3">
      {wrong.length === 0 && <p className="text-[15px]">{checked ? 'No password was found in known leaks.' : 'Nothing here needs you.'}</p>}
      <div>
        {wrong.map((a) => (
          <button key={a.id} type="button" className="stop" data-stop={`attention-${a.id}`} onClick={() => openAt('accounts', ['logins', a.id])}>
            <span className="min-w-0 flex-1">
              <span className="stop-title block truncate text-[15px]">{a.title}</span>
              <span className="block truncate text-[13px] text-amber-300">{why(a.id)}</span>
            </span>
          </button>
        ))}
      </div>
      <Problem>{problem}</Problem>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            useChuteStore.setState({ attention: await ask({ do: 'leaks' }) });
            setChecked(true);
          })
        }
      >
        {busy ? 'Checking' : 'Check for leaks'}
      </button>
      <p className="text-[13px] text-slate-400">This asks Have I Been Pwned. It gets five characters of a fingerprint of each password, which fit hundreds of other passwords too, and no names or websites.</p>
    </div>
  );
};

const LOCK_AFTER = [5, 10, 30, 60];

const Vault: React.FC = () => {
  const { settings, updateSettings, setVaultStep } = useChuteStore();
  const [doing, setDoing] = useState<'look' | 'master'>('look');
  const [old, setOld] = useState('');
  const [code, setCode] = useState<string>();
  const { busy, problem, run } = useWork();
  if (code) {
    return (
      <RecoveryCode
        code={code}
        onKept={() => {
          void updateSettings({ vaultCodeKept: true });
          setCode(undefined);
          setVaultStep(false);
          setDoing('look');
        }}
      />
    );
  }
  if (doing === 'master') {
    return (
      <div className="max-w-xl space-y-3">
        <p className="text-[13px] text-slate-400">You also get a new recovery code. The old password and the old code stop working.</p>
        <NewMaster
          button="Change it"
          busy={busy}
          problem={problem}
          onDone={(next) =>
            void run(async () => {
              // Before, not after: from that moment on the old code is worth nothing.
              const kept = settings.vaultCodeKept;
              await updateSettings({ vaultCodeKept: false });
              try {
                setCode(await ask({ do: 'setMaster', secret: old, next }));
              } catch (err) {
                await updateSettings({ vaultCodeKept: kept });
                throw err;
              }
              setOld('');
            })
          }
        >
          <SecretInput label="Master password or recovery code you have now" value={old} onChange={setOld} autoFocus />
        </NewMaster>
        <button type="button" className="btn-quiet -ml-3" onClick={() => setDoing('look')}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {!settings.vaultCodeKept && <p className="text-[15px] text-amber-300">You did not finish keeping your recovery code. Change the master password to get a new code; it may be the same password.</p>}
      <div role="radiogroup" aria-label="Lock after" className="flex flex-wrap items-center gap-2">
        <span className="text-[15px]">Lock after</span>
        {LOCK_AFTER.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={settings.vaultLockMinutes === m} className="choice" onClick={() => void updateSettings({ vaultLockMinutes: m })}>
            {m === 60 ? 'an hour' : `${m} minutes`}
          </button>
        ))}
      </div>
      <p className="text-[13px] text-slate-400">Of not using it. It also locks when the screen locks, the computer sleeps or Chute quits.</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn" onClick={() => void run(() => ask({ do: 'lock' }))}>
          Lock now
        </button>
        <button type="button" className="btn-quiet" onClick={() => setDoing('master')}>
          Change the master password
        </button>
      </div>
      <Problem>{problem}</Problem>
      <p className="text-[13px] text-slate-400">The vault is a preview: no outside expert has checked it yet.</p>
    </div>
  );
};

const Restored: React.FC<{ at: number }> = ({ at }) => {
  const { updateSettings, openAt } = useChuteStore();
  return (
    <div className="space-y-3">
      <p className="text-[15px]">{`The newest file of the vault was damaged, so Chute opened the copy of ${new Date(at).toLocaleString()}. What you added or changed after that may be missing.`}</p>
      <p className="text-[13px] text-slate-400">The damaged file is kept next to the vault.</p>
      <button
        type="button"
        className="btn"
        onClick={() => {
          openAt('accounts', []);
          void updateSettings({ vaultRestoredFrom: null });
        }}
      >
        I have checked
      </button>
    </div>
  );
};

/** Passwords that may already be on a website while the login was never saved. */
const MadeLately: React.FC = () => {
  const { made } = useChuteStore();
  const [copied, setCopied] = useState<string>();
  const { problem, run } = useWork();
  return (
    <div className="space-y-2">
      <p className="text-[15px]">Chute made these, and they are in no login yet. It keeps the last ten for a month.</p>
      <Problem>{problem}</Problem>
      <dl>
        {made.map((m) => (
          <Line
            key={m.id}
            name={new Date(m.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            action={
              <button type="button" className="btn" aria-label={`Copy the password of ${new Date(m.at).toLocaleString()}`} onClick={() => void run(() => ask({ do: 'copyMade', id: m.id })).then((ok) => ok && setCopied(m.id))}>
                {copied === m.id ? 'Copied for 30 seconds' : 'Copy'}
              </button>
            }
          >
            <span aria-label="Hidden">••••••••••</span>
          </Line>
        ))}
      </dl>
    </div>
  );
};

const itemStop = (s: Store) => (i: ItemView): Stop => ({
  id: i.id,
  title: i.title,
  note: i.unconfirmed ? 'Not confirmed yet' : (i.username ?? i.sites[0]?.host),
  words: [i.username, ...i.sites.map((x) => x.host)].filter(Boolean).join(' '),
  problem: Boolean(s.attention[i.id]?.leaks),
  body: <Detail key={i.id} item={i} />,
});

export function accountStops(s: Store): Stop[] {
  const sorted = [...s.accounts].sort((a, b) => a.title.localeCompare(b.title));
  const logins = sorted.filter((a) => a.kind === 'login');
  const notes = sorted.filter((a) => a.kind === 'note');
  const wrong = Object.keys(s.attention).length;
  const trouble = !s.settings.vaultCodeKept;
  const older = s.settings.vaultRestoredFrom;
  return [
    ...(older ? [{ id: 'restored', title: 'An older copy was opened', note: `From ${new Date(older).toLocaleString()}`, problem: true, body: <Restored at={older} /> }] : []),
    ...(logins.length ? [{ id: 'logins', title: 'Logins', note: plural(logins.length, 'login'), items: logins.map(itemStop(s)) }] : []),
    ...(notes.length ? [{ id: 'notes', title: 'Notes', note: plural(notes.length, 'note'), items: notes.map(itemStop(s)) }] : []),
    { id: 'add', title: 'Add a login', words: 'new', body: <Add kind="login" /> },
    { id: 'add-note', title: 'Add a note', words: 'new secure', body: <Add kind="note" /> },
    { id: 'people', title: 'Identities', note: 'For making accounts', words: 'sign up profile personal work name address phone birthday identiteit profiel aanmelden', body: <People /> },
    { id: 'mailboxes', title: 'Mailboxes', note: 'For confirming accounts', words: 'email mail imap code link confirm app password', body: <Mailboxes /> },
    ...(logins.length ? [{ id: 'attention', title: 'Needs attention', note: wrong ? plural(wrong, 'password') : 'Nothing found', words: 'weak reused leaks', body: <Attention /> }] : []),
    ...(s.made.length ? [{ id: 'made', title: 'Passwords not in a login', note: plural(s.made.length, 'password'), words: 'made lately generated', body: <MadeLately /> }] : []),
    { id: 'move', title: 'Move logins', note: 'In from another manager, or out of Chute', words: 'import export backup importeren exporteren csv chrome edge firefox safari apple passwords 1password bitwarden lastpass dashlane keepass proton pass', body: <MoveLogins /> },
    { id: 'vault', title: 'The vault', note: trouble ? 'Look at this' : `Locks after ${s.settings.vaultLockMinutes} minutes`, problem: trouble, words: 'master password recovery code lock', body: <Vault /> },
  ];
}

export const accountNote = (s: Pick<Store, 'vault'>): string =>
  ({ none: 'No vault yet', locked: 'Locked', damaged: 'Cannot be read', open: plural(s.vault.count ?? 0, 'item') })[s.vault.status];
