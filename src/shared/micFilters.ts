/** Up to here the browser takes out noise, above it we do. Both together cost words: a speech engine got 15% wrong with a fan on, instead of 11%. */
export const BROWSER_NOISE = 0.4;

/** How the sound of a microphone is changed before anybody listens to it. */
export interface FilterShape {
  /** Takes out what the loudspeaker plays. */
  echo: boolean;
  /** Everything below this many Hz goes. 0 leaves it. */
  rumble: number;
  /** The rest goes from 0, nothing, to 1, all it can do. */
  clarity: number;
  hiss: number;
  /** How much what is softer than the user is turned down between words. */
  background: number;
  noise: number;
  evenness: number;
  /** Decibels on top. */
  volume: number;
}

export interface MicFilter {
  id: string;
  name: string;
  note: string;
  /** none: the bare microphone. standard: what the browser does by itself. */
  shape: FilterShape | 'none' | 'standard';
}
export interface OwnFilter {
  id: string;
  name: string;
  shape: FilterShape;
}
export interface MicSettings {
  /** For a microphone without a choice of its own. */
  micFilter: string;
  /** By the name of the microphone. */
  micFilters: Record<string, string>;
  ownFilters: OwnFilter[];
}

export const MIC_DEFAULTS: MicSettings = { micFilter: 'standard', micFilters: {}, ownFilters: [] };

const NOTHING: FilterShape = { echo: true, rumble: 0, clarity: 0, hiss: 0, background: 0, noise: 0, evenness: 0, volume: 0 };
const like = (shape: Partial<FilterShape>): FilterShape => ({ ...NOTHING, ...shape });

export const BUILT_IN: MicFilter[] = [
  { id: 'none', name: 'No processing', note: 'The bare microphone, also without echo removal. For a good microphone, or sound that is already processed.', shape: 'none' },
  { id: 'standard', name: 'Standard', note: 'Takes out echo and noise and keeps the volume steady. Good in most rooms.', shape: 'standard' },
  { id: 'clear', name: 'Clear voice', note: 'For a dull or booming microphone. Less rumble, clearer words.', shape: like({ rumble: 90, clarity: 0.7, hiss: 0.3, noise: 0.3, evenness: 0.4 }) },
  { id: 'close', name: 'Close by', note: 'For others or a television further away. What is softer than you is turned down.', shape: like({ rumble: 100, background: 0.9 }) },
  { id: 'noisy', name: 'Noisy room', note: 'For a fan, a keyboard or the street. Strong noise removal.', shape: like({ rumble: 140, clarity: 0.2, hiss: 0.2, noise: 1 }) },
  { id: 'soft', name: 'Soft voice', note: 'For talking softly, or from a distance. Louder, without losing soft words.', shape: like({ rumble: 80, clarity: 0.4, noise: 0.3, evenness: 0.8, volume: 4 }) },
  { id: 'room', name: 'Whole room', note: 'For several people around one microphone. Keeps everything, and evens out near and far.', shape: like({ rumble: 60, clarity: 0.2, evenness: 1, volume: 2 }) },
];
export const STANDARD = BUILT_IN[1];

const LIMITS: Record<Exclude<keyof FilterShape, 'echo'>, [low: number, high: number]> = {
  rumble: [0, 200], clarity: [0, 1], hiss: [0, 1], background: [0, 1], noise: [0, 1], evenness: [0, 1], volume: [-6, 18],
};

/** Whatever was saved, as something that can be used. */
export function tidyShape(raw: unknown): FilterShape {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof FilterShape, unknown>>;
  const shape = { ...NOTHING, echo: from.echo !== false };
  for (const [key, [low, high]] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, [number, number]]>) {
    const value = from[key];
    if (typeof value === 'number' && Number.isFinite(value)) shape[key] = Math.min(high, Math.max(low, value));
  }
  return shape;
}

const own = (s: MicSettings): OwnFilter[] => (Array.isArray(s.ownFilters) ? s.ownFilters.filter((f) => f && typeof f.id === 'string') : []);

export function allFilters(s: MicSettings): MicFilter[] {
  return [...BUILT_IN, ...own(s).map((f) => ({ id: f.id, name: f.name || 'My own', note: 'Your own filter.', shape: tidyShape(f.shape) }))];
}

/** The one that counts for this microphone. One that is gone is Standard. */
export function filterFor(s: MicSettings, microphone?: string): MicFilter {
  const chosen = (microphone !== undefined && Object.hasOwn(s.micFilters ?? {}, microphone) && s.micFilters[microphone]) || s.micFilter;
  return allFilters(s).find((f) => f.id === chosen) ?? STANDARD;
}

export function chooseFilter(s: MicSettings, id: string, microphone?: string): Partial<MicSettings> {
  return microphone === undefined ? { micFilter: id } : { micFilters: { ...s.micFilters, [microphone]: id } };
}

/** Where a filter of one's own begins, as a copy of this one. */
export function startOf({ shape }: MicFilter): FilterShape {
  if (shape === 'none') return { ...NOTHING, echo: false };
  return shape === 'standard' ? like({ noise: 0.3, evenness: 0.3 }) : { ...shape };
}
