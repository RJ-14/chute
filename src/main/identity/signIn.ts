import { CANCEL, SIGN_IN_ANSWER } from '../../shared/approval';
import { hostFrom, ItemView, VaultState } from '../../shared/identity';
import { Place } from '../../shared/rules';
import { SignInAsk } from '../../shared/types';
import { FocusIdentity, IdentityField } from '../os/driver';
import { Match, matching } from './match';
import type { FillRequest } from './serve';

export interface SignInDeps {
  identify?: () => Promise<FocusIdentity | null>;
  /** Names on the screen, after the rules; only to find a "Continue with Google" button or a step for the user. */
  names(): Promise<Array<{ id: string; role: string; name: string }>>;
  press(id: string): Promise<void>;
  rule(places: Place[]): { answer: 'yes' | 'ask' | 'never'; reason?: string };
  vault: {
    state(): Promise<VaultState>;
    logins(): Promise<ItemView[]>;
    fill(r: Omit<FillRequest, 'do'>): Promise<'all' | 'stopped'>;
    allow(id: string, where: FocusIdentity): Promise<void>;
  };
  sleep?(ms: number): Promise<void>;
  /** False once the user said "Not now" to making a vault. */
  offersVault?(): boolean;
}

export interface SignInRequest {
  as?: string;
  automation: boolean;
  signal: AbortSignal;
  ask(question: SignInAsk): Promise<string>;
  /** Puts the program the user was in back in front; an answer had put Chute there. */
  bringBack(): Promise<void>;
}

export type SignInResult =
  | { ok: true; as: string }
  /** `look`: the model may go on and see for itself. `user`: this is up to the user. `stop`: do not try again. */
  | { ok: false; why: string; next: 'look' | 'user' | 'stop'; locked?: boolean };

const PAGES = 6;
const SETTLE_MS = 8000;
const LOOK_EVERY = 250;

const CODE = /\b(code|otp|2fa|mfa|token|verification|authenticator|one.?time|eenmalig|verificatie|bevestigings|einmal|pincode|digit|cijfer|ziffer)/i;
const PASS = /pass ?word|passwort|wachtwoord|mot de passe|contraseña|password/i;
const NAME = /e-?mail|user ?name|gebruikersnaam|benutzername|account|apple id|phone|telefoon|login|log ?in|sign ?in|inlog|identifiant|usuario/i;
const SEARCH = /search|zoek|suche|recherche|buscar/i;
const YOURS: Array<[RegExp, string]> = [
  [/captcha|not a robot|geen robot|kein roboter|are you human|verify you are human|bent u een mens/i, 'Show that you are a person'],
  [/\b(passkey|security key|toegangssleutel|beveiligingssleutel|passwortschlüssel)/i, 'Confirm with your passkey or security key'],
];
const VIA: Record<NonNullable<ItemView['via']>, RegExp> = { google: /\bgoogle\b/i, apple: /\bapple\b/i, microsoft: /\bmicrosoft\b/i };
const VIA_BUTTON = /\b(continue|sign ?in|log ?in|doorgaan|inloggen|aanmelden|verder|anmelden|weiter|continuer|connecter)\b/i;

/** "r…@example.com": enough for the user to know which one, for a model nothing to use. */
export const masked = (username = ''): string => {
  const [name, host] = username.split('@');
  return host ? `${name.slice(0, 1)}…@${host}` : username ? `${username.slice(0, 1)}…` : 'you';
};

type Need =
  | { kind: 'password'; field: IdentityField; user?: IdentityField }
  | { kind: 'username' | 'code'; field: IdentityField }
  | { kind: 'new' };

/** What this page asks for, from its fields. The words are only hints: where something may go was decided before. */
export function needOf(fields: IdentityField[]): Need | undefined {
  const secret = fields.filter((f) => f.kind === 'password');
  const boxes = fields.filter((f) => f.empty && f.bounds.width <= 90);
  if (boxes.length >= 4 && boxes.length <= 8 && boxes.every((b) => b.kind === boxes[0].kind && Math.abs(b.bounds.y - boxes[0].bounds.y) < 8)) return { kind: 'code', field: boxes[0] };
  const coded = fields.find((f) => CODE.test(f.name) && !PASS.test(f.name));
  if (secret.length > 1) return { kind: 'new' };
  if (secret.length === 1) {
    if (secret[0] === coded) return { kind: 'code', field: coded };
    const before = fields[fields.indexOf(secret[0]) - 1];
    return { kind: 'password', field: secret[0], user: before && before !== coded && !SEARCH.test(before.name) ? before : undefined };
  }
  if (coded) return { kind: 'code', field: coded };
  const plain = fields.filter((f) => !SEARCH.test(f.name));
  return plain.length === 1 && NAME.test(plain[0].name) ? { kind: 'username', field: plain[0] } : undefined;
}

