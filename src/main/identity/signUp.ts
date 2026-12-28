import { SIGN_IN_ANSWER } from '../../shared/approval';
import { hostFrom, ItemView } from '../../shared/identity';
import { NEEDS, PersonKey, Slot } from '../../shared/person';
import { FocusIdentity, IdentityField } from '../os/driver';
import { AGREE, BY_PHONE, FAILED, Form, isForSigningIn, MAIL_SENT, NEWS, readForm, SIGNED_IN, submitOf, TERMS } from './form';
import { matching } from './match';
import { addressOf, between, Control, LOOK_EVERY, placeName, ROBOTS, SETTLE_MS, shapeOf, SignInDeps, SignInRequest, SignInResult, Stop, stop, Walk } from './pages';
import { masked } from './signIn';
import type { Confirmation, FillRequest } from './serve';

export interface SignUpDeps extends SignInDeps {
  vault: SignInDeps['vault'] & {
    /** Which details each identity has, not what they are. */
    people(): Promise<Array<{ id: string; label: string; has: PersonKey[] }>>;
    begin(r: { person: string; title: string; host?: string; app?: { publisher: string; id: string; name: string }; handle: boolean }): Promise<ItemView>;
    confirmation(r: { id: string; host: string; since: number; from: 'mail' | 'phone'; want: 'code' | 'link' }): Promise<Confirmation>;
  };
  /** In the browser that is in front. */
  open(url: string, browser: string): Promise<void>;
  enter(): Promise<void>;
  now?(): number;
}

const PAGES = 12;
const MAIL_MS = 90_000;
const MAIL_EVERY = 5000;
/** Clocks of mail servers are not exactly right. */
const EARLIER = 60_000;
/** Lists to choose from: what they offer cannot be read, so a wrong choice would go unnoticed. */
const CHOSEN = new Set<Slot>(['country', 'day', 'month', 'year']);

const CHANGE_IT = 'The page wants something changed. Correct it and send it';

const wordsOf = (nodes: Control[]): string => nodes.map((n) => n.name).join('\n');
/** The same form again, also when the page has drawn it anew. */
const formKey = (w: FocusIdentity): string => `${placeName(w)}|${w.fields.map((f) => `${f.kind}:${f.name}`).join()}`;

/** Makes one account, for somebody the user keeps in the vault, on the pages in front. */
export class SignUp {
  constructor(private deps: SignUpDeps) {}

  async run(req: SignInRequest): Promise<SignInResult> {
    if (req.automation) return { ok: false, why: 'Making an account is always asked, so an automation cannot do it.', next: 'user' };
    try {
      return await new Attempt(this.deps, req).go();
    } catch (err) {
      if (err instanceof Stop) return err.result;
      throw err;
    }
  }
}

class Attempt extends Walk {
  private login?: ItemView;
  private person?: { id: string; label: string };
  /** Details the user agreed to give here. */
  private shared = new Set<PersonKey>();
  private sent = new Set<string>();
  private sentFrom = '';
  private since = 0;
  /** A code from the mail was accepted. */
  private proven = false;
  /** The link in the mail had its turn. */
  private mailed = false;
  private passwordGiven = false;
  private hasHandle = false;
  /** The user changed the form after it was refused, and did not say that the password is another one. */
  private corrected = false;

  constructor(protected override deps: SignUpDeps, req: SignInRequest) {
    super(deps, req);
  }

