import { SIGN_IN_ANSWER } from '../../shared/approval';
import { hostFrom, ItemView } from '../../shared/identity';
import { FocusIdentity, IdentityField } from '../os/driver';
import { Match, matching } from './match';
import { logInOf, NEWS, REFUSED } from './form';
import { addressOf, between, Control, LOOK_EVERY, placeName, ROBOTS, SETTLE_MS, shapeOf, SignInDeps, SignInRequest, SignInResult, Stop, stop, Walk } from './pages';
import type { FillRequest } from './serve';

export type { SignInDeps, SignInRequest, SignInResult } from './pages';

const PAGES = 6;
/** Enter gets this long to do something, before the button of the form is pressed. */
const ENTER_MS = 2000;

const CODE = /\b(code|otp|2fa|mfa|token|verification|authenticator|one.?time|eenmalig|verificatie|bevestigings|einmal|pincode|digit|cijfer|ziffer)/i;
const PASS = /pass ?word|passwort|wachtwoord|mot de passe|contraseña|password/i;
const NAME = /e-?mail|user ?name|gebruikersnaam|benutzername|account|apple id|phone|telefoon|login|log ?in|sign ?in|inlog|identifiant|usuario/i;
const SEARCH = /search|zoek|suche|recherche|buscar/i;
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

/** The field above the password, or left of it. The order in which a program lists its fields says nothing about where they are. */
function userField(fields: IdentityField[], secret: IdentityField): IdentityField | undefined {
  const up = (f: IdentityField) => secret.bounds.y - f.bounds.y;
  const fits = fields.filter((f) => f.kind !== 'password' && !SEARCH.test(f.name) && !NEWS.test(f.name) && (up(f) > 8 || (up(f) > -8 && f.bounds.x <= secret.bounds.x)) && up(f) < (NAME.test(f.name) ? 600 : 200));
  return fits.reduce<IdentityField | undefined>((best, f) => (best && up(best) < up(f) ? best : f), undefined);
}

/** What this page asks for, from its fields. The words are only hints: where something may go was decided before. */
export function needOf(fields: IdentityField[]): Need | undefined {
  const secret = fields.filter((f) => f.kind === 'password');
  const boxes = fields.filter((f) => f.empty && f.bounds.width <= 90);
  if (boxes.length >= 4 && boxes.length <= 8 && boxes.every((b) => b.kind === boxes[0].kind && Math.abs(b.bounds.y - boxes[0].bounds.y) < 8)) return { kind: 'code', field: boxes[0] };
  const coded = fields.find((f) => CODE.test(f.name) && !PASS.test(f.name));
  if (secret.length > 1) return { kind: 'new' };
  if (secret.length === 1) {
    if (secret[0] === coded) return { kind: 'code', field: coded };
    return { kind: 'password', field: secret[0], user: userField(fields.filter((f) => f !== coded), secret[0]) };
  }
  if (coded) return { kind: 'code', field: coded };
  const plain = fields.filter((f) => !SEARCH.test(f.name) && !NEWS.test(f.name));
  return plain.length === 1 && NAME.test(plain[0].name) ? { kind: 'username', field: plain[0] } : undefined;
}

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

class Attempt extends Walk {
  private login?: ItemView;
  /** Where the user said yes, in this sign-in. */
  private agreed = new Set<string>();
  /** Each kind once in one place, so a wrong password never locks an account. */
  private filled = new Set<string>();
  /** Where the password went, as soon as it did. */
  private sentFrom?: string;
  private viaPressed = false;

