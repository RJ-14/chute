import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, Eye, EyeOff } from 'lucide-react';
import { passwordProblem } from '../../shared/master';
import { useChuteStore } from '../store/useChuteStore';
import { ask, backTo, useWork } from './vault';

export const Problem: React.FC<{ children?: string }> = ({ children }) => (children ? <p role="alert" className="text-[13px] text-amber-300">{children}</p> : null);

/** A field for something secret. Nothing remembers, checks or completes what is typed in it. */
export const SecretInput: React.FC<{ label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; hint?: string }> = ({ label, value, onChange, autoFocus, hint }) => {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <div className="flex items-center gap-1">
        <input
          type={shown ? 'text' : 'password'}
          data-secret=""
          aria-label={label}
          placeholder={label}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          className="field min-w-0 flex-1"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="btn-icon" aria-label={shown ? 'Hide what you typed' : 'Show what you typed'} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
        </button>
      </div>
      {hint && <p className="pt-1 text-[13px] text-slate-400">{hint}</p>}
    </div>
  );
};

/** The new master password, twice. */
export const NewMaster: React.FC<{ button: string; busy: boolean; problem?: string; children?: React.ReactNode; onDone: (master: string) => void }> = ({ button, busy, problem, children, onDone }) => {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const wrong = first ? passwordProblem(first) : undefined;
  const same = first === second;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (first && !wrong && same && !busy) onDone(first);
      }}
    >
      {children}
      <SecretInput label="New master password" value={first} onChange={setFirst} autoFocus={!children} hint={first ? (wrong ?? 'Good.') : 'At least 15 characters. A few words that only you would put together work well.'} />
      <SecretInput label="Once more" value={second} onChange={setSecond} hint={second && !same ? 'These are not the same yet.' : undefined} />
      <Problem>{problem}</Problem>
      <button type="submit" className="btn-primary" disabled={!first || Boolean(wrong) || !same}>
        {busy ? 'One moment' : button}
      </button>
    </form>
  );
};

/** The way in without the master password. Shown once; one group of it has to be typed over. */
export const RecoveryCode: React.FC<{ code: string; onKept: () => void }> = ({ code, onKept }) => {
  const groups = code.split('-');
  const [which] = useState(() => Math.floor(Math.random() * groups.length));
  const [checking, setChecking] = useState(false);
  const [typed, setTyped] = useState('');
  const { problem, setProblem, run } = useWork();
  const [copied, setCopied] = useState(false);
  if (checking) {
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim().toUpperCase().replaceAll('0', 'O').replaceAll('1', 'I') === groups[which]) onKept();
          else setProblem('That is not this group. Look at what you wrote down.');
        }}
      >
        <p className="text-[17px]">{`Type group ${which + 1} of your code.`}</p>
        <input type="text" aria-label={`Group ${which + 1}`} autoFocus autoComplete="off" spellCheck={false} className="field w-32 uppercase tracking-widest" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Problem>{problem}</Problem>
        <div className="flex gap-1">
          <button type="submit" className="btn-primary">
            Finish
          </button>
          <button type="button" className="btn-quiet" onClick={() => setChecking(false)}>
            Show the code again
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[17px]">Keep this recovery code somewhere safe, on paper.</p>
      <ol aria-label="Recovery code" className="print-this grid w-fit grid-cols-4 gap-x-6 gap-y-2 rounded-xl bg-slate-900 px-5 py-4 font-mono text-[17px]">
        {groups.map((g, i) => (
          <li key={i}>{g}</li>
        ))}
      </ol>
      <p className="text-[13px] text-slate-400">Without your master password and this code, nobody can open the vault. We cannot either.</p>
      <Problem>{problem}</Problem>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn-primary" onClick={() => setChecking(true)}>
          I kept it
        </button>
        <button type="button" className="btn-quiet" onClick={() => window.print()}>
          Print
        </button>
        <button type="button" className="btn-quiet" onClick={() => void run(() => ask({ do: 'copyText', text: code })).then(setCopied)}>
          {copied ? 'Copied for 30 seconds' : 'Copy'}
        </button>
      </div>
    </div>
  );
};