  async go(): Promise<SignInResult> {
    let where = await this.begin();
    for (let page = 0; page < PAGES; page++) {
      this.check(where);
      this.stay(where);
      const nodes = await this.clear();
      const form = readForm(where.fields);
      if (form.money) {
        where = await this.handOver(where, 'Fill in the payment details yourself, or stop here');
        continue;
      }
      if (form.code && this.login) {
        where = await this.code(where, form.code, nodes);
        continue;
      }
      if ((this.proven || this.mailed) && isForSigningIn(form, nodes)) return this.done(nodes);
      if (this.asksMore(form)) {
        if (!this.login && isForSigningIn(form, nodes)) throw stop('This page is for signing in. Open the page for making an account first.', 'look');
        if (this.sent.has(formKey(where))) {
          where = await (form.passwords.length > 0 ? this.correct(where) : this.handOver(where, CHANGE_IT));
          continue;
        }
        if (!(await this.agreed(where, form))) return { ok: true, as: 'the user' };
        const now = await this.look();
        // The card showed what was on the page then. What has come since is shown first.
        if (shapeOf(now) !== shapeOf(where) || this.unseen(readForm(now.fields)).length > 0) {
          where = now;
          continue;
        }
        where = await this.fillAndSend(now);
        continue;
      }
      if (!this.login) throw stop('There is no form for a new account on this screen.', 'look');
      if ((await this.userStep()) === ROBOTS) where = await this.handOver(where, ROBOTS);
      else if (this.wantsMail(nodes)) where = await this.link(where);
      else {
        const again = await this.returns(where, this.sentFrom, (now) => {
          const later = readForm(now.fields);
          return this.asksMore(later) || later.money || later.code !== undefined;
        });
        const last = await this.clear();
        if (again) where = again;
        else if (this.wantsMail(last)) where = await this.link(await this.look());
        else return this.done(last);
      }
    }
    throw stop(`This takes more pages than expected. ${this.kept()}`, 'look');
  }

  private kept(): string {
    return this.login ? 'The login is in Accounts, marked as not confirmed.' : '';
  }

  private wantsMail(nodes: Control[]): boolean {
    return !this.proven && !this.mailed && MAIL_SENT.test(wordsOf(nodes));
  }

  /** A lone field for an address, after the password was given, is for a newsletter. */
  private asksMore(form: Form): boolean {
    return form.passwords.length > 0 || form.slots.some((s) => s.slot !== 'email' || !this.passwordGiven);
  }

  /** Only what the page shows counts: that nothing more is asked can also mean that it went wrong. */
  private async done(nodes: Control[]): Promise<SignInResult> {
    await this.clear();
    const words = wordsOf(nodes);
    const sure = !this.corrected && !FAILED.test(words) && !MAIL_SENT.test(words) && (this.proven || this.mailed || SIGNED_IN.test(words));
    if (sure) await this.deps.vault.confirmed(this.login!.id);
    return { ok: true, as: masked(this.login!.username), ...(!sure && { unsure: true }) };
  }

  /** The user corrects the form, perhaps with another password. Without hearing which one, the login is not known to be right. */
  private async correct(where: FocusIdentity): Promise<FocusIdentity> {
    if (++this.handedOver > 3) throw stop(`${CHANGE_IT}. ${this.kept()}`);
    const answer = await this.ask({ step: 'correct', place: placeName(where), what: CHANGE_IT, login: this.login!.id });
    this.corrected = answer !== SIGN_IN_ANSWER.changed;
    return this.look();
  }

  /** The details were given for one site. A page of another one gets nothing. */
  private stay(where: FocusIdentity): void {
    if (this.login && matching([this.login], where).matches.length === 0) throw stop(`The page went on to ${placeName(where)}, which is another site, so Chute stopped. ${this.kept()}`);
  }

  /** Details this form wants and no card has shown yet. */
  private unseen(form: Form): PersonKey[] {
    return [...new Set(form.slots.filter((s) => s.field.empty).flatMap((s) => NEEDS[s.slot]))].filter((k) => !this.shared.has(k));
  }

  private wantsHandle(form: Form): boolean {
    return !this.hasHandle && form.slots.some((s) => s.slot === 'handle' && s.field.empty);
  }

