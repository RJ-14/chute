import { Person, PersonKey, Slot } from '../../shared/person';
import { IdentityField } from '../os/driver';

/** The names of fields, in the languages of common sites. The first that fits counts, so the narrow ones come first. */
const SLOTS: Array<[Slot, RegExp]> = [
  ['email', /e-?mail|courriel|correo/i],
  ['handle', /user ?name|gebruikersnaam|benutzername|nom d.utilisateur|nombre de usuario|nickname|bijnaam|screen ?name|display ?name|weergavenaam|\bhandle\b/i],
  ['day', /^(birth ?)?(day|dag|tag|jour|día|dd)$|day of birth|birth ?day.*\bday\b/i],
  ['month', /^(birth ?)?(month|maand|monat|mois|mes|mm)$|month of birth/i],
  ['year', /^(birth ?)?(year|jaar|jahr|année|año|yyyy|jjjj)$|year of birth|geboortejaar/i],
  ['birthday', /birth|geboorte|geburts|naissance|nacimiento|\bdob\b/i],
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
    else if (NOT_FOR_US.test(field.name) || PREFIX.test(field.name)) continue;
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
export const TERMS = /\b(terms|conditions|agree|accept|privacy|voorwaarden|akkoord|ga akkoord|agb|nutzungsbedingungen|datenschutz|conditions générales|condiciones)\b/i;
export const NEWS = /news ?letter|offers|marketing|promotion|updates (from|by|about)|tips and|nieuwsbrief|aanbiedingen|angebote|partners/i;
const GO_ON = /^(sign ?up|create( an| your| my)?( free)? account|register|join( now| free)?|get started|continue|next|submit|agree (and|&) .*|account (aan)?maken|registreren|registreer|aanmelden|maak .*account.*|verder|volgende|doorgaan|konto erstellen|registrieren|weiter|s.inscrire|créer .*compte|continuer|suivant|crear cuenta|registrarse|continuar|siguiente|verify|confirm|verifiëren|bevestigen|bestätigen)$/i;
const BY_OTHERS = /google|apple|facebook|microsoft|github|linkedin/i;

export const submitOf = <T extends { role: string; name: string; enabled?: boolean }>(nodes: T[]): T | undefined =>
  nodes.filter((n) => n.role === 'Button' && n.enabled !== false && GO_ON.test(n.name.trim()) && !BY_OTHERS.test(n.name)).at(-1);

/** A page to sign in on, with a way to the page for a new account. */
export const isForSigningIn = (form: Form, nodes: Array<{ role: string; name: string }>): boolean =>
  form.passwords.length === 1 && form.slots.every((s) => s.slot === 'email' || s.slot === 'handle')
  && nodes.some((n) => n.role === 'Button' && /^(sign ?in|log ?in|inloggen|anmelden|einloggen|se connecter|iniciar sesión)$/i.test(n.name.trim()));

export const MAIL_SENT = /(check|verify|confirm|open) your (e-?mail|inbox)|we('ve| have)? (just )?(sent|emailed)|(bevestig|controleer|bekijk|check) (je|uw) (e-?mail|inbox)|hebben (je|u) een e?-?mail|e-?mail bestätigen|bestätigungs-?mail/i;
export const BY_PHONE = /\bsms\b|text message|texted|to your phone|phone number ending|sms-?bericht|naar (je|uw) telefoon|mobiele nummer/i;
