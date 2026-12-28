import { CANCEL, SIGN_IN_ANSWER } from '../../shared/approval';
import { hostFrom, ItemView, VaultState } from '../../shared/identity';
import { Place } from '../../shared/rules';
import { BoundingBox, SignInAsk } from '../../shared/types';
import { FocusIdentity } from '../os/driver';
import type { FillRequest } from './serve';

export interface Control {
  id: string;
  role: string;
  name: string;
  checked?: boolean;
  enabled?: boolean;
  bounds?: BoundingBox;
}

/** The control that was meant, on the screen as it is now: a page can have more than one with the same name. */
export function sameOn<T extends Control>(nodes: T[], what: Pick<Control, 'role' | 'name' | 'bounds'>): T | undefined {
  const far = (n: T) => (n.bounds && what.bounds ? Math.hypot(n.bounds.x - what.bounds.x, n.bounds.y - what.bounds.y) : 0);
  return nodes.filter((n) => n.role === what.role && n.name === what.name).reduce<T | undefined>((best, n) => (best && far(best) <= far(n) ? best : n), undefined);
}

export interface SignInDeps {
  identify?: () => Promise<FocusIdentity | null>;
  /** Names on the screen, after the rules; only to find a "Continue with Google" button or a step for the user. */
  names(): Promise<Control[]>;
  press(what: Pick<Control, 'role' | 'name' | 'bounds'>): Promise<void>;
  rule(places: Place[]): { answer: 'yes' | 'ask' | 'never'; reason?: string };
  vault: {
    state(): Promise<VaultState>;
    logins(): Promise<ItemView[]>;
    fill(r: Omit<FillRequest, 'do'>): Promise<'all' | 'stopped'>;
    allow(id: string, where: FocusIdentity): Promise<void>;
    /** The login works. */
    confirmed(id: string): Promise<void>;
  };
  sleep?(ms: number): Promise<void>;
  /** False once the user said "Not now" to making a vault. */
  offersVault?(): boolean;
}

export interface SignInRequest {
  as?: string;
  /** Somebody other than the owner asks, so every login takes a yes on the screen, each time. */
  guest?: boolean;
  /** Which identity whoever asks usually signs up with. */
  identity?: string;
  automation: boolean;
  /** What was sent where in this task, over all its sign-ins: the same password never goes to the same site twice. */
  given: Set<string>;
  signal: AbortSignal;
  ask(question: SignInAsk): Promise<string>;
  /** Puts the program the user was in back in front; an answer had put Chute there. */
  bringBack(): Promise<void>;
}

export type SignInResult =
  /** `unsure`: the form was sent, but nothing shows that it worked. */
  | { ok: true; as: string; unsure?: true }
  /** `look`: the model may go on and see for itself. `user`: this is up to the user. `stop`: do not try again. */
  | { ok: false; why: string; next: 'look' | 'user' | 'stop'; locked?: boolean };

export const SETTLE_MS = 8000;
export const LOOK_EVERY = 250;

/** How long a form may stay away before that counts as an answer, at the same address and at another one. */
const GONE_FOR = { same: 20, other: 6 };

/** Questions only. "Protected by reCAPTCHA" is a notice that stays. */
const PERSON = /not a robot|geen robot|kein roboter|i am human|are you (a )?human|you are (a )?human|(bent u|ik ben) een mens|(solve|complete|enter|type|los|vul|voer).{0,30}captcha|captcha.{0,20}(characters|tekens|code)|select all (images|squares)/i;
const YOURS: Array<[RegExp, string]> = [
  [PERSON, 'Show that you are a person'],
  [/\b(passkey|security key|toegangssleutel|beveiligingssleutel|passwortschlüssel)/i, 'Confirm with your passkey or security key'],
];
export const ROBOTS = YOURS[0][1];

export const addressOf = (w: FocusIdentity): string => [w.app.id, w.page?.top, w.page?.frame].join('|');
/** Without what is in the fields, for that changes while Chute fills them in. */
export const shapeOf = (w: FocusIdentity | null): string => (w ? `${addressOf(w)}|${w.fields.map((f) => `${f.kind}:${f.ref}`).join()}` : '');
export const placeName = (w: FocusIdentity): string => (w.page && hostFrom(w.page.frame)) || w.app.name;

export class Stop extends Error {
  constructor(readonly result: Extract<SignInResult, { ok: false }>) {
    super(result.why);
  }
}
export const stop = (why: string, next: 'look' | 'user' | 'stop' = 'user', locked?: boolean) => new Stop({ ok: false, why, next, ...(locked && { locked }) });