  /** The card: which identity, which details, and that the terms are accepted. False when the user does it alone. */
  private async agreed(where: FocusIdentity, form: Form): Promise<boolean> {
    const place = placeName(where);
    const wanted = this.unseen(form);
    const handle = this.wantsHandle(form);
    if (!this.login) {
      const logins = await this.openVault(place);
      if (!logins) return false;
      const { no } = matching(logins, where);
      if (no) throw stop(no);
      const here = matching(logins, where).matches.map((m) => m.login);
      const host = where.page ? hostFrom(where.page.frame) : undefined;
      // An address is needed for the login itself, also when the form asks for it on a later page.
      const keys = [...new Set<PersonKey>([...wanted, 'email'])];
      const id = await this.ask({ step: 'signup', place, keys, handle, ...(this.req.identity && { identity: this.req.identity }), note: here.some((l) => !l.unconfirmed) ? `You already have a login for ${place}.` : undefined });
      this.person = (await this.deps.vault.people()).find((p) => p.id === id);
      if (!this.person) throw stop('No identity was chosen.');
      const { publisher, id: app, name } = where.app;
      this.login = await this.deps.vault.begin({ person: id, title: place, ...(host ? { host } : { app: { publisher: publisher!, id: app, name } }), handle });
      this.hasHandle = handle;
      keys.forEach((k) => this.shared.add(k));
      return true;
    }
    if (wanted.length > 0 || handle) {
      await this.ask({ step: 'share', place, keys: wanted, person: this.person!, ...(handle && { handle }) });
      wanted.forEach((k) => this.shared.add(k));
      this.hasHandle ||= handle;
    }
    return true;
  }

  private async put(r: Omit<FillRequest, 'do' | 'id' | 'ref' | 'hides' | 'where' | 'enter'>, at: IdentityField, where: FocusIdentity, enter = false): Promise<void> {
    this.alive();
    const typed = await this.deps.vault.fill({ ...r, id: this.login!.id, ref: at.ref, hides: at.kind === 'password', where, enter });
    if (typed === 'stopped') throw stop(`Something else came in front or the page changed while filling in, so Chute stopped. ${this.kept()}`);
  }

  private async fillAndSend(where: FocusIdentity): Promise<FocusIdentity> {
    const place = placeName(where);
    const form = readForm(where.fields);
    const has = (await this.deps.vault.people()).find((p) => p.id === this.person!.id)?.has ?? [];
    const nodes = await this.deps.names();
    const lists = new Set(nodes.filter((n) => n.role === 'ComboBox').map((n) => n.name));
    const byUser: string[] = [];
    const questions: IdentityField[] = [];
    for (const field of where.fields) {
      const slot = form.slots.find((s) => s.field === field)?.slot;
      const list = lists.has(field.name);
      if (form.passwords.includes(field)) {
        await this.put({ field: 'password' }, field, where);
        this.passwordGiven = true;
      }
      else if (slot && list && CHOSEN.has(slot)) byUser.push(field.name);
      else if (slot === 'handle' && field.empty) await this.put({ field: 'held', key: 'handle' }, field, where);
      else if (slot && field.empty) {
        // Something this identity has not: the page may not need it.
        if (NEEDS[slot].every((k) => has.includes(k))) await this.put({ field: 'person', person: { id: this.person!.id, slot, name: field.name } }, field, where);
        else questions.push(field);
      } else if (form.unknown.includes(field)) (list ? byUser : questions).push(list ? (field.name as never) : (field as never));
    }
    if (questions.length > 0) {
      const asked = questions.slice(0, 8);
      const answer = await this.ask({ step: 'extra', place, fields: asked.map((f, i) => ({ key: `extra-${i}`, name: f.name || 'A field without a name' })) });
      for (const i of answer.split(',').filter((x) => /^\d$/.test(x)).map(Number)) if (asked[i]) await this.put({ field: 'held', key: `extra-${i}` }, asked[i], where);
    }
    for (const box of (await this.deps.names()).filter((n) => n.role === 'CheckBox')) {
      // The user accepted the terms on the card, and nothing else. News is only for who asks for it.
      const terms = TERMS.test(box.name), news = NEWS.test(box.name);
      if (terms !== news) {
        if (Boolean(box.checked) === news) await this.deps.press(box);
      } else if (!box.checked && (terms || AGREE.test(box.name))) byUser.push(box.name.length > 80 ? `${box.name.slice(0, 80)}…` : box.name);
    }
    if (byUser.length > 0) await this.ask({ step: 'yours', place, what: `Choose ${byUser.map((n) => `“${n}”`).join(' and ')}` });
    if ((await this.userStep()) === ROBOTS) await this.ask({ step: 'yours', place, what: `${ROBOTS}, but do not send the form yet` });
    // The user was at work here, and may have sent it already.
    const now = await this.look();
    this.check(now);
    if (shapeOf(now) !== shapeOf(where)) return now;
    this.since = this.time() - EARLIER;
    const other = await this.send(now, [...form.slots.map((s) => s.field), ...form.passwords, ...form.unknown]);
    if (other) return other;
    this.sent.add(formKey(where));
    this.sentFrom = addressOf(now);
    return this.changed(now);
  }

