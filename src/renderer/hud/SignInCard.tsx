import React, { useEffect, useState } from 'react';
import { CANCEL, SIGN_IN_ANSWER } from '../../shared/approval';
import { ItemInput } from '../../shared/identity';
import { AgentQuestion, SignInAsk } from '../../shared/types';
import { NewMaster, Problem, RecoveryCode, SecretInput } from '../panels/VaultGate';
import { ask, backTo, useOnScreen, useWork } from '../panels/vault';
import { useChuteStore } from '../store/useChuteStore';
import { CorrectCard, ExtraCard, ShareCard, SignUpCard } from './SignUpCards';

type Answer = (value: string) => void;
type Of<S extends SignInAsk['step']> = Extract<SignInAsk, { step: S }>;

const Buttons: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="flex flex-wrap justify-end gap-2 pt-1">{children}</div>;
const Button: React.FC<{ onClick?: () => void; main?: boolean; busy?: boolean; disabled?: boolean; children: string }> = ({ onClick, main, busy, disabled, children }) => (
  <button type={onClick ? 'button' : 'submit'} className={main ? 'btn-primary' : 'btn'} disabled={disabled || busy} onClick={onClick}>
    {busy && main ? 'One moment' : children}
  </button>
);
const Myself: React.FC<{ answer: Answer }> = ({ answer }) => <Button onClick={() => answer(SIGN_IN_ANSWER.myself)}>I sign in myself</Button>;

/** Something secret for the vault process. The engine only hears that it is there. */
const Secret: React.FC<{ label: string; button: string; hint?: string; children?: React.ReactNode; onDone: (text: string) => Promise<unknown> }> = ({ label, button, hint, children, onDone }) => {
  const [text, setText] = useState('');
  const { busy, problem, run } = useWork();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const given = text.trim();
        setText('');
        if (given && !busy) void run(() => onDone(given)).then(backTo(e.currentTarget));
      }}
    >
      <SecretInput label={label} value={text} onChange={setText} autoFocus hint={hint} />
      <Problem>{problem}</Problem>
      <Buttons>
        {children}
        <Button main busy={busy} disabled={!text.trim()}>{button}</Button>
      </Buttons>
    </form>
  );
};

const MakeVault: React.FC<{ answer: Answer }> = ({ answer }) => {
  const { settings, updateSettings } = useChuteStore();
  const [making, setMaking] = useState(false);
  const [code, setCode] = useState<string>();
  const { busy, problem, run } = useWork();
  if (code) return <RecoveryCode code={code} onKept={() => void updateSettings({ vaultCodeKept: true }).then(() => answer(SIGN_IN_ANSWER.ready))} />;
  if (making) {
    return (
      <NewMaster
        button="Make the vault"
        busy={busy}
        problem={problem}
        onDone={(secret) =>
          void run(async () => {
            await updateSettings({ vaultCodeKept: false });
            setCode(await ask({ do: 'create', secret }));
          })
        }
      />
    );
  }
  return (
    <>
      <p className="text-[15px] text-slate-300">They are encrypted on this computer, and no model ever sees them. Then Chute can sign in for you. This is a preview: keep your logins in another place too.</p>
      <Buttons>
        <Button onClick={() => void updateSettings({ askedLater: [...new Set([...settings.askedLater, 'vault' as const])] }).then(() => answer(SIGN_IN_ANSWER.myself))}>Not now</Button>
        <Myself answer={answer} />
        <Button main onClick={() => setMaking(true)}>Make a vault</Button>
      </Buttons>
    </>
  );
};

