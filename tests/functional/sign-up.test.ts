// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { Mail } from '../../src/main/identity/confirm';
import { CANCEL } from '../../src/shared/approval';
import { ItemView, VaultRequest } from '../../src/shared/identity';
import { Person } from '../../src/shared/person';
import { SignInAsk } from '../../src/shared/types';
import { DONE, edit, home, MASTER, SECRET, signInSim, text, web } from './signInSim';
import { SimControl, SimDesktop } from './simDesktop';

let sim: Awaited<ReturnType<typeof signInSim>>;
afterEach(() => sim?.done());
let n = 0;
const box = (name: string, checked = false): SimControl => ({ id: `c${++n}`, role: 'CheckBox', name, x: 700, y: 40 * ++n, checked });
const button = (name: string, onClick: (d: SimDesktop) => void): SimControl => ({ id: `b${++n}`, role: 'Button', name, x: 900, y: 40 * ++n, onClick });
const pass = (name = 'Password') => edit(name, { password: true });
const to = (page: ReturnType<typeof home> | object) => (d: SimDesktop) => d.navigate(page, 5);
const SIGN_UP = { summary: 'Making an account', done: false, actions: [{ type: 'sign_up' }] };
const ADA = { label: 'Personal', given: 'Ada', family: 'Lovelace', email: 'ada@example.org', phone: '+31612345678', birthday: '1990-02-05', street: 'Damrak 1a', postal: '1012 LG', city: 'Amsterdam', country: 'Netherlands' };
const mail = (m: Partial<Mail>): Mail => ({ from: 'no-reply@example.com', subject: '', text: '', links: [], at: Date.now() + 1e9, ...m });

type Page = (r: VaultRequest) => Promise<unknown>;
const me = async (_q: SignInAsk, page: Page) => ((await page({ do: 'people' })) as Person[])[0].id;
const start = async (o: Partial<Parameters<typeof signInSim>[0]> & { person?: object }) => {
  sim = await signInSim({ window: web('https://example.com/join', []), logins: [], plans: [SIGN_UP, DONE], ...o, answers: { signup: me, share: 'yes', yours: 'ready', extra: '', ...o.answers } });
  await sim.page({ do: 'savePerson', person: { ...ADA, ...o.person } });
  return sim;
};
const logins = async () => (await sim.page({ do: 'list' })) as ItemView[];
const steps = () => sim.asked.map((a) => a.step);
const filled = (controls: SimControl[]) => Object.fromEntries(controls.filter((c) => c.role === 'Edit').map((c) => [c.name, c.value]));

