/** A stretch of speech without a real pause, two seconds of speech at most. Times are in ms since the microphone opened. */
export interface Piece {
  n: number;
  from: number;
  to: number;
  /** More may follow. */
  open: boolean;
  /** How much of it is speech. */
  spoken: number;
  /** How much it sounds like each known voice, from -1 to 1. Not there while it is too short to say. */
  scores?: Record<string, number>;
}
/** One second of speech, half of it also in the one before: to find where one voice goes over in another. */
export interface Part {
  from: number;
  to: number;
  scores: Record<string, number>;
}
export interface Update {
  /** Everything up to here has been listened to. */
  at: number;
  /** Only what is new or changed. */
  pieces: Piece[];
  parts?: Part[];
}

/** A silence this long ends a piece. */
export const PAUSE_MS = 350;
export const PIECE_MS = 2000;
/** Shorter says nothing about whose voice it is. */
export const LEAST_MS = 500;
/** Chute's own voices, from the loudspeaker. Known, and nobody. */
const CHUTE = 'chute:';
export const chuteVoice = (voice: string): string => CHUTE + voice;
export const isChute = (id: string): boolean => id.startsWith(CHUTE);

/** What one sample for a voice profile is like. */
export interface Examined {
  /** Ms of speech in it. */
  spoken: number;
  /** How loud the speech is and what is between the words, in dB below the loudest there can be. */
  level: number;
  between: number;
  /** The part of the sound that was louder than the microphone can take. */
  clipped: number;
  /** How much the first half sounds like the second. */
  halves: number;
  print: Float32Array;
}

export const LEAST_SAMPLE_MS = 2000;
export type Trouble = 'short' | 'soft' | 'loud' | 'noisy' | 'other';
export const TROUBLE: Record<Trouble, string> = {
  short: 'That was too short. Read the whole sentence at your normal speed.',
  soft: 'That was too soft. Come a bit closer, or talk louder.',
  loud: 'That was too loud. Move back a little.',
  noisy: 'There was too much other sound. Turn off what plays, or go somewhere quieter.',
  other: 'This sounded like another voice. Make sure only you are talking.',
};

/** Whether this can be in a profile, next to what is in it already. `easy`: it is meant to be softer or further away than usual. */
export function troubleWith(e: Examined, likeTheRest = 1, easy = false): Trouble | undefined {
  if (e.spoken < LEAST_SAMPLE_MS) return 'short';
  if (e.clipped > 0.002) return 'loud';
  if (e.level < (easy ? -68 : -58)) return 'soft';
  if (e.level - e.between < (easy ? 6 : 12)) return 'noisy';
  return e.halves < 0.3 || likeTheRest < 0.4 ? 'other' : undefined;
}

/** How well a voice is known. */
export interface KnownVoice {
  seconds: number;
  madeAt: number;
  /** How many moments were learned during use. */
  learned?: number;
  /** In which situations samples were added. */
  samples?: string[];
}

/** Situations in which a voice sounds different. */
export const SITUATIONS: Array<{ id: string; title: string; hint: string }> = [
  { id: 'microphone', title: 'With another microphone', hint: 'Plug it in or choose it in your system first, then read at your normal speed.' },
  { id: 'soft', title: 'Softly', hint: 'As you talk when somebody is asleep.' },
  { id: 'far', title: 'From across the room', hint: 'Start it, walk to the place you often talk from, and read from there.' },
  { id: 'cold', title: 'With a cold', hint: 'Or on another day when your voice sounds different.' },
];
export const SITUATION_SENTENCES = 2;

export interface VoiceState {
  /** The user turned recognition on. */
  on: boolean;
  /** False where the system encrypts nothing: then Chute keeps no voices. */
  canKeep: boolean;
  model: 'none' | 'getting' | 'ready';
  percent?: number;
  problem?: string;
  /** The part that takes one voice out of others. cannot: not on this computer. */
  separator: 'cannot' | 'none' | 'getting' | 'ready';
  /** Of whom there is a profile. Never what is in it. */
  profiles: Record<string, KnownVoice>;
}
/** Recognition works: it is on and there is a voice to recognize. */
export const recognizes = (v: VoiceState): boolean => v.on && Object.keys(v.profiles).length > 0;

/** The same words, with and without what the browser does to sound: a profile has to know both. */
export interface Sample {
  bare: Float32Array;
  standard: Float32Array;
}
export type VoiceRequest =
  | { do: 'state' }
  | { do: 'getModel' }
  | { do: 'getSeparator' }
  /** One sentence. Next to it what was good before, or `adding` to the profile of this member. */
  | { do: 'examine'; sample: Sample; earlier: Sample[]; adding?: string }
  | { do: 'save'; member: string; samples: Sample[] }
  | { do: 'addSample'; member: string; about: string; samples: Sample[] }
  | { do: 'forget'; member: string }
  /** This turn was all by this member. `later`: only when they say so, with `agreed`. */
  | { do: 'learn'; turn: string; member: string; later?: boolean }
  | { do: 'agreed'; turn: string }
  | { do: 'forgetLearned'; member: string }
  | { do: 'removeAll' }
  /** `trying`: also while recognition is off, for the page that makes a profile. */
  | { do: 'open'; turn: string; trying?: boolean }
  | { do: 'finish'; turn: string }
  /** From this moment of the turn on, take the voice of this member out of the others. */
  | { do: 'separate'; turn: string; member: string; from: number }
  | { do: 'finishSeparated'; turn: string }
  /** The sound of that voice, only these parts. */
  | { do: 'separated'; turn: string; parts: Array<[from: number, to: number]> }
  | { do: 'close'; turn: string }
  /** What Chute's own voice sounds like. */
  | { do: 'own'; voice: string; samples: Float32Array };
export type VoiceReply = { ok: true; state?: VoiceState; update?: Update; trouble?: Trouble; sound?: Float32Array } | { ok: false; error: string };

/** What the page hears while somebody talks. Without an update: recognition broke, and nothing more follows. */
export interface VoiceHeard {
  turn: string;
  update?: Update;
  /** The same for the voice that is taken out of the others. null: that does not work, this time. */
  separated?: Update | null;
}
