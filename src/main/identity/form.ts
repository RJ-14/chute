import { Person, PersonKey, Slot } from '../../shared/person';
import { BoundingBox } from '../../shared/types';
import { IdentityField } from '../os/driver';

/** The names of fields, in the languages of common sites. The first that fits counts, so the narrow ones come first. */
const SLOTS: Array<[Slot, RegExp]> = [
  ['email', /e-?mail|courriel|correo/i],
  ['handle', /user ?name|gebruikersnaam|benutzername|nom d.utilisateur|nombre de usuario|nickname|bijnaam|screen ?name|display ?name|weergavenaam|\bhandle\b/i],
  ['day', /^(birth ?)?(day|dag|tag|jour|día|dd)$|day of birth|birth ?day.*\bday\b/i],
  ['month', /^(birth ?)?(month|maand|monat|mois|mes|mm)$|month of birth/i],
  ['year', /^(birth ?)?(year|jaar|jahr|année|año|yyyy|jjjj)$|year of birth|geboortejaar/i],
  ['birthday', /^(?!.*(place|country|city|plaats|land|ort\b|lieu|lugar)).*(birth|geboorte|geburts|naissance|nacimiento|\bdob\b)/i],
  ['phone', /phone|telefoon|mobile|mobiel|\bgsm\b|telefon|handy|téléphone|teléfono|móvil/i],
  ['given', /first ?name|given ?name|voornaam|vorname|prénom|^nombre$/i],
  ['family', /last ?name|family ?name|surname|achternaam|nachname|familienname|nom de famille|apellido/i],
  ['company', /company|organi[sz]ation|bedrijf|firma|unternehmen|entreprise|empresa/i],
  ['postal', /zip|post ?(al )?code|postleitzahl|\bplz\b|code postal|código postal/i],
  ['houseNumber', /house ?(number|no)|huisnummer|hausnummer/i],
  ['streetName', /^(street( name)?|straat(naam)?|straße|strasse|rue|calle)$/i],
  ['street', /address|adres|adresse|dirección|street/i],
  ['city', /\bcity\b|town|plaats|woonplaats|stad\b|\bort\b|stadt|ville|ciudad/i],
  ['country', /country|\bland\b|pays|país/i],
  ['name', /^(your |full |je |volledige )?(name|naam)\b|full ?name|volledige naam|vollständiger name|^nom( complet)?$/i],
];
const CODE = /\b(code|otp|token|verification|verificatie|bevestigings|einmal|pin)\b/i;
const NOT_FOR_US = /search|zoek|suche|recherche|buscar|coupon|promo|referral|voucher|kortingscode|optional|optioneel|card ?number|cvc|cvv|iban|kaartnummer|expiry/i;
const MONEY = /card ?number|cvc|cvv|iban|kaartnummer|kreditkarte|expiry|vervaldatum/i;
/** A phone number with its country in another field. */
const PREFIX = /country code|landcode|dial(ling)? code|ländervorwahl/i;

const BORN = { city: 1, country: 1, street: 1 };

export interface Form {
  slots: Array<{ field: IdentityField; slot: Slot }>;
  passwords: IdentityField[];
  code?: IdentityField;
  /** Empty fields nobody here knows the meaning of. */
  unknown: IdentityField[];
  /** It asks for a card or an account number. */
  money: boolean;
}

export function readForm(fields: IdentityField[]): Form {
  const form: Form = { slots: [], passwords: [], unknown: [], money: fields.some((f) => MONEY.test(f.name)) };
  const boxes = fields.filter((f) => f.empty && f.kind === 'text' && f.bounds.width <= 90);
  // Six small boxes in a row are for a code; day, month and year have names.
  if (boxes.length >= 4 && boxes.length <= 8 && boxes.every((b) => Math.abs(b.bounds.y - boxes[0].bounds.y) < 8)) return { ...form, code: boxes[0] };
  for (const field of fields) {
    const slot = SLOTS.find(([, name]) => name.test(field.name))?.[0];
    if (field.kind === 'password') form.passwords.push(field);
    else if (NOT_FOR_US.test(field.name) || PREFIX.test(field.name) || NEWS.test(field.name)) continue;
    // Where somebody was born is not where they live.
    else if (slot && slot in BORN && /birth|geboorte|geburts|naissance|nacimiento/i.test(field.name)) field.empty && form.unknown.push(field);
    else if (slot && !(CODE.test(field.name) && (slot === 'email' || slot === 'phone'))) form.slots.push({ field, slot });
    else if (CODE.test(field.name)) form.code ??= field;
    else if (field.empty) form.unknown.push(field);
  }
  return form;
}