describe('making an account', () => {
  it('one page: details, one new password twice, terms yes, news no; the model learns none of it', async () => {
    const controls = [edit('First name'), edit('Last name'), edit('Email'), pass(), pass('Repeat password'), box('I agree to the Terms'), box('Send me offers and news', true)];
    controls.push(button('Continue with Google', () => { throw new Error('wrong button'); }), button('Create account', to(home())));
    await start({ window: web('https://example.com/join', controls) });
    const res = await sim.run('Make an account for me here');
    expect(res.answerText).toBe('Signed in.');
    const got = filled(controls);
    expect(got).toMatchObject({ 'First name': 'Ada', 'Last name': 'Lovelace', Email: 'ada@example.org' });
    expect([got.Password?.length, got.Password === got['Repeat password']]).toEqual([20, true]);
    expect([controls[5].checked, controls[6].checked]).toEqual([true, false]);
    expect(sim.asked).toEqual([{ step: 'signup', place: 'example.com', keys: ['given', 'family', 'email'], handle: false }]);
    expect(await logins()).toMatchObject([{ title: 'example.com', username: 'ada@example.org', sites: [{ host: 'example.com' }], hasPassword: true }]);
    expect((await logins())[0].unconfirmed).toBeUndefined();
    const said = JSON.stringify([sim.calls, sim.events, res]);
    for (const secret of [got.Password!, 'Lovelace', 'ada@example.org']) expect(said).not.toContain(secret);
    expect(res.changes?.[0].text).toBe('made an account on example.com as a…@example.org');
  });

  it('several pages; asks again before giving more than was agreed; a code from the mail', async () => {
    const code = edit('Verification code');
    const last = { url: 'https://example.com/3', controls: [text('We sent a code to your email'), code, button('Verify', to(home()))] };
    const more = [edit('Phone number'), edit('Street'), edit('Huisnummer'), edit('Date of birth (DD-MM-YYYY)'), pass(), button('Next', to(last))];
    await start({
      window: web('https://example.com/1', [edit('Email address'), button('Continue', to({ url: 'https://example.com/2', controls: more }))]),
      mail: () => [mail({ subject: '482913 is your code' })],
    });
    await sim.page({ do: 'addMailbox', address: 'ada@example.org', password: 'x', host: 'imap.example.org' });
    await sim.run('Make an account');
    expect(filled(more)).toMatchObject({ 'Phone number': ADA.phone, Street: 'Damrak', Huisnummer: '1a', 'Date of birth (DD-MM-YYYY)': '05-02-1990' });
    expect(sim.asked.map((a) => ('keys' in a ? [a.step, a.keys] : [a.step]))).toEqual([['signup', ['email']], ['share', ['phone', 'street', 'birthday']]]);
    expect(code.value).toBe('482913');
    expect((await logins())[0].unconfirmed).toBeUndefined();
    expect(JSON.stringify([sim.calls, sim.events])).not.toContain('482913');
  });

  it('the browser asks to save the password, right over the button: answers "No thanks", and the model never sees that window', async () => {
    const save: SimControl[] = [text('Save password?'), { ...edit('Username'), id: 'bubble', value: 'ada@example.org' }, button('Never', () => { throw new Error('for good'); }), button('Save', () => { throw new Error('saved twice'); })];
    save.push(button('No thanks', (d) => { d.front.controls = d.front.controls.filter((c) => !save.includes(c)); }));
    const code = edit('Verification code');
    const verify = button('Verify', (d) => { if (!d.front.controls.includes(save[0])) d.navigate({ ...home(), controls: [...save, text('Welcome')] }, 5); });
    await start({
      window: web('https://example.com/join', [edit('Email'), pass(), button('Sign up', to({ url: 'https://example.com/code', controls: [...save, text('We sent a code to your email'), code, verify] }))]),
      mail: () => [mail({ subject: '482913 is your code' })],
    });
    await sim.page({ do: 'addMailbox', address: 'ada@example.org', password: 'x', host: 'imap.example.org' });
    const res = await sim.run('Make an account');
    expect([res.notSignedIn, code.value, steps()]).toEqual([undefined, '482913', ['signup']]);
    expect(JSON.stringify(sim.calls)).not.toContain('ada@example.org');
  });

  it('an empty moment between two pages is not another site', async () => {
    const slow = (next: object) => (d: SimDesktop) => {
      d.navigate({ blank: true }, 1);
      d.navigateAfter({ blank: false, ...next }, 8);
    };
    const second = [edit('Phone number'), pass(), button('Next', slow(home()))];
    await start({ window: web('https://example.com/1', [edit('Email'), button('Continue', slow({ url: 'https://example.com/2', controls: second }))]) });
    const res = await sim.run('Make an account');
    expect(res.notSignedIn).toBeUndefined();
    expect(filled(second)['Phone number']).toBe(ADA.phone);
  });

  it('a link in the mail: opens it when it is of this site', async () => {
    const link = 'https://example.com/verify?token=planted-token-1234';
    const window = web('https://example.com/join', [edit('Email'), pass(), button('Sign up', to({ url: 'https://example.com/sent', controls: [text('Check your inbox to go on')] }))]);
    await start({ window, mail: () => [mail({ links: [{ url: link, words: 'Verify your email' }] })], onOpen: (_u, d) => to(home('https://example.com/welcome'))(d) });
    await sim.page({ do: 'addMailbox', address: 'ada@example.org', password: 'x', host: 'imap.example.org' });
    await sim.run('Make an account');
    expect(sim.opened).toEqual([link]);
    expect(steps()).toEqual(['signup']);
    expect(JSON.stringify([sim.calls, sim.events])).not.toContain('planted-token');
  });

  it('a vault that is locked while the mail is read keeps no code', async () => {
    const window = web('https://example.com/join', [edit('Email'), pass(), button('Sign up', to({ url: 'https://example.com/code', controls: [text('We sent a code'), edit('Verification code'), button('Verify', () => {})] }))]);
    let asks = 0;
    await start({ window, mail: async () => {
      asks++;
      sim.client.lock();
      await new Promise((r) => setTimeout(r, 20));
      return [mail({ subject: '482913 is your code' })];
    }, answers: { code: CANCEL } });
    await sim.page({ do: 'addMailbox', address: 'ada@example.org', password: 'x', host: 'imap.example.org' });
    await sim.run('Make an account');
    await sim.page({ do: 'unlock', secret: MASTER });
    sim.desktop.chuteInFront = false;
    const where = (await sim.desktop.identify())!;
    await expect(sim.client.fill({ id: (await logins())[0].id, field: 'held', ref: where.fields[0].ref, hides: false, where, enter: false })).rejects.toThrow('nothing to fill in');
    expect(asks).toBe(1);
  });

  it('without a mailbox the user opens the link; the phone gives a code on a Mac, else the user', async () => {
    const sent = { url: 'https://example.com/sent', controls: [text('Check your email')] };
    await start({ window: web('https://example.com/join', [edit('Email'), pass(), button('Sign up', to(sent))]), answers: { yours: () => (Object.assign(sim.desktop.front, home()), 'ready') } });
    await sim.run('Make an account');
    expect(sim.asked.at(-1)).toMatchObject({ step: 'yours', what: 'Open the link in the mail you got' });
    for (const texts of [() => [{ text: 'Example: 7741 is your code', at: Date.now() + 1e9 }], undefined]) {
      sim.done();
      const code = edit('Code');
      const phone = { url: 'https://example.com/sms', controls: [text('We sent an SMS to your phone'), code, button('Verify', to(home()))] };
      await start({ window: web('https://example.com/join', [edit('Mobile number'), pass(), button('Sign up', to(phone))]), texts, answers: { code: async (_q, page) => (await page({ do: 'hold', text: '9999' }), 'ready') } });
      await sim.run('Make an account');
      expect([code.value, steps()]).toEqual(texts ? ['7741', ['signup']] : ['9999', ['signup', 'code']]);
    }
  });

  it('a robot check is left to the user, before the form is sent', async () => {
    let sent = 0;
    const window = web('https://example.com/join', [edit('Email'), pass(), box('I’m not a robot'), text('reCAPTCHA'), button('Sign up', (d) => (sent++, to(home())(d)))]);
    await start({ window, answers: { yours: () => (expect(sent).toBe(0), sim.desktop.front.controls.splice(2, 2), 'ready') } });
    await sim.run('Make an account');
    expect(sim.asked[1]).toMatchObject({ step: 'yours', what: expect.stringMatching(/Show that you are a person/) });
    expect(sent).toBe(1);
  });

  it('asks what it cannot know, leaves lists to the user, and chooses a username with them', async () => {
    const controls: SimControl[] = [edit('Username'), edit('Email'), pass(), edit('Favourite colour'), edit('Company'), { ...edit('Country'), role: 'ComboBox', value: 'Choose' }, button('Register', to(home()))];
    await start({
      window: web('https://example.com/join', controls),
      answers: {
        signup: async (q, page) => (await page({ do: 'hold', key: 'handle', text: 'ada90' }), me(q, page)),
        extra: async (_q, page) => (await page({ do: 'hold', key: 'extra-0', text: 'Green' }), '0'),
      },
    });
    await sim.run('Make an account');
    expect(filled(controls)).toMatchObject({ Username: 'ada90', 'Favourite colour': 'Green', Company: undefined });
    expect(sim.asked.slice(1)).toEqual([
      { step: 'extra', place: 'example.com', fields: [{ key: 'extra-0', name: 'Favourite colour' }, { key: 'extra-1', name: 'Company' }] },
      { step: 'yours', place: 'example.com', what: 'Choose “Country”' },
    ]);
  });

  it('a form that is refused goes to the user, and its login stays', async () => {
    const window = web('https://example.com/join', [edit('Email'), pass(), text('This address is already in use'), button('Sign up', () => {})]);
    await start({ window, answers: { correct: CANCEL } });
    const res = await sim.run('Make an account');
    expect(sim.asked.at(-1)).toMatchObject({ step: 'correct', what: expect.stringMatching(/wants something changed/) });
    expect(res.notSignedIn).toMatch(/did not want/);
    expect(await logins()).toMatchObject([{ unconfirmed: true }]);
  });
});

