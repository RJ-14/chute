import type { SttProviderId } from './types';

/** Models that write speech down on this computer. */
export type SpeechModelId = 'moonshine' | 'parakeet';

export interface SpeechModelInfo {
  name: string;
  /** What is downloaded. */
  mb: number;
  languages: string[];
  note: string;
}

export const SPEECH_MODEL: Record<SpeechModelId, SpeechModelInfo> = {
  moonshine: { name: 'Moonshine', mb: 141, languages: ['en'], note: 'English only. Light and quick.' },
  parakeet: {
    name: 'Parakeet',
    mb: 672,
    languages: ['bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'ru', 'uk'],
    note: '25 languages, Dutch too, and better with noise around you. Takes about 1 GB of memory while it is used.',
  },
};
export const SPEECH_MODELS = Object.keys(SPEECH_MODEL) as SpeechModelId[];

export interface ListeningState {
  models: Record<SpeechModelId, 'none' | 'getting' | 'ready'>;
  percent?: number;
  problem?: string;
}

export type ListeningRequest =
  | { do: 'state' }
  | { do: 'get' | 'remove'; model: SpeechModelId }
  /** Somebody is about to talk. */
  | { do: 'warm'; engine: SttProviderId; language?: string }
  | { do: 'sense' | 'close'; turn: string };

export type OwnEngine = 'local-moonshine' | 'local-parakeet';
export const ownModel = (engine?: SttProviderId): SpeechModelId | undefined => (engine === 'local-moonshine' ? 'moonshine' : engine === 'local-parakeet' ? 'parakeet' : undefined);
/** On this computer or a server of the user: no limit, and nothing to pay. */
export const hasNoLimit = (engine?: SttProviderId): boolean => engine === 'local-whisper' || ownModel(engine) !== undefined;

/** Which model can write this language down, the chosen one first. Without a language it can be any. */
export function modelsFor(chosen: SpeechModelId, language?: string): SpeechModelId[] {
  const code = language?.split('-')[0].toLowerCase();
  const order: SpeechModelId[] = chosen === 'moonshine' ? ['moonshine', 'parakeet'] : ['parakeet', 'moonshine'];
  return order.filter((id) => (code ? SPEECH_MODEL[id].languages.includes(code) : id === 'parakeet'));
}

/** How models that take no hint write "Chute" down, when it is the first word. */
const HEARD = "(?:sh[ou]+ts?|shoes?|shutes?|shots?|cho+ts?|chuts?|chutes?|cute|hute|gute|jute|juut|sch?oe?t|shu)";
const NAMED = new RegExp(`^((?:hey|he|hé|hee|hej|hay|hi)[\\s,]+)?${HEARD}(?=[\\s]*[,.!?]|$)`, 'i');
const CALLED = new RegExp(`^(hey|he|hé|hee|hej|hay)[\\s,]+${HEARD}(?=\\s)`, 'i');

/** "Shoot, stop" is "Chute, stop". Only as the first word with a pause after it, or after "hey": "shoot the video" stays. */
export const nameAgain = (text: string): string => text.replace(NAMED, (_all, hey?: string) => (hey ? 'Hey Chute' : 'Chute')).replace(CALLED, 'Hey Chute,');