/** "Damrak 1a": the number is what follows the last word. */
const ADDRESS = /^(.*?)[\s,]+(\d+\s*\S*(?:\s?[-/]\s?\S+)?)$/;

export function valueFor(slot: Slot, p: Person, field = ''): string | undefined {
  const [year, month, day] = (p.birthday ?? '').split('-');
  switch (slot) {
    case 'name': return [p.given, p.family].filter(Boolean).join(' ') || undefined;
    case 'day': return day && String(Number(day));
    case 'month': return month && String(Number(month));
    case 'year': return year || undefined;
    case 'birthday': {
      if (!day) return undefined;
      if (/yyyy.?mm.?dd|jjjj.?mm.?dd/i.test(field)) return p.birthday;
      return /mm.?dd/i.test(field) ? `${month}/${day}/${year}` : `${day}-${month}-${year}`;
    }
    case 'streetName': return ADDRESS.exec(p.street ?? '')?.[1] ?? p.street;
    case 'houseNumber': return ADDRESS.exec(p.street ?? '')?.[2];
    case 'handle': return undefined;
    default: return p[slot as PersonKey];
  }
}

/** Boxes and buttons are found by their words, and only within the page the user agreed to. */
export const TERMS = /\b(terms|conditions|privacy|voorwaarden|agb|nutzungsbedingungen|datenschutz|conditions générales|condiciones)\b/i;
export const NEWS = /news ?letter|\boffers\b|marketing|promotion|updates (from|by|about)|tips and|nieuwsbrief|aanbiedingen|angebote|partners|contacted|commerci|advertis|profiling|profilering|(receive|ontvangen|erhalten|recevoir|recibir)\b.*(e-?mail|sms|news|messages|berichten)|ontvangen van/i;
/** A yes to something, without saying to what. */
export const AGREE = /\b(agree|accept|consent|akkoord|accepteer|toestemming|einverstanden|akzeptiere|accepte|acepto)\b|\b1[368]\b.*(older|over|ouder|jaar|älter|jahre)/i;

const MAKE = "sign ?up|create( an| your| my)?( free)? account|register|join( now| free)?|get started|agree (and|&) .*|account (aan)?maken|registreren|registreer|aanmelden|maak .*account.*|konto erstellen|registrieren|s.inscrire|créer .*compte|crear cuenta|registrarse";
const NEXT = 'continue|next|submit|verder|volgende|doorgaan|weiter|continuer|suivant|continuar|siguiente|verify|confirm|verifiëren|bevestigen|bestätigen';
const LOG_IN = 'sign ?in|log ?in|inloggen|anmelden|einloggen|se connecter|iniciar sesión';
const words = (...w: string[]) => new RegExp(`^(${w.join('|')})$`, 'i');
const SENDS_LOGIN = words(LOG_IN, NEXT, 'aanmelden');
const MAKES = words(MAKE), GOES_ON = words(MAKE, NEXT), LOGS_IN = words(LOG_IN), MAKES_OR_LOGS_IN = words(MAKE, LOG_IN);
const BY_OTHERS = /google|apple|facebook|microsoft|github|linkedin/i;

interface Pressable {
  role: string;
  name: string;
  enabled?: boolean;
  bounds?: BoundingBox;
}
/** A gap this high ends a form; what comes after it is another one, such as for a newsletter. */
const GAP = 200;

/** Where the form ends: its last field, counted from the password when there is one. */
function endOf(fields: IdentityField[]): BoundingBox | undefined {
  const down = [...fields].sort((a, b) => a.bounds.y - b.bounds.y);
  let at = Math.max(0, down.map((f) => f.kind).lastIndexOf('password'));
  while (down[at + 1] && down[at + 1].bounds.y - down[at].bounds.y - down[at].bounds.height < GAP) at++;
  return down[at]?.bounds;
}