  async go(): Promise<SignInResult> {
    let where = await this.begin();
    for (let page = 0; page < PAGES; page++) {
      this.check(where);
      const need = needOf(where.fields);
      if (need?.kind === 'new') throw stop('This page asks for a new password. Chute does not choose one by itself.');
      const button = need ? undefined : await this.viaButton();
      if (!need && !button) {
        // Only a check for robots here: many pages one sees after signing in offer to make a passkey.
        const robots = (await this.userStep()) === ROBOTS;
        if (!robots && this.sentFrom && this.belongs(where)) {
          const again = await this.returns(where, this.sentFrom, (now) => !['username', undefined].includes(needOf(now.fields)?.kind));
          if (again) {
            where = again;
            continue;
          }
          await this.clear();
          if (this.login!.unconfirmed) await this.deps.vault.confirmed(this.login!.id);
          return { ok: true, as: masked(this.login?.username) };
        }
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
      where = await this.after(now, need !== undefined && need.kind !== 'code');
    }
    throw stop('I filled it in, but cannot tell whether it worked.', 'look');
  }

  private belongs(where: FocusIdentity): boolean {
    return Boolean(this.login) && matching([this.login!], where).matches.length > 0;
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
    if (sure && !asks && !this.req.guest) return;
    if (this.req.automation) throw stop(`Signing in to ${place} needs your yes. Choose “Always here” once, then this can do it by itself.`);
    const answer = await this.ask({ step: 'allow', place, as: login.username ?? login.title, note, ...(this.req.guest && { once: true as const }) });
    if (answer === SIGN_IN_ANSWER.always && !this.req.guest) await this.deps.vault.allow(login.id, where);
    else if (answer !== SIGN_IN_ANSWER.yes && answer !== SIGN_IN_ANSWER.always) throw stop('The user did not want to sign in here.', 'stop');
    this.agreed.add(key);
  }

  private async fill(login: ItemView, need: Exclude<Need, { kind: 'new' }>, where: FocusIdentity): Promise<void> {
    const put = async (field: FillRequest['field'], at: IdentityField, enter: boolean) => {
      this.alive();
      const typed = await this.deps.vault.fill({ id: login.id, field, ref: at.ref, hides: at.kind === 'password', where, enter });
      if (typed === 'stopped') throw stop('Something else came in front or the page changed while filling in, so Chute stopped.');
    };
    const once = `${login.id}|${need.kind}|${placeName(where)}`;
    if ((need.kind === 'password' || (need.kind === 'code' && login.hasCode)) && this.req.given.has(once)) throw stop(`This ${need.kind} was already given to ${placeName(where)} a moment ago, and the site asks for it again. Chute does not send it twice.`, 'stop');
    this.req.given.add(once);
    this.filled.add(`${need.kind}|${placeName(where)}`);
    if (need.kind === 'username') {
      if (!login.username) throw stop('This login has no username.');
      return put('username', need.field, true);
    }
    if (need.kind === 'password') {
      if (!login.hasPassword) throw stop('This login has no password.');
      if (need.user?.empty && login.username) await put('username', need.user, false);
      this.sentFrom = addressOf(where);
      return put('password', need.field, true);
    }
    if (login.hasCode) return put('code', need.field, true);
    if (this.req.automation) throw stop('This site asks for a code that only you can give.');
    await this.ask({ step: 'code', place: placeName(where) });
    return put('held', need.field, true);
  }

  /** Waits until the page is another one and stays that way. With `button`, that is pressed when Enter does nothing. */
  private async after(before: FocusIdentity, button: boolean): Promise<FocusIdentity> {
    const old = shapeOf(before);
    const refs = new Set(before.fields.filter((f) => f.kind === 'password').map((f) => f.ref));
    let last = '';
    let seen = before;
    let said: Set<string> | undefined;
    for (let waited = 0; waited < SETTLE_MS; waited += LOOK_EVERY) {
      await this.sleep(LOOK_EVERY);
      this.alive();
      const now = await this.deps.identify!().catch(() => null);
      if (!now || between(now)) continue;
      seen = now;
      const shape = shapeOf(now);
      // The same page with its password field emptied has answered too.
      const refused = shape === old && now.fields.some((f) => refs.has(f.ref) && f.empty);
      if ((shape !== old || refused) && shape === last) return now;
      last = shape;
      if (!button || shape !== old) continue;
      const late = waited + LOOK_EVERY >= ENTER_MS;
      if (said && !late) continue;
      const nodes = await this.deps.names();
      const texts = nodes.filter((n) => n.role === 'Text' || n.role === 'Header').map((n) => n.name);
      // Not from before Enter: a browser may still be reading out a new page then.
      if (!late) said = new Set(texts);
      else {
        // A password extension in the browser can keep Enter from the page. New words are an answer: a refused password is not sent again.
        button = false;
        const send = said && texts.every((t) => said!.has(t) && !REFUSED.test(t)) ? logInOf(nodes, now.fields) : undefined;
        if (send) await this.deps.press(send).catch(() => undefined);
      }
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

  private async viaButton(via?: ItemView['via']): Promise<Control | undefined> {
    if (this.viaPressed) return undefined;
    const kinds = via ? [VIA[via]] : Object.values(VIA);
    return (await this.deps.names()).find((n) => (n.role === 'Button' || n.role === 'Hyperlink') && VIA_BUTTON.test(n.name) && kinds.some((k) => k.test(n.name)));
  }
}