  /** Presses the button of this form, or Return. Sends nothing, and says what is there, when something else came in front. */
  private async send(page: FocusIdentity, fields: IdentityField[]): Promise<FocusIdentity | undefined> {
    const button = submitOf(await this.clear(), fields);
    const front = await this.look();
    if (shapeOf(front) !== shapeOf(page)) return front;
    if (button) await this.deps.press(button);
    else await this.deps.enter();
    return undefined;
  }

  /** The next page, or the same one after a while; then something on it needs the user. */
  private async changed(before: FocusIdentity): Promise<FocusIdentity> {
    const old = shapeOf(before);
    let last = '';
    let seen = before;
    for (let waited = 0; waited < SETTLE_MS; waited += LOOK_EVERY) {
      await this.sleep(LOOK_EVERY);
      this.alive();
      const now = await this.deps.identify!().catch(() => null);
      if (!now || between(now)) continue;
      seen = now;
      const shape = shapeOf(now);
      if (shape !== old && shape === last) return now;
      last = shape;
    }
    return seen;
  }

  private time(): number {
    return (this.deps.now ?? Date.now)();
  }

  private async code(where: FocusIdentity, field: IdentityField, nodes: Control[]): Promise<FocusIdentity> {
    const words = wordsOf(nodes);
    const key = `code|${formKey(where)}`;
    if (this.sent.has(key)) return this.handOver(where, 'The code was not accepted. Correct it and send it');
    this.sent.add(key);
    const from = BY_PHONE.test(words) ? 'phone' as const : 'mail' as const;
    const found = await this.wait(where, from, 'code');
    if (!found) await this.ask({ step: 'code', place: placeName(where) });
    const now = await this.look();
    if (shapeOf(now) !== shapeOf(where)) return now;
    await this.put({ field: 'held' }, field, now);
    // Most pages go on by themselves after the last digit.
    let after = await this.settled(now);
    if (shapeOf(after) === shapeOf(now)) {
      after = (await this.send(now, [field])) ?? (await this.changed(now));
    }
    if (shapeOf(after) !== shapeOf(now)) {
      this.proven ||= from === 'mail';
      this.sentFrom = addressOf(now);
    }
    return after;
  }

  private async settled(before: FocusIdentity): Promise<FocusIdentity> {
    for (let i = 0; i < 6; i++) {
      await this.sleep(LOOK_EVERY);
      const now = await this.deps.identify!().catch(() => null);
      if (now && !between(now) && shapeOf(now) !== shapeOf(before)) return this.look();
    }
    return before;
  }

  /** Until it comes; at once undefined when there is no mailbox or phone to look in. */
  private async wait(where: FocusIdentity, from: 'mail' | 'phone', want: 'code' | 'link'): Promise<Confirmation | undefined> {
    const host = this.login!.sites[0]?.host ?? placeName(where);
    const end = this.time() + MAIL_MS;
    do {
      this.alive();
      const found = await this.deps.vault.confirmation({ id: this.login!.id, host, since: this.since, from, want }).catch((): Confirmation => ({ got: 'no way' }));
      if (found.got === 'no way') return undefined;
      if (found.got !== 'nothing') return found;
      await this.sleep(MAIL_EVERY);
    } while (this.time() < end);
    return undefined;
  }

  private async link(where: FocusIdentity): Promise<FocusIdentity> {
    const found = await this.wait(where, 'mail', 'link');
    this.mailed = true;
    if (found?.got !== 'link') {
      await this.ask({ step: 'yours', place: placeName(where), what: 'Open the link in the mail you got' });
      return this.look();
    }
    await this.deps.open(found.url, where.app.id);
    return this.changed(where);
  }
}
