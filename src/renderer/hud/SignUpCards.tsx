import React, { useState } from 'react';
import { SignInAsk } from '../../shared/types';
import { Person, PERSON_WORDS, PersonInput, PersonKey } from '../../shared/person';
import { CANCEL, SIGN_IN_ANSWER } from '../../shared/approval';
import { PersonFields, usePeople, useVaultList } from '../panels/people';
import { Problem, SecretInput } from '../panels/VaultGate';
import { ask, useWork } from '../panels/vault';

type Answer = (value: string) => void;
type Of<S extends SignInAsk['step']> = Extract<SignInAsk, { step: S }>;
const Row: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="flex flex-wrap justify-end gap-2 pt-1">{children}</div>;

const Given: React.FC<{ person: Person; keys: PersonKey[] }> = ({ person, keys }) => (
  <dl aria-label="What the site gets" className="space-y-1 text-[15px]">
    {keys.filter((k) => person[k]).map((k) => (
      <div key={k} className="flex gap-3">
        <dt className="w-36 shrink-0 text-[13px] leading-6 text-slate-400">{PERSON_WORDS[k]}</dt>
        <dd className="min-w-0 break-words">{person[k]}</dd>
      </div>
    ))}
  </dl>
);

const Handle: React.FC<{ value: string; onChange: (text: string) => void }> = ({ value, onChange }) => (
  <input type="text" aria-label="Username" placeholder="Username you want" autoComplete="off" spellCheck={false} className="field w-full" value={value} onChange={(e) => onChange(e.target.value)} />
);

/** Saves what was added on the card, so the next site does not ask for it again. */
const complete = async (person: Person | undefined, more: PersonInput): Promise<string> => {
  const { id, ...known } = person ?? { id: undefined, label: 'Personal' };
  const added = Object.fromEntries(Object.entries(more).filter(([, v]) => v));
  if (id && Object.keys(added).length === 0) return id;
  return (await ask({ do: 'savePerson', id, person: { ...known, ...added, label: known.label } })).id;
};

export const SignUpCard: React.FC<{ about: Of<'signup'>; answer: Answer }> = ({ about, answer }) => {
  const [people] = usePeople();
  const [boxes] = useVaultList(() => ask({ do: 'mailboxes' }));
  const [chosen, setChosen] = useState<string | undefined>(about.identity);
  const [more, setMore] = useState<PersonInput>({ label: '' });
  const [handle, setHandle] = useState('');
  const { busy, problem, run, setProblem } = useWork();
  if (!people) return null;
  const person = people.find((p) => p.id === chosen) ?? people[0];
  const missing = about.keys.filter((k) => !person?.[k]);
  const email = more.email || person?.email;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (!email?.trim()) return setProblem('An email address is needed.');
        if (about.handle && !handle.trim()) return setProblem('Choose a username.');
        void run(async () => {
          const id = await complete(person, more);
          if (about.handle) await ask({ do: 'hold', key: 'handle', text: handle });
          answer(id);
        });
      }}
    >
      {people.length > 1 && (
        <div role="radiogroup" aria-label="Identity" className="flex flex-wrap gap-2">
          {people.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p === person} className="choice" onClick={() => (setChosen(p.id), setMore({ label: '' }))}>{p.label}</button>
          ))}
        </div>
      )}
      {person && <Given person={person} keys={about.keys} />}
      {missing.length > 0 && <PersonFields value={more} keys={missing} onChange={setMore} autoFocus />}
      {about.handle && <Handle value={handle} onChange={setHandle} />}
      <p className="text-[13px] text-slate-400">
        {`Chute makes a password of 20 characters and keeps it in your vault. By going on you accept the terms of ${about.place}; read them on the page first. Newsletters stay off.`}
        {boxes && email && !boxes.some((b) => b.address.toLowerCase() === email.toLowerCase()) && ' You confirm the mail yourself; connect this mailbox in Accounts to let Chute do it.'}
      </p>
      <Problem>{problem}</Problem>
      <Row>
        <button type="button" className="btn" onClick={() => answer(CANCEL)}>No</button>
        <button type="submit" className="btn-primary" disabled={busy}>Accept and make it</button>
      </Row>
    </form>
  );
};

