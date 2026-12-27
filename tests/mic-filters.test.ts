import { describe, expect, it } from 'vitest';
import { BUILT_IN, chooseFilter, filterFor, MIC_DEFAULTS, MicSettings, startOf, tidyShape } from '../src/shared/micFilters';

describe('microphone filters', () => {
  it('has them in order, and starts with Standard', () => {
    expect(BUILT_IN.map((f) => f.name)).toEqual(['No processing', 'Standard', 'Clear voice', 'Close by', 'Noisy room', 'Soft voice', 'Whole room']);
    expect(filterFor(MIC_DEFAULTS, 'Headset').id).toBe('standard');
  });

  it('remembers a choice for that microphone only', () => {
    const s: MicSettings = { ...MIC_DEFAULTS, ...chooseFilter(MIC_DEFAULTS, 'close', 'Headset') };
    expect(filterFor(s, 'Headset').id).toBe('close');
    expect(filterFor(s, 'Laptop').id).toBe('standard');
    expect(filterFor(s).id).toBe('standard');
    expect(filterFor({ ...s, ...chooseFilter(s, 'soft') }, 'Laptop').id).toBe('soft');
    // A name is only a name.
    expect(filterFor(s, 'constructor').id).toBe('standard');
  });

  it('falls back to Standard when the filter is gone or the settings are damaged', () => {
    const mine = { id: 'own-1', name: 'Attic', shape: startOf(BUILT_IN[3]) };
    const s: MicSettings = { micFilter: 'standard', micFilters: { Headset: 'own-1' }, ownFilters: [mine] };
    expect(filterFor(s, 'Headset').name).toBe('Attic');
    expect(filterFor({ ...s, ownFilters: [] }, 'Headset').id).toBe('standard');
    expect(filterFor({} as MicSettings, 'Headset').id).toBe('standard');
    expect(filterFor({ micFilter: 'x', micFilters: null, ownFilters: 'no' } as never).id).toBe('standard');
  });

  it('brings numbers back into their range', () => {
    expect(tidyShape({ rumble: 9000, clarity: -3, volume: 99, noise: 'a lot', background: NaN, echo: false })).toEqual({ echo: false, rumble: 200, clarity: 0, hiss: 0, background: 0, noise: 0, evenness: 0, volume: 18 });
    expect(tidyShape(null)).toMatchObject({ echo: true, rumble: 0 });
  });

  it('a filter of one\'s own starts as a copy', () => {
    const copy = startOf(BUILT_IN[4]);
    copy.noise = 0;
    expect((BUILT_IN[4].shape as { noise: number }).noise).toBe(1);
    expect(startOf(BUILT_IN[0]).echo).toBe(false);
  });
});