/** The browser's own offer to keep the password. It lies over the page, and shows the username. The vault has it already. */
const OFFER = /^(save|update) (your )?password|save this password|wachtwoord (opslaan|bijwerken|bewaren)|passwort (speichern|aktualisieren)|enregistrer (le|ce|votre) mot de passe|guardar (la )?contraseña/i;
/** Never "Never": that would be for good. */
const NO_THANKS = /^(no,? thanks|not now|nee,? bedankt|niet nu|nein,? danke|jetzt nicht|nicht jetzt|non,? merci|pas maintenant|no,? gracias|ahora no)$/i;

/** Between two pages a browser has no address for a moment. That says nothing about where it is going. */
export const between = (w: FocusIdentity): boolean => w.app.browser && (!w.page || /^$|^unknown:|^about:blank$/.test(w.page.top));

/** Going through the pages of a site for the user: looking, asking, and leaving to the user what is theirs. */
export abstract class Walk {
  protected handedOver = 0;

  constructor(protected deps: SignInDeps, protected req: SignInRequest) {}

  protected async begin(): Promise<FocusIdentity> {
    if (!this.deps.identify) throw stop('On this desktop Chute cannot tell for certain where it types, so it fills in nothing. Copy the password from Accounts.');
    return this.look();
  }

  /** Before anything else on every page, so a jump to another site starts from nothing. */
  protected check(where: FocusIdentity): void {
    const urls = where.page ? [where.page.top, where.page.frame] : [undefined];
    const verdict = this.deps.rule(urls.flatMap((url) => [{ app: where.app.name, url }, { app: where.app.id, url }]));
    if (verdict.answer === 'never') throw stop(`The user's rules do not allow this. ${verdict.reason ?? ''}`.trim(), 'stop');
  }

  /** What is on the screen, without the browser's offer to keep the password. */
  protected async clear(): Promise<Control[]> {
    const nodes = await this.deps.names();
    const no = nodes.some((n) => OFFER.test(n.name.trim())) ? nodes.find((n) => n.role === 'Button' && NO_THANKS.test(n.name.trim())) : undefined;
    if (!no) return nodes;
    // It may have gone by itself.
    await this.deps.press(no).catch(() => undefined);
    await this.sleep(LOOK_EVERY);
    return this.deps.names();
  }

  protected async look(): Promise<FocusIdentity> {
    let last: FocusIdentity | undefined;
    for (let i = 0; i < 12; i++) {
      if (i >= 4 && !last) break;
      this.alive();
      const seen = await this.deps.identify!().catch(() => undefined);
      if (seen && !between(seen)) return seen;
      last = seen ?? last;
      // A window of the browser itself in front has no address either.
      if (last && i % 4 === 3) await this.clear();
      if (seen === null) await this.req.bringBack();
      await this.sleep(LOOK_EVERY);
    }
    if (last) return last;
    throw stop('Chute cannot read this window, so it fills in nothing.');
  }

  protected async openVault(place: string): Promise<ItemView[] | undefined> {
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

  protected async userStep(): Promise<string | undefined> {
    const nodes = await this.deps.names();
    // A box the user has ticked is answered.
    const answered = nodes.some((n) => n.role === 'CheckBox' && n.checked && PERSON.test(n.name));
    const names = nodes.map((n) => (n.role === 'Edit' && /captcha/i.test(n.name) ? 'Enter the captcha' : n.name)).filter((n) => !(answered && PERSON.test(n))).join('\n');
    return YOURS.find(([sign]) => sign.test(names))?.[1];
  }

  protected async handOver(where: FocusIdentity, what: string): Promise<FocusIdentity> {
    if (this.req.automation || ++this.handedOver > 2) throw stop(`${what}: only you can do this step.`);
    await this.ask({ step: 'yours', place: placeName(where), what });
    return this.look();
  }

  /** Many forms go away while they wait for the site. The page that asks again after all, or undefined when it stays gone. */
  protected async returns(where: FocusIdentity, sentFrom: string, asks: (now: FocusIdentity) => boolean): Promise<FocusIdentity | undefined> {
    for (let i = addressOf(where) === sentFrom ? GONE_FOR.same : GONE_FOR.other; i > 0; i--) {
      await this.sleep(LOOK_EVERY);
      this.alive();
      const now = await this.deps.identify!().catch(() => null);
      if (now && !between(now) && asks(now)) return this.look();
    }
    return undefined;
  }

  protected async byHand(place: string, what: string): Promise<undefined> {
    await this.ask({ step: 'yours', place, what });
    return undefined;
  }

  protected async ask(question: SignInAsk): Promise<string> {
    const answer = await this.req.ask(question);
    this.alive();
    if (answer === CANCEL) throw stop('The user did not want this.', 'stop');
    await this.req.bringBack();
    return answer;
  }

  protected alive(): void {
    if (this.req.signal.aborted) throw new Error('Interrupted');
  }

  protected sleep(ms: number): Promise<void> {
    return (this.deps.sleep ?? ((t) => new Promise<void>((r) => setTimeout(r, t))))(ms);
  }
}
