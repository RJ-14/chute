import crypto from 'node:crypto';
import { Asker, Member, MemberInput, OWNER, PeopleState, UNKNOWN } from '../../shared/people';
import type { LocalStore } from '../db/store';

const MOST = 20;
const text = (v: unknown, most: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined);

/** Who talks to Chute, and as whom something is asked. Nothing about anybody's voice is in here. */
export class People {
  /** Never saved: it ends when Chute stops. */
  private chosen: string | null = null;
  onChange: (state: PeopleState) => void = () => {};

  constructor(private store: LocalStore) {}

  list(): Member[] {
    const saved = this.store.getSettingValue<Member[]>('people', []);
    return saved.some((m) => m.id === OWNER) ? saved : [{ id: OWNER, name: '', createdAt: 0 }, ...saved];
  }

  state(): PeopleState {
    return { members: this.list(), byHand: this.chosen };
  }

  save(input: MemberInput): Member[] {
    const all = this.list();
    const old = input.id ? all.find((m) => m.id === input.id) : undefined;
    if (input.id && !old) throw new Error('This person is no longer there.');
    if (!old && all.length >= MOST) throw new Error(`Chute can keep ${MOST} people apart.`);
    const name = input.name === undefined ? (old?.name ?? '') : (text(input.name, 40) ?? '');
    if (!name && old?.id !== OWNER) throw new Error('A person needs a name.');
    if (name && all.some((m) => m !== old && m.name.toLowerCase() === name.toLowerCase())) throw new Error(`There already is somebody called ${name}.`);
    const next: Member = { ...old, id: old?.id ?? crypto.randomUUID(), name, createdAt: old?.createdAt || Date.now() };
    for (const key of ['language', 'ttsVoice', 'ttsProvider'] as const) if (key in input) Object.assign(next, { [key]: text(input[key], 200) });
    if ('ttsRate' in input) next.ttsRate = typeof input.ttsRate === 'number' && Number.isFinite(input.ttsRate) ? Math.min(2, Math.max(0.5, input.ttsRate)) : undefined;
    if ('identity' in input) next.identity = input.identity && text(input.identity.id, 100) ? { id: input.identity.id, label: text(input.identity.label, 100) ?? '' } : undefined;
    return this.write(old ? all.map((m) => (m === old ? next : m)) : [...all, next]);
  }

  /** Their memories and what Chute learned from their tasks go along. */
  remove(id: string): Member[] {
    if (id === OWNER) throw new Error('The owner of Chute stays.');
    this.store.forgetMember(id);
    if (this.chosen === id) this.chosen = null;
    return this.write(this.list().filter((m) => m.id !== id));
  }

  choose(id: string | null): void {
    this.chosen = id && id !== OWNER && this.list().some((m) => m.id === id) ? id : null;
    this.onChange(this.state());
  }

  /** `who`: whose voice it was. Nothing when no voice was recognized: then it is whoever was chosen by hand, or the owner. */
  asker(who?: string): Asker {
    const id = who ?? this.chosen ?? OWNER;
    const member = this.list().find((m) => m.id === id);
    if (!member) return { id: UNKNOWN, name: 'Somebody', owner: false };
    return { id, name: member.name || 'The owner', owner: id === OWNER };
  }

  private write(members: Member[]): Member[] {
    this.store.setSettingValue('people', members);
    this.onChange(this.state());
    return members;
  }
}