const addressOf = (w: FocusIdentity): string => [w.app.id, w.page?.top, w.page?.frame].join('|');
/** Without what is in the fields, for that changes while Chute fills them in. */
const shapeOf = (w: FocusIdentity | null): string => (w ? `${addressOf(w)}|${w.fields.map((f) => `${f.kind}:${f.ref}`).join()}` : '');
const placeName = (w: FocusIdentity): string => (w.page && hostFrom(w.page.frame)) || w.app.name;

class Stop extends Error {
  constructor(readonly result: Extract<SignInResult, { ok: false }>) {
    super(result.why);
  }
}
const stop = (why: string, next: 'look' | 'user' | 'stop' = 'user', locked?: boolean) => new Stop({ ok: false, why, next, ...(locked && { locked }) });

/** Signs in on the screen in front, page by page. The model starts this and gets one sentence back. */
export class SignIn {
  constructor(private deps: SignInDeps) {}

  async run(req: SignInRequest): Promise<SignInResult> {
    try {
      return await new Attempt(this.deps, req).go();
    } catch (err) {
      if (err instanceof Stop) return err.result;
      throw err;
    }
  }
}

class Attempt {
  private login?: ItemView;
  /** Where the user said yes, in this sign-in. */
  private agreed = new Set<string>();
  /** Each kind once in one place, so a wrong password never locks an account. */
  private filled = new Set<string>();
  private passwordGiven = false;
  private viaPressed = false;
  private handedOver = 0;

  constructor(private deps: SignInDeps, private req: SignInRequest) {}

  async go(): Promise<SignInResult> {
    if (!this.deps.identify) throw stop('On this desktop Chute cannot tell for certain where it types, so it fills in nothing. Copy the password from Accounts.');
    let where = await this.look();
    for (let page = 0; page < PAGES; page++) {
      this.check(where);
      const need = needOf(where.fields);
      if (need?.kind === 'new') throw stop('This page asks for a new password. Chute does not choose one by itself.');
      const button = need ? undefined : await this.viaButton();
      if (!need && !button) {
        // Only a check for robots here: many pages one sees after signing in offer to make a passkey.
        const robots = (await this.userStep()) === YOURS[0][1];
        if (!robots && this.passwordGiven && this.belongs(where)) return { ok: true, as: masked(this.login?.username) };
        where = await this.nothingToFill(where);
        continue;
      }
      if (need && this.filled.has(`${need.kind}|${placeName(where)}`)) throw stop({ password: 'The password was not accepted.', username: 'The username was not accepted.', code: 'The code was not accepted.' }[need.kind], 'stop');
      const login = await this.permitted(where, button !== undefined);
      if (!login) return { ok: true, as: 'the user' };
      // Asking may have taken a while. What is filled in goes to the page as it is now.
      const now = await this.look();
      if (shapeOf(now) !== shapeOf(where)) {
        where = now;
        continue;
      }
      if (login.via && !this.viaPressed) {
        const press = button ?? (await this.viaButton(login.via));
        if (!press) throw stop(`Chute sees no button for signing in with ${login.via[0].toUpperCase()}${login.via.slice(1)}.`, 'look');
        this.viaPressed = true;
        await this.deps.press(press);
      } else if (need) await this.fill(login, need, now);
      else throw stop('There is no field for a login on this screen.', 'look');
      where = await this.after(now);
    }
    throw stop('I filled it in, but cannot tell whether it worked.', 'look');
  }

  /** Before anything else on every page, so a jump to another site starts from nothing. */
  private check(where: FocusIdentity): void {
    const urls = where.page ? [where.page.top, where.page.frame] : [undefined];
    const verdict = this.deps.rule(urls.flatMap((url) => [{ app: where.app.name, url }, { app: where.app.id, url }]));
    if (verdict.answer === 'never') throw stop(`The user's rules do not allow this. ${verdict.reason ?? ''}`.trim(), 'stop');
  }

  private belongs(where: FocusIdentity): boolean {
    return Boolean(this.login) && matching([this.login!], where).matches.length > 0;
  }

