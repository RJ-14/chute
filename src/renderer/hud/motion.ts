/** How long the bar takes to roll up into the orb; the same in styles.css. */
export const ROLL_MS = 300;

export const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
