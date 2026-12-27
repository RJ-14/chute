/** Somebody the user signs up as, such as "Personal" or "Work". Payment cards are not in here, and Chute never fills them in. */
export interface Person {
  id: string;
  label: string;
  given?: string;
  family?: string;
  email?: string;
  phone?: string;
  /** YYYY-MM-DD */
  birthday?: string;
  street?: string;
  postal?: string;
  city?: string;
  country?: string;
  company?: string;
}
export type PersonInput = Omit<Person, 'id'>;
export const PERSON_KEYS = ['given', 'family', 'email', 'phone', 'birthday', 'street', 'postal', 'city', 'country', 'company'] as const;
export type PersonKey = (typeof PERSON_KEYS)[number];

export const PERSON_WORDS: Record<PersonKey, string> = {
  given: 'First name', family: 'Last name', email: 'Email', phone: 'Phone number', birthday: 'Birthday', street: 'Street and number', postal: 'Postcode', city: 'City', country: 'Country', company: 'Company',
};

/** What one field of a form can want: a detail, or a part or a combination of details. */
export type Slot = PersonKey | 'name' | 'handle' | 'day' | 'month' | 'year' | 'streetName' | 'houseNumber';
export const NEEDS: Record<Slot, PersonKey[]> = {
  given: ['given'], family: ['family'], name: ['given', 'family'], email: ['email'], phone: ['phone'], birthday: ['birthday'], day: ['birthday'], month: ['birthday'], year: ['birthday'],
  street: ['street'], streetName: ['street'], houseNumber: ['street'], postal: ['postal'], city: ['city'], country: ['country'], company: ['company'], handle: [],
};

/** Mailbox for confirmation codes. The password stays in the vault. */
export interface MailboxView {
  id: string;
  address: string;
  host: string;
}