const AddLogin: React.FC<{ about: Of<'add'>; answer: Answer }> = ({ about, answer }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { busy, problem, run } = useWork();
  const { refreshAccounts } = useChuteStore();
  const save = async () => {
    const item: ItemInput = { kind: 'login', title: about.place, username: username.trim(), password, ...(about.host && { sites: [{ host: about.host }] }), ...(about.app && { apps: [about.app] }) };
    const { id } = await ask({ do: 'add', item });
    setPassword('');
    void refreshAccounts();
    answer(id);
  };
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (password && !busy) void run(save);
      }}
    >
      <p className="text-[13px] text-slate-400">{`Chute keeps it in your vault, only for ${about.place}, and signs in with it now.`}</p>
      <input type="text" data-secret="" autoFocus autoComplete="off" spellCheck={false} aria-label="Username or email" placeholder="Username or email" className="field w-full" value={username} onChange={(e) => setUsername(e.target.value)} />
      <SecretInput label="Password" value={password} onChange={setPassword} />
      <Problem>{problem}</Problem>
      <Buttons>
        <Myself answer={answer} />
        <Button main busy={busy} disabled={!password}>Save and sign in</Button>
      </Buttons>
    </form>
  );
};

const Body: React.FC<{ about: SignInAsk; answer: Answer }> = ({ about, answer }) => {
  switch (about.step) {
    case 'allow':
      return (
        <>
          <p className="text-[15px] text-slate-300">{`As ${about.as}`}</p>
          <Buttons>
            <Button onClick={() => answer(CANCEL)}>No</Button>
            {/* In a page of somebody else it is asked every time. */}
            {!about.once && !about.note?.includes('inside a page of') && <Button onClick={() => answer(SIGN_IN_ANSWER.always)}>Always here</Button>}
            <Button main onClick={() => answer(SIGN_IN_ANSWER.yes)}>Yes</Button>
          </Buttons>
        </>
      );
    case 'choose':
      return (
        <ul className="max-h-60 space-y-1 overflow-y-auto">
          {about.options.map((o) => (
            <li key={o.id}>
              <button type="button" className="btn w-full justify-start text-left" onClick={() => answer(o.id)}>
                {o.username && o.username !== o.title ? `${o.title}, ${o.username}` : o.title}
              </button>
            </li>
          ))}
        </ul>
      );
    case 'unlock':
      return (
        <Secret label="Master password" button="Open" hint="Or your recovery code." onDone={async (secret) => { await ask({ do: 'unlock', secret }); answer(SIGN_IN_ANSWER.ready); }}>
          <Myself answer={answer} />
        </Secret>
      );
    case 'code':
      return <Secret label="Code" button="Fill in" hint="From your phone, your mail or another device. No model sees it." onDone={async (text) => { await ask({ do: 'hold', text }); answer(SIGN_IN_ANSWER.ready); }} />;
    case 'vault':
      return <MakeVault answer={answer} />;
    case 'add':
      return <AddLogin about={about} answer={answer} />;
    case 'signup':
      return <SignUpCard about={about} answer={answer} />;
    case 'share':
      return <ShareCard about={about} answer={answer} />;
    case 'extra':
      return <ExtraCard about={about} answer={answer} />;
    case 'correct':
      return <CorrectCard about={about} answer={answer} />;
    case 'yours':
      return (
        <>
          <p className="text-[15px] text-slate-300">{`${about.what} on ${about.place}. Chute goes on when you are done.`}</p>
          <Buttons>
            <Button onClick={() => answer(CANCEL)}>Stop</Button>
            <Button main onClick={() => answer(SIGN_IN_ANSWER.ready)}>Continue</Button>
          </Buttons>
        </>
      );
  }
};

/** One clear question before a sign-in. What is secret goes from here to the vault process, never through the answer. */
export const SignInCard: React.FC<{ question: AgentQuestion; onAnswer: (id: string, answer: string) => Promise<void> }> = ({ question, onAnswer }) => {
  const [sent, setSent] = useState(false);
  const about = question.signIn!;
  useOnScreen();
  const answer: Answer = (value) => {
    if (sent) return;
    setSent(true);
    void onAnswer(question.id, value);
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      answer(CANCEL);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });
  return (
    <div role="dialog" aria-label={['signup', 'share', 'extra', 'correct'].includes(about.step) ? 'Making an account' : 'Signing in'} className="chute-card no-drag chute-question-fade space-y-3">
      <div>
        <p className="text-[17px] leading-snug">{question.question}</p>
        {about.note && <p className="pt-1 text-[13px] text-amber-300">{about.note}</p>}
      </div>
      <Body about={about} answer={answer} />
    </div>
  );
};