  private async look(): Promise<FocusIdentity> {
    for (let i = 0; i < 4; i++) {
      this.alive();
      const seen = await this.deps.identify!().catch(() => undefined);
      if (seen) return seen;
      if (seen === null) await this.req.bringBack();
      await this.sleep(LOOK_EVERY);
    }
    throw stop('Chute cannot read this window, so it fills in nothing.');
  }

  /** The login to use here, with the user's yes. Undefined when the user has signed in without Chute. */
  private async permitted(where: FocusIdentity, viaOnly: boolean): Promise<ItemView | undefined> {
    const place = placeName(where);
    const logins = await this.openVault(place);
    if (logins === undefined) return undefined;
    const { matches, no } = matching(logins, where);
    if (no) throw stop(no);
    const fits = viaOnly ? matches.filter((m) => m.login.via) : matches;
    let match: Match | 'none' = fits.find((m) => m.login.id === this.login?.id) ?? (await this.choose(fits, place));
    if (match === 'none') {
      if (this.req.automation) throw stop(`There is no login for ${place} in the vault.`);
      const { publisher, id, name } = where.app;
      const answer = await this.ask({ step: 'add', place, ...(where.page ? { host: hostFrom(where.page.frame) } : { app: { publisher: publisher!, id, name } }) });
      if (answer === SIGN_IN_ANSWER.myself) return this.byHand(place, 'Sign in yourself');
      // Kept a moment ago, for this place: adding it was the yes.
      match = matching((await this.deps.vault.logins()).filter((l) => l.id === answer), where).matches.at(0) ?? 'none';
      if (match === 'none') throw stop('That login is not for this place.');
      this.agreed.add(`${match.login.id}|${place}`);
    }
    await this.allow(match, where, place);
    this.login = match.login;
    return match.login;
  }

  private async openVault(place: string): Promise<ItemView[] | undefined> {
    const { status } = await this.deps.vault.state();
    if (status !== 'open') {
      if (this.req.automation) throw stop(status === 'locked' ? 'The vault is locked.' : 'There is no vault with logins.', 'user', status === 'locked');
      if (status === 'damaged') throw stop('The vault cannot be read. Open Accounts to see what can be done.');
      const quiet = status === 'none' && this.deps.offersVault?.() === false;
      const answer = quiet ? SIGN_IN_ANSWER.myself : await this.ask({ step: status === 'locked' ? 'unlock' : 'vault', place });
      if (answer === SIGN_IN_ANSWER.myself) return this.byHand(place, 'Sign in yourself').then(() => undefined);
      if ((await this.deps.vault.state()).status !== 'open') throw stop('The vault is still locked.');
    }
    return this.deps.vault.logins();
  }

  private async choose(matches: Match[], place: string): Promise<Match | 'none'> {
    if (matches.length === 0) return 'none';
    const words = this.req.as?.trim().toLowerCase();
    const named = words ? matches.filter(({ login }) => `${login.title} ${login.username ?? ''}`.toLowerCase().includes(words)) : [];
    if (named.length === 1) return named[0];
    if (matches.length === 1) return matches[0];
    const sure = matches.filter((m) => m.sure);
    if (this.req.automation) {
      if (sure.length === 1) return sure[0];
      throw stop(`There is more than one login for ${place}.`);
    }
    const options = matches.map(({ login: { id, title, username } }) => ({ id, title, username }));
    const answer = await this.ask({ step: 'choose', place, options, note: matches.every((m) => m.note === matches[0].note) ? matches[0].note : undefined });
    const chosen = matches.find((m) => m.login.id === answer);
    if (!chosen) throw stop('No login was chosen.');
    // With something to tell about this one, it is still asked.
    if (!chosen.note || matches.every((m) => m.note === chosen.note)) this.agreed.add(`${chosen.login.id}|${place}`);
    return chosen;
  }

  private async allow({ login, sure, note }: Match, where: FocusIdentity, place: string): Promise<void> {
    const key = `${login.id}|${place}`;
    if (this.agreed.has(key)) return;
    const asks = this.deps.rule([{ app: where.app.name, url: where.page?.frame }, { app: where.app.id, url: where.page?.top }]).answer === 'ask';
    if (sure && !asks) return;
    if (this.req.automation) throw stop(`Signing in to ${place} needs your yes. Choose “Always here” once, then this can do it by itself.`);
    const answer = await this.ask({ step: 'allow', place, as: login.username ?? login.title, note });
    if (answer === SIGN_IN_ANSWER.always) await this.deps.vault.allow(login.id, where);
    else if (answer !== SIGN_IN_ANSWER.yes) throw stop('The user did not want to sign in here.', 'stop');
    this.agreed.add(key);
  }