/** The first button with such words after the last field: a header may have the same one, and a form at the bottom another. */
function buttonOf<T extends Pressable>(nodes: T[], fields: IdentityField[], fits: RegExp): T | undefined {
  const end = endOf(fields);
  const far = ({ bounds: b }: T): number => {
    if (!b || !end) return 0;
    const down = b.y + b.height / 2 - (end.y + end.height / 2);
    const aside = Math.max(0, b.x - (end.x + end.width), end.x - (b.x + b.width));
    return aside + (down > -end.height ? Math.abs(down) : 10_000 - down);
  };
  return nodes.filter((n) => n.role === 'Button' && fits.test(n.name.trim()) && !BY_OTHERS.test(n.name)).reduce<T | undefined>((best, n) => (best && far(best) < far(n) ? best : n), undefined);
}

/** What sends this form. Undefined when that button cannot be pressed: another one is never what was meant. */
export function submitOf<T extends Pressable>(nodes: T[], fields: IdentityField[] = []): T | undefined {
  const button = buttonOf(nodes, fields, GOES_ON);
  return button?.enabled === false ? undefined : button;
}

/** The button that sends a login. Undefined when it cannot be pressed: the site may be busy with it. */
export function logInOf<T extends Pressable>(nodes: T[], fields: IdentityField[]): T | undefined {
  const button = buttonOf(nodes, fields, SENDS_LOGIN);
  return button?.enabled === false ? undefined : button;
}

/** A page to sign in on, perhaps with a way to the page for a new account. */
export function isForSigningIn(form: Form, nodes: Pressable[]): boolean {
  if (form.passwords.length !== 1 || !form.slots.every((s) => s.slot === 'email' || s.slot === 'handle')) return false;
  const button = buttonOf(nodes, [...form.slots.map((s) => s.field), ...form.passwords], MAKES_OR_LOGS_IN);
  return button !== undefined && LOGS_IN.test(button.name.trim()) && !MAKES.test(button.name.trim());
}

export const MAIL_SENT = /(check|verify|confirm|open) your (e-?mail|inbox)|we(['’]ve| have)? (just )?(sent|emailed)|(mail|link|message) (has been|was) sent|(click|follow|open) (on )?the link in|(confirmation|activation|verification) (link|e-?mail)|(bevestig|controleer|bekijk|check|open) (je|uw) (e-?mail|inbox)|hebben (je|u) een e?-?mail|(mail|link|bericht) (is )?(verstuurd|verzonden|gestuurd)|klik op de link in|e-?mail bestätigen|bestätigungs-?(mail|link)|link in der e-?mail/i;
/** The page says that it did not work. */
export const FAILED = /already (in use|exists|registered|taken|been used)|went wrong|try again|\b(error|failed|invalid|expired)\b|could ?n[o'’]t|unable to|al in gebruik|bestaat al|ging (er )?(iets )?(mis|fout)|probeer (het )?opnieuw|ongeldig|verlopen|mislukt|\bfout\b|bereits (vergeben|registriert|verwendet)|fehler|ungültig|abgelaufen|déjà utilisé|erreur|ya está en uso/i;
/** The page says that a login is wrong. */
export const REFUSED = new RegExp(`${FAILED.source}|\\b(incorrect|wrong (password|user|e-?mail)|not (match|recogni[sz]ed)|too many|locked|blocked|onjuist|incorrecte?|verkeerd|geblokkeerd|falsch|gesperrt)\\b`, 'i');
/** What one only sees with an account. */
export const SIGNED_IN = /\b(log|sign) ?out\b|\b(uitloggen|afmelden|abmelden|ausloggen|déconnexion|cerrar sesión|welcome|welkom|willkommen|bienvenue|bienvenid[oa])\b|account (is |has been |was |wurde |werd )?(created|ready|aangemaakt|gemaakt|erstellt)|my account|mijn account|mein konto|mon compte|mi cuenta/i;
export const BY_PHONE = /\bsms\b|text message|texted|to your phone|phone number ending|sms-?bericht|naar (je|uw) telefoon|mobiele nummer/i;
