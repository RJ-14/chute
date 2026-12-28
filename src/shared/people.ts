import type { AgentQuestion, AppSettings, MemoryItem, TtsProviderId } from './types';

/** Somebody who talks to Chute. The first one is the owner, whose language and voice are in the settings. */
export interface Member {
  id: string;
  name: string;
  language?: string;
  ttsProvider?: TtsProviderId;
  ttsVoice?: string;
  ttsRate?: number;
  /** Who they are when an account is made; the details stay in the vault. */
  identity?: { id: string; label: string };
  createdAt: number;
}
export type MemberInput = Partial<Omit<Member, 'id' | 'createdAt'>> & { id?: string };

export const OWNER = 'owner';
/** A voice Chute does not know. */
export const UNKNOWN = 'unknown';
/** A memory for everybody. */
export const SHARED = 'shared';

/** Who asked for something, as the engine sees it. */
export interface Asker {
  id: string;
  name: string;
  owner: boolean;
}

export interface PeopleState {
  members: Member[];
  /** Chosen by hand: what is typed is theirs, until the computer locks or Chute stops. */
  byHand: string | null;
}

/** For a sentence about somebody. */
export const nameOf = (members: Member[], id: string): string =>
  id === OWNER ? members.find((m) => m.id === OWNER)?.name || 'you' : id === UNKNOWN ? 'somebody Chute does not know' : (members.find((m) => m.id === id)?.name ?? 'somebody Chute does not know');

/** Own and shared; somebody unknown only gets what is shared. */
export const ofScope = (memory: Pick<MemoryItem, 'of'>, whose: string): boolean => memory.of === SHARED || (memory.of ?? OWNER) === whose;

/** How Chute talks to this person. */
export function speechOf(settings: AppSettings, members: Member[], who?: string): Pick<AppSettings, 'ttsProvider' | 'ttsVoice' | 'ttsRate' | 'voiceLanguage'> {
  const m = who && who !== OWNER ? members.find((x) => x.id === who) : undefined;
  return {
    ttsProvider: (m?.ttsVoice && m.ttsProvider) || settings.ttsProvider,
    ttsVoice: m?.ttsVoice || settings.ttsVoice,
    ttsRate: m?.ttsRate ?? settings.ttsRate,
    voiceLanguage: m?.language || settings.voiceLanguage,
  };
}

/**
 * Whether these spoken words may answer the question. `speaker` is nothing while Chute does not recognize voices.
 * A yes about a permission or an approval counts only from the owner, in the owner's own task; otherwise it takes the screen.
 */
export function mayAnswer(question: Pick<AgentQuestion, 'leave' | 'by'>, speaker?: string): boolean {
  const asker = question.by ?? OWNER;
  if (question.leave) return asker === OWNER && (speaker ?? OWNER) === OWNER;
  return speaker === undefined || speaker === OWNER || speaker === asker;
}
