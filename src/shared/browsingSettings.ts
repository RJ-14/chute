import type { AppSettings } from './types';

/**
 * The browsing and control behaviours, each switchable on its own.
 * The recommended values are the defaults for new and existing users
 * alike; a value somebody already saved is never overwritten by these.
 * The classic values restore the older behaviour feature by feature.
 * Presets only set these individual controls — afterwards every one of
 * them can still be changed separately.
 */
export type BrowsingSettings = Pick<
  AppSettings,
  | 'deterministicShortcuts'
  | 'screenshotPolicy'
  | 'promptDiet'
  | 'snapshotDiff'
  | 'fetchCache'
  | 'fetchFirst'
  | 'controlWarning'
  | 'backgroundWork'
  | 'controlIndicator'
  | 'readWorkers'
>;

/** The new behaviour, and the default. */
export const RECOMMENDED_BROWSING_SETTINGS: BrowsingSettings = {
  deterministicShortcuts: true,
  screenshotPolicy: 'adaptive',
  promptDiet: true,
  snapshotDiff: true,
  fetchCache: true,
  fetchFirst: true,
  controlWarning: true,
  backgroundWork: 'ask',
  controlIndicator: 'clear',
  readWorkers: 2,
};

/** The older behaviour, one feature at a time. */
export const CLASSIC_BROWSING_SETTINGS: BrowsingSettings = {
  deterministicShortcuts: false,
  screenshotPolicy: 'always',
  promptDiet: false,
  snapshotDiff: false,
  fetchCache: false,
  fetchFirst: false,
  controlWarning: false,
  backgroundWork: 'never',
  controlIndicator: 'subtle',
  readWorkers: 1,
};

/** Which preset the current values match exactly, if any. */
export function browsingPresetOf(settings: BrowsingSettings): 'recommended' | 'classic' | 'custom' {
  const matches = (preset: BrowsingSettings) =>
    (Object.keys(preset) as Array<keyof BrowsingSettings>).every((key) => settings[key] === preset[key]);
  if (matches(RECOMMENDED_BROWSING_SETTINGS)) return 'recommended';
  if (matches(CLASSIC_BROWSING_SETTINGS)) return 'classic';
  return 'custom';
}