  private async fill(login: ItemView, need: Exclude<Need, { kind: 'new' }>, where: FocusIdentity): Promise<void> {
    const put = async (field: FillRequest['field'], at: IdentityField, enter: boolean) => {
      this.alive();
      const typed = await this.deps.vault.fill({ id: login.id, field, ref: at.ref, hides: at.kind === 'password', where, enter });
      if (typed === 'stopped') throw stop('Something else came in front or the page changed while filling in, so Chute stopped.');
    };
    this.filled.add(`${need.kind}|${placeName(where)}`);
    if (need.kind === 'username') {
      if (!login.username) throw stop('This login has no username.');
      return put('username', need.field, true);
    }
    if (need.kind === 'password') {
      if (!login.hasPassword) throw stop('This login has no password.');
      if (need.user?.empty && login.username) await put('username', need.user, false);
      this.passwordGiven = true;
      return put('password', need.field, true);
    }
    if (login.hasCode) return put('code', need.field, true);
    if (this.req.automation) throw stop('This site asks for a code that only you can give.');
    await this.ask({ step: 'code', place: placeName(where) });
    return put('held', need.field, true);
  }

  /** Waits until the page is another one and stays that way. */
  private async after(before: FocusIdentity): Promise<FocusIdentity> {
    const old = shapeOf(before);
    const refs = new Set(before.fields.filter((f) => f.kind === 'password').map((f) => f.ref));
    let last = '';
    let seen = before;
    for (let waited = 0; waited < SETTLE_MS; waited += LOOK_EVERY) {
      await this.sleep(LOOK_EVERY);
      this.alive();
      const now = await this.deps.identify!().catch(() => null);
      if (!now) continue;
      seen = now;
      const shape = shapeOf(now);
      // The same page with its password field emptied has answered too.
      const refused = shape === old && now.fields.some((f) => refs.has(f.ref) && f.empty);
      if ((shape !== old || refused) && shape === last) return now;
      last = shape;
    }
    // Still the same, with everything still in it.
    if (needOf(seen.fields)?.kind === needOf(before.fields)?.kind && !(await this.userStep())) throw stop('I filled it in, but cannot tell whether it worked.', 'look');
    return this.userStep().then((what) => (what ? this.handOver(seen, what) : seen));
  }

  private async nothingToFill(where: FocusIdentity): Promise<FocusIdentity> {
    const what = await this.userStep();
    if (what) return this.handOver(where, what);
    throw stop(this.filled.size > 0 ? 'I filled it in, but cannot tell whether it worked.' : 'There is no field for a login on this screen.', 'look');
  }

  private async userStep(): Promise<string | undefined> {
    const names = (await this.deps.names()).map((n) => n.name).join('\n');
    return YOURS.find(([sign]) => sign.test(names))?.[1];
  }

  private async handOver(where: FocusIdentity, what: string): Promise<FocusIdentity> {
    if (this.req.automation || ++this.handedOver > 2) throw stop(`${what}: only you can do this step.`);
    await this.ask({ step: 'yours', place: placeName(where), what });
    return this.look();
  }

  private async byHand(place: string, what: string): Promise<undefined> {
    await this.ask({ step: 'yours', place, what });
    return undefined;
  }

  private async viaButton(via?: ItemView['via']): Promise<string | undefined> {
    if (this.viaPressed) return undefined;
    const kinds = via ? [VIA[via]] : Object.values(VIA);
    return (await this.deps.names()).find((n) => (n.role === 'Button' || n.role === 'Hyperlink') && VIA_BUTTON.test(n.name) && kinds.some((k) => k.test(n.name)))?.id;
  }

  private async ask(question: SignInAsk): Promise<string> {
    const answer = await this.req.ask(question);
    this.alive();
    if (answer === CANCEL) throw stop('The user did not want to sign in here.', 'stop');
    await this.req.bringBack();
    return answer;
  }

  private alive(): void {
    if (this.req.signal.aborted) throw new Error('Interrupted');
  }

  private sleep(ms: number): Promise<void> {
    return (this.deps.sleep ?? ((t) => new Promise<void>((r) => setTimeout(r, t))))(ms);
  }
}