const StartAgain: React.FC = () => {
  const [sure, setSure] = useState(false);
  const { busy, problem, run } = useWork();
  if (!sure) {
    return (
      <button type="button" className="btn-quiet -ml-3" onClick={() => setSure(true)}>
        Start again with an empty vault
      </button>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-[15px]">The logins in the old vault are then no longer in Chute. Its file stays on this computer, still locked.</p>
      <Problem>{problem}</Problem>
      <button type="button" className="btn" disabled={busy} onClick={() => void run(() => ask({ do: 'setAside' }))}>
        Yes, start again
      </button>
    </div>
  );
};

/** What stands between the user and the logins: making a vault, or opening it. */
export const VaultGate: React.FC<{ onHome: () => void }> = ({ onHome }) => {
  const { vault, updateSettings, setVaultStep } = useChuteStore();
  const [making, setMaking] = useState(false);
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const { busy, problem, run } = useWork();
  const root = useRef<HTMLDivElement | null>(null);
  const wait = Math.max(0, Math.ceil(((vault.waitUntil ?? 0) - now) / 1000));

  useEffect(() => () => setVaultStep(false), [setVaultStep]);
  useEffect(() => {
    if (!vault.waitUntil) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [vault.waitUntil]);

  const create = (master: string) => {
    // Stays here until the code is kept, although the vault is open by then.
    setVaultStep(true);
    void run(async () => {
      await updateSettings({ vaultCodeKept: false });
      setCode(await ask({ do: 'create', secret: master }));
    }).then((ok) => ok || setVaultStep(false));
  };

  let body: React.ReactNode;
  if (code) {
    body = (
      <RecoveryCode
        code={code}
        onKept={() => {
          void updateSettings({ vaultCodeKept: true });
          setVaultStep(false);
        }}
      />
    );
  } else if (vault.status === 'none' && !making) {
    body = (
      <div className="space-y-3">
        <p className="text-[17px]">Keep your logins in Chute.</p>
        <p className="text-[15px] text-slate-300">They are encrypted on this computer with one master password. No model ever sees them, and nothing is sent to us.</p>
        <p className="text-[13px] text-slate-400">This is a preview: no outside expert has checked it yet. Keep your logins in another place too.</p>
        <button type="button" autoFocus className="btn-primary" onClick={() => setMaking(true)}>
          Make a vault
        </button>
      </div>
    );
  } else if (vault.status === 'none') {
    body = (
      <div className="space-y-3">
        <p className="text-[17px]">Choose a master password.</p>
        <NewMaster button="Make the vault" busy={busy} problem={problem} onDone={create} />
      </div>
    );
  } else if (vault.status === 'damaged') {
    body = (
      <div className="space-y-3">
        <p className="text-[17px]">The vault on this computer cannot be read.</p>
        <p className="text-[15px] text-slate-300">The file is damaged, and so are the copies Chute keeps. If you have a backup, start again and bring it in under “Move logins”.</p>
        <StartAgain />
      </div>
    );
  } else {
    body = (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const given = secret;
          setSecret('');
          if (given && !busy && !wait) void run(() => ask({ do: 'unlock', secret: given })).then(backTo(e.currentTarget));
        }}
      >
        <p className="text-[17px]">Your vault is locked.</p>
        <SecretInput label="Master password" value={secret} onChange={setSecret} autoFocus hint="Or your recovery code." />
        <Problem>{wait > 0 ? `Too many attempts. Try again in ${wait > 60 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`}.` : problem}</Problem>
        <button type="submit" className="btn-primary" disabled={wait > 0}>
          {busy ? 'Opening' : 'Open'}
        </button>
        <details className="pt-2 text-[13px] text-slate-400">
          <summary className="cursor-pointer">I lost both</summary>
          <div className="space-y-2 pt-2">
            <p>Then nobody can open this vault any more.</p>
            <StartAgain />
          </div>
        </details>
      </form>
    );
  }

  return (
    <div ref={root} className="h-full overflow-y-auto px-6 py-4">
      <nav aria-label="Where you are" className="-ml-1.5 flex items-center gap-1 pb-3 text-[13px] text-slate-400">
        <button type="button" className="crumb" onClick={onHome}>
          Chute
        </button>
        <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
        <span className="crumb" aria-current="page">
          Accounts
        </span>
      </nav>
      <div className="max-w-xl">{body}</div>
    </div>
  );
};