describe('what it says afterwards is true', () => {
  const at = (c: SimControl, y: number): SimControl => ({ ...c, x: 100, y });
  const join = (...after: SimControl[]) => web('https://example.com/join', [edit('Email'), pass(), ...after]);
  const unsure = async () => {
    const res = await sim.run('Make an account');
    expect((await logins())[0].unconfirmed).toBe(true);
    expect(sim.plans()[1]?.user ?? '').toMatch(/cannot tell/);
    expect(res.changes?.[0]?.text).toMatch(/sent a form/);
  };

  it('a refusal that comes after a spinner is a refusal, and the form is sent once', async () => {
    let sent = 0;
    const press = (d: SimDesktop) => {
      sent++;
      d.navigate({ controls: [text('One moment')] }, 1);
      d.navigateAfter({ controls: [text('This address is already in use'), edit('Email'), pass(), button('Sign up', press)] }, 8);
    };
    await start({ window: join(button('Sign up', press)), answers: { correct: CANCEL } });
    await sim.run('Make an account');
    expect([sent, steps()]).toEqual([1, ['signup', 'correct']]);
    expect((await logins())[0].unconfirmed).toBe(true);
  });

  it('an error page, and a mail nobody opened, are no accounts', async () => {
    await start({ window: join(button('Sign up', to({ url: 'https://example.com/err', controls: [text('Sorry, something went wrong')] }))) });
    await unsure();
    for (const words of ['Check your email', 'We’ve sent you a message', 'An email has been sent to you', 'Click the link in the email to go on']) {
      sim.done();
      await start({ window: join(button('Sign up', to({ url: 'https://example.com/sent', controls: [text(words)] }))) });
      await unsure();
      expect(steps()).toEqual(['signup', 'yours']);
    }
  });

  it('another password, chosen by the user on the page, goes into the vault; without it the login stays not confirmed', async () => {
    for (const chosen of ['userchosen12', undefined]) {
      await start({
        window: join(text('At most 16 characters'), button('Sign up', () => {})),
        answers: { correct: async (q, page) => {
          if (chosen) await page({ do: 'change', id: (q as { login: string }).login, patch: { password: chosen } });
          sim.desktop.navigate(home(), 0);
          await new Promise((r) => setTimeout(r, 5));
          return chosen ? 'changed' : 'ready';
        } },
      });
      await sim.run('Make an account');
      const [login] = await logins();
      const { password } = (await sim.page({ do: 'reveal', id: login.id, secret: MASTER })) as { password: string };
      expect([password === chosen, login.unconfirmed]).toEqual(chosen ? [true, undefined] : [false, true]);
      if (chosen) sim.done();
    }
  });

  it('a field that turns into something else while the card is open gets nothing before the user sees it', async () => {
    const field = edit('Favourite pet');
    await start({ window: web('https://example.com/join', [edit('Email'), field, pass(), button('Sign up', to(home()))]), answers: { signup: (q, page) => ((field.name = 'Phone number'), me(q, page)), share: CANCEL } });
    await sim.run('Make an account');
    expect([field.value, sim.asked.at(-1)]).toEqual([undefined, expect.objectContaining({ step: 'share', keys: ['phone'] })]);
  });

  it('a username on a later page is asked there, and used in both fields', async () => {
    const second = [edit('Username'), edit('Display name'), pass(), button('Sign up', to(home()))];
    await start({
      window: web('https://example.com/1', [edit('Email'), button('Continue', to({ url: 'https://example.com/2', controls: second }))]),
      answers: { share: async (_q, page) => (await page({ do: 'hold', key: 'handle', text: 'ada90' }), 'yes') },
    });
    expect((await sim.run('Make an account')).notSignedIn).toBeUndefined();
    expect(sim.asked[1]).toMatchObject({ step: 'share', keys: [], handle: true });
    expect(filled(second)).toMatchObject({ Username: 'ada90', 'Display name': 'ada90' });
    const { notes } = (await sim.page({ do: 'reveal', id: (await logins())[0].id, secret: MASTER })) as { notes: string };
    expect(notes).toBe('Username: ada90');
  });

  it('presses the button of the form: not the one in the header, nor the newsletter at the bottom', async () => {
    const wrong = () => { throw new Error('wrong button'); };
    const pressed: string[] = [];
    const email = edit('Email'), secret = pass();
    const y = secret.y;
    const go = (d: SimDesktop) => (pressed.push('form'), to(home())(d));
    await start({ window: web('https://example.com/join', [at(button('Log in', wrong), 0), at(button('Sign up', wrong), 0), email, secret, at(button('Sign up', go), y + 60), at(button('Submit', wrong), y + 900)]) });
    expect((await sim.run('Make an account')).notSignedIn).toBeUndefined();
    expect(pressed).toEqual(['form']);
  });

  it('the notice of reCAPTCHA is no question', async () => {
    const note = () => text('This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply.');
    await start({ window: join(note(), text('reCAPTCHA'), button('Sign up', to({ ...home(), controls: [text('Welcome'), note()] }))) });
    await sim.run('Make an account');
    expect(steps()).toEqual(['signup']);
  });

  it('a box that is about more than the terms is for the user', async () => {
    const boxes = [box('I agree to receive emails about products'), box('I accept the terms and to receive offers'), box('I agree')];
    await start({ window: join(...boxes, button('Sign up', to(home()))) });
    await sim.run('Make an account');
    expect(boxes.map((b) => b.checked)).toEqual([false, false, false]);
    expect(sim.asked.at(-1)).toMatchObject({ step: 'yours', what: 'Choose “I accept the terms and to receive offers” and “I agree”' });
  });
});

