import { A11ySnapshot } from '../../shared/types';

const BALANCE = /\b((account|available|current|card) balance|(beschikbaar|huidig|totaal) saldo|saldo|kontostand|solde (disponible|du compte)|saldo disponible)\b/i;
const AMOUNT = /(€|\$|£|\b(eur|usd|gbp|chf)\b)\s?-?\d|\d[.,]\d{2}\s?(€|eur\b)/i;
const IBAN = /\b[A-Z]{2}\d{2}(\s?[A-Z0-9]{4}){2,7}(\s?[A-Z0-9]{1,4})?\b/;
const CARD_NUMBER = /\b(card ?number|kaartnummer|kartennummer|numéro de carte|número de tarjeta)\b/i;
const CARD_CODE = /\b(cvc|cvv|security code|beveiligingscode|expiry|expiration|vervaldatum|prüfnummer)\b/i;

/** Is this a bank account or a payment form? Decided here, on this computer, before a model sees any of it. */
export function looksLikeMoney(s: A11ySnapshot): boolean {
  const texts = [s.windowTitle, ...s.nodes.flatMap((n) => [n.name, n.value ?? ''])];
  const count = (re: RegExp) => texts.filter((t) => re.test(t)).length;
  const amounts = count(AMOUNT);
  return (count(BALANCE) > 0 && amounts >= 2) || (count(IBAN) > 0 && amounts >= 3) || (count(CARD_NUMBER) > 0 && count(CARD_CODE) > 0);
}