export const ShareCard: React.FC<{ about: Of<'share'>; answer: Answer }> = ({ about, answer }) => {
  const [people] = usePeople();
  const [more, setMore] = useState<PersonInput>({ label: '' });
  const [handle, setHandle] = useState('');
  const { busy, problem, run, setProblem } = useWork();
  const person = people?.find((p) => p.id === about.person.id);
  if (!person) return null;
  const missing = about.keys.filter((k) => !person[k]);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (about.handle && !handle.trim()) return setProblem('Choose a username.');
        void run(async () => {
          await complete(person, more);
          if (about.handle) await ask({ do: 'hold', key: 'handle', text: handle });
          answer(SIGN_IN_ANSWER.yes);
        });
      }}
    >
      <Given person={person} keys={about.keys} />
      {missing.length > 0 && <PersonFields value={more} keys={missing} onChange={setMore} autoFocus />}
      {about.handle && <Handle value={handle} onChange={setHandle} />}
      <Problem>{problem}</Problem>
      <Row>
        <button type="button" className="btn" onClick={() => answer(CANCEL)}>Stop</button>
        <button type="submit" className="btn-primary" disabled={busy}>Give this too</button>
      </Row>
    </form>
  );
};

/** After a refused form. A password the user chose instead goes straight to the vault, or the login there would be wrong. */
export const CorrectCard: React.FC<{ about: Of<'correct'>; answer: Answer }> = ({ about, answer }) => {
  const [password, setPassword] = useState('');
  const { busy, problem, run } = useWork();
  const done = async () => {
    if (!password) return answer(SIGN_IN_ANSWER.ready);
    await ask({ do: 'change', id: about.login, patch: { password } });
    setPassword('');
    answer(SIGN_IN_ANSWER.changed);
  };
  return (
    <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), busy || void run(done))}>
      <p className="text-[15px] text-slate-300">{`${about.what}. Did you choose another password there? Put it here too, so your vault has the right one.`}</p>
      <SecretInput label="The other password" value={password} onChange={setPassword} />
      <Problem>{problem}</Problem>
      <Row>
        <button type="button" className="btn" onClick={() => answer(CANCEL)}>Stop</button>
        <button type="submit" className="btn-primary" disabled={busy}>{password ? 'Keep it and go on' : 'Go on'}</button>
      </Row>
    </form>
  );
};

export const ExtraCard: React.FC<{ about: Of<'extra'>; answer: Answer }> = ({ about, answer }) => {
  const [text, setText] = useState<Record<string, string>>({});
  const { busy, problem, run } = useWork();
  const send = async () => {
    const given = about.fields.map((f, i) => ({ ...f, i, text: text[f.key]?.trim() })).filter((f) => f.text);
    for (const f of given) await ask({ do: 'hold', key: f.key, text: f.text! });
    // "None" is an answer too.
    answer(given.map((f) => f.i).join(',') || SIGN_IN_ANSWER.ready);
  };
  return (
    <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), void run(send))}>
      {about.fields.map((f, i) => (
        <label key={f.key} className="block space-y-1">
          <span className="text-[13px] text-slate-400">{f.name}</span>
          <input type="text" data-secret="" autoFocus={i === 0} autoComplete="off" spellCheck={false} className="field w-full" value={text[f.key] ?? ''} onChange={(e) => setText({ ...text, [f.key]: e.target.value })} />
        </label>
      ))}
      <p className="text-[13px] text-slate-400">Leave empty what you do not want to give.</p>
      <Problem>{problem}</Problem>
      <Row>
        <button type="button" className="btn" onClick={() => answer(CANCEL)}>Stop</button>
        <button type="submit" className="btn-primary" disabled={busy}>Go on</button>
      </Row>
    </form>
  );
};