describe('what stops it', () => {
  it('a second account in the same task, whatever the model wants', async () => {
    const again = web('https://example.com/join', [edit('Email'), pass(), button('Sign up', to(home()))]);
    await start({ window: web('https://example.com/join', [edit('Email'), pass(), button('Sign up', to(home()))]), plans: [SIGN_UP, () => (Object.assign(sim.desktop.front, again), SIGN_UP), DONE] });
    await sim.run('Make two accounts');
    expect([steps(), (await logins()).length]).toEqual([['signup'], 1]);
  });

  const form = () => [edit('Email'), pass(), button('Sign up', to(home()))];
  it.each<[string, object, RegExp | undefined]>([
    ['the user says no', { window: web('https://example.com/join', form()), answers: { signup: CANCEL } }, /did not want/],
    ['a page that is not secure', { window: web('http://example.com/join', form()) }, /not secure/],
    ['a rule', { window: web('https://example.com/join', form()), prepare: (r: { save(x: object): void }) => r.save({ target: 'example.com', ability: 'signin', answer: 'never' }) }, /rules/],
    ['a page to sign in on', { window: web('https://example.com/login', [edit('Email'), pass(), button('Log in', () => {})]) }, undefined],
  ])('%s: nothing typed, nothing kept', async (_n, o, why) => {
    await start(o as never);
    const res = await sim.run('Make an account');
    if (why) expect(res.notSignedIn).toMatch(why);
    expect(sim.desktop.typedSecrets).toEqual([]);
    expect(await logins()).toEqual([]);
  });

  it('a second page at another site gets nothing', async () => {
    const other = [edit('Phone number'), pass(), button('Next', () => {})];
    await start({ window: web('https://example.com/1', [edit('Email'), button('Continue', to({ url: 'https://evil.net/2', controls: other }))]) });
    expect((await sim.run('Make an account')).notSignedIn).toMatch(/another site/);
    expect(filled(other)).toEqual({ 'Phone number': undefined, Password: undefined });
  });

  it('payment details, automations and other programs', async () => {
    await start({ window: web('https://example.com/join', [edit('Email'), edit('Card number'), button('Sign up', () => {})]), plans: [SIGN_UP, SIGN_UP, DONE], answers: { yours: CANCEL } });
    await sim.run('Make an account');
    expect([sim.asked[0], sim.desktop.typedSecrets]).toEqual([{ step: 'yours', place: 'example.com', what: expect.stringMatching(/payment/) }, []]);
    await expect(sim.orchestrator.performExternal({ type: 'sign_up' })).rejects.toThrow('Only the user');
    const origin = { kind: 'automation' as const, automationId: 'a', name: 'x', trigger: 't', sendTo: () => [] };
    expect((await sim.run('Make an account', { origin })).notSignedIn).toMatch(/always asked/);
  });

  it('identities and mailboxes stay in the vault: no password in an answer, and nothing after locking', async () => {
    await start({});
    const added = await sim.page({ do: 'addMailbox', address: 'ada@example.org', password: SECRET, host: 'imap.example.org' });
    expect(JSON.stringify([added, await sim.page({ do: 'mailboxes' })])).not.toContain('planted');
    await expect(sim.page({ do: 'savePerson', person: { label: 'x', email: 'no' } })).rejects.toThrow('email');
    await sim.page({ do: 'lock' });
    await expect(sim.page({ do: 'people' })).rejects.toThrow('locked');
  });
});
