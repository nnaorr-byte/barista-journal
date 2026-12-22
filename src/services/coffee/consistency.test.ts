import { describe, expect, it } from 'vitest';
import { ageAdjust, confirmedRecipe, prepSpread, sameRecipe } from './consistency';
import { bag, shot } from './testData';
import type { Shot } from '../../domain/types';

describe('sameRecipe', () => {
  it('requires the same grind, temperature, dose and stop', () => {
    const a = shot(1);
    expect(sameRecipe(a, shot(2, { doseGrams: 16.2, yieldStopGrams: 29 }))).toBe(true);
    expect(sameRecipe(a, shot(2, { doseGrams: 16.3 }))).toBe(false);
    expect(sameRecipe(a, shot(2, { yieldStopGrams: 29.1 }))).toBe(false);
    expect(sameRecipe(a, shot(2, { grindSetting: 14 }))).toBe(false);
    expect(sameRecipe(a, shot(2, { machineTemp: 'high' }))).toBe(false);
    expect(sameRecipe(a, shot(2, { yieldStopGrams: null }))).toBe(false);
  });
});

describe('confirmedRecipe', () => {
  it('needs two good matching shots', () => {
    expect(confirmedRecipe([shot(1, { rating: 9 })], 28, 28)).toBeNull();
    expect(confirmedRecipe([shot(1, { rating: 9 }), shot(2, { rating: 7 })], 28, 28)).toBeNull();
    const r = confirmedRecipe(
      [shot(1, { rating: 9, brewTimeSec: 28 }), shot(2, { rating: 8, brewTimeSec: 30 })], 28, 28,
    );
    expect(r).toMatchObject({ dose: 16, stop: 28, time: 29, comparableSec: 29, grind: 15, temp: 'medium' });
  });
  it('ignores shots stopped more than 1 g from the bean stop', () => {
    const at30 = [1, 2].map((n) => shot(n, { rating: 9, yieldStopGrams: 30, yieldGrams: 33 }));
    expect(confirmedRecipe(at30, 28, 28)).toBeNull();
    expect(confirmedRecipe(at30, 30, 28)?.stop).toBe(30);
  });
  it('prefers the newest confirmed settings', () => {
    const shots = [1, 2, 3, 4].map((n) => shot(n, { rating: 9, grindSetting: n < 3 ? 15 : 14 }));
    expect(confirmedRecipe(shots, 28, 28)?.grind).toBe(14);
  });
});

describe('prepSpread', () => {
  const run = (times: number[]) => {
    const shots = times.map((brewTimeSec, i) => shot(i, { brewTimeSec }));
    return prepSpread(shots[0], shots, bag);
  };
  it('needs six shots', () => {
    expect(run([27, 29, 31, 29])).toBeNull();
    expect(run([27, 29, 31, 29, 30])).toBeNull();
  });
  it('does not flag a steady barista however many shots there are', () => {
    const r = run(Array.from({ length: 20 }, (_, i) => 29 + [-2, 0, 2, 0][i % 4]));
    expect(r?.unstable).toBe(false);
  });
  it('flags a spread of 3 s or more', () => {
    expect(run([24, 33, 25, 34, 29, 29])?.unstable).toBe(true);
  });
});

describe('ageAdjust', () => {
  it('removes a drift caused by bean age', () => {
    const shots = Array.from({ length: 8 }, (_, i) => shot(i));
    const drifting = shots.map((_, i) => 32 - i);
    const out = ageAdjust(shots, drifting, { ...bag, roastDate: '2025-12-25' });
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.5);
    expect(ageAdjust(shots, drifting, bag)).toEqual(drifting);
  });
});

// ---- בדיקות נוספות: זהות, גבולות ומדדים מדויקים ----

describe('sameRecipe, identity and boundaries', () => {
  it('needs the same bean, grinder, machine and basket', () => {
    const a = shot(1);
    expect(sameRecipe(a, shot(2, { beanId: 'other' }))).toBe(false);
    expect(sameRecipe(a, shot(2, { grinderId: 'g2' }))).toBe(false);
    expect(sameRecipe(a, shot(2, { machineId: 'm2' }))).toBe(false);
    expect(sameRecipe(a, shot(2, { basketType: 'Standard' }))).toBe(false);
  });
  it('reads one basket under both spellings', () => {
    expect(sameRecipe(shot(1, { basketType: 'IMS / מקצועית' }), shot(2, { basketType: 'IMS/מקצועית' }))).toBe(true);
    expect(sameRecipe(shot(1, { basketType: 'Pressurized' }), shot(2, { basketType: 'pressurized basket' }))).toBe(true);
  });
  it('accepts a dose exactly 0.2 g off and a stop exactly 1 g off, both ways', () => {
    expect(sameRecipe(shot(1), shot(2, { doseGrams: 15.8 }))).toBe(true);
    expect(sameRecipe(shot(1), shot(2, { yieldStopGrams: 27 }))).toBe(true);
  });
  it('accepts a dose 0.2 g off even when float subtraction gives slightly more', () => {
    expect(sameRecipe(shot(1, { doseGrams: 15.9 }), shot(2, { doseGrams: 16.1 }))).toBe(true);
  });
  it('accepts a stop 1 g off even when float subtraction gives slightly more', () => {
    expect(sameRecipe(shot(1, { yieldStopGrams: 31.2, yieldGrams: 34 }),
      shot(2, { yieldStopGrams: 32.2, yieldGrams: 34 }))).toBe(true);
  });
  it('needs both stops measured', () => {
    expect(sameRecipe(shot(1, { yieldStopGrams: null }), shot(2, { yieldStopGrams: null }))).toBe(false);
  });
});

describe('confirmedRecipe, filters and medians', () => {
  it('ignores excluded and choked shots', () => {
    const base = [1, 2].map((n) => shot(n, { rating: 9 }));
    expect(confirmedRecipe([...base, shot(3, { rating: 9, excluded: true })], 28, 28)?.shotIds)
      .toEqual(['s2', 's1']);
    expect(confirmedRecipe([...base, shot(3, { rating: 9, choked: true })], 28, 28)?.shotIds)
      .toEqual(['s2', 's1']);
    expect(confirmedRecipe([shot(1, { rating: 9 }), shot(2, { rating: 9, excluded: true })], 28, 28)).toBeNull();
  });
  it('counts a stop exactly 1 g from the bean stop, both ways', () => {
    const high = [1, 2].map((n) => shot(n, { rating: 9, yieldStopGrams: 29, yieldGrams: 32 }));
    const low = [1, 2].map((n) => shot(n, { rating: 9, yieldStopGrams: 27, yieldGrams: 30 }));
    expect(confirmedRecipe(high, 28, 28)?.stop).toBe(29);
    expect(confirmedRecipe(low, 28, 28)?.stop).toBe(27);
  });
  it('drops shots too fast to compare, and shots outside the scale limits', () => {
    const fast = [1, 2].map((n) => shot(n, { rating: 9, brewTimeSec: 6 }));
    expect(confirmedRecipe(fast, 28, 28)).toBeNull();
    const pair = [1, 2].map((n) => shot(n, { rating: 9 }));
    expect(confirmedRecipe(pair, 28, 40)).toBeNull();
    expect(confirmedRecipe(pair, 28, 39)).not.toBeNull();
  });
  it('takes medians of the group and reads the comparable time', () => {
    const shots = [
      shot(1, { rating: 9, doseGrams: 16, brewTimeSec: 29, yieldGrams: 31.5 }),
      shot(2, { rating: 9, doseGrams: 16.2, brewTimeSec: 31, yieldGrams: 32.5 }),
    ];
    const r = confirmedRecipe(shots, 28, 28);
    expect(r?.dose).toBeCloseTo(16.1, 6);
    expect(r?.time).toBe(30);
    expect(r?.comparableSec).toBe(30);
    expect(r?.final).toBe(32);
    const scaled = [1, 2].map((n) => shot(n, { rating: 9, yieldStopGrams: 29, yieldGrams: 32, brewTimeSec: 29 }));
    expect(confirmedRecipe(scaled, 29, 28)?.comparableSec).toBeCloseTo(6 + 23 * (28 / 29), 6);
  });
});

describe('ageAdjust, edges', () => {
  const shots = Array.from({ length: 8 }, (_, i) => shot(i));
  const drifting = shots.map((_, i) => 32 - i);
  const aged = { ...bag, roastDate: '2025-12-25' };
  it('returns the times unchanged without a bag', () => {
    expect(ageAdjust(shots, drifting, undefined)).toEqual(drifting);
  });
  it('centres the adjusted times on the mean age', () => {
    expect(ageAdjust(shots, drifting, aged)[0]).toBeCloseTo(28.5, 6);
  });
  it('leaves times alone when the slope is real but not meaningful', () => {
    const slight = shots.map((_, i) => 30 + i * 0.1);
    expect(ageAdjust(shots, slight, aged)).toEqual(slight);
  });
  it('leaves times alone when a shot has no usable age', () => {
    const bad = shots.map((s, i): Shot => (i === 0 ? { ...s, createdAt: 'nope' } : s));
    expect(ageAdjust(bad, drifting, aged)).toEqual(drifting);
  });
});

describe('prepSpread, counting rules', () => {
  const times = [24, 33, 25, 34, 29, 29];
  const base = times.map((brewTimeSec, i) => shot(i, { brewTimeSec }));
  it('reports the sample standard deviation over exactly six shots', () => {
    const r = prepSpread(base[0], base, bag);
    expect(r?.shots).toBe(6);
    expect(r?.sdSec).toBeCloseTo(Math.sqrt(16.4), 6);
  });
  it('flags a spread of exactly 3 s', () => {
    const t3 = [24.5, 33.5, 27.5, 30.5, 29, 29].map((brewTimeSec, i) => shot(i, { brewTimeSec }));
    const r = prepSpread(t3[0], t3, bag);
    expect(r?.sdSec).toBeCloseTo(3, 9);
    expect(r?.unstable).toBe(true);
  });
  it('does not flag a spread of exactly 2 s', () => {
    const t2 = [26, 32, 28, 30, 29, 29].map((brewTimeSec, i) => shot(i, { brewTimeSec }));
    const r = prepSpread(t2[0], t2, bag);
    expect(r?.sdSec).toBeCloseTo(2, 9);
    expect(r?.unstable).toBe(false);
  });
  it('skips excluded, choked, other-bag, other-dose and zero-time shots', () => {
    const with6th = (over: Partial<Shot>) => [...base.slice(0, 5), shot(9, { brewTimeSec: 29, ...over })];
    expect(prepSpread(base[0], with6th({ excluded: true }), bag)).toBeNull();
    expect(prepSpread(base[0], with6th({ choked: true }), bag)).toBeNull();
    expect(prepSpread(base[0], with6th({ bagId: 'other' }), bag)).toBeNull();
    expect(prepSpread(base[0], with6th({ doseGrams: 17 }), bag)).toBeNull();
    expect(prepSpread(base[0], with6th({ brewTimeSec: 0 }), bag)).toBeNull();
  });
  it('removes bean age before measuring the spread', () => {
    const aged = { ...bag, roastDate: '2025-12-25' };
    const drift = [32, 31, 30, 29, 28, 27].map((brewTimeSec, i) => shot(i, { brewTimeSec }));
    const r = prepSpread(drift[0], drift, aged);
    expect(r?.sdSec).toBeCloseTo(0, 6);
    expect(r?.unstable).toBe(false);
  });
  it('removes an ageing trend in six shots taken every other day', () => {
    const aged = { ...bag, roastDate: '2025-12-25' };
    const drift = [32, 29, 26, 23, 20, 17].map((brewTimeSec, i) =>
      shot(i, { brewTimeSec, createdAt: new Date(Date.UTC(2026, 0, 1 + 2 * i, 8)).toISOString() }));
    const r = prepSpread(drift[0], drift, aged);
    expect(r?.unstable).toBe(false);
    expect(r?.sdSec).toBeCloseTo(0, 6);
  });
  it('keeps the age correction when doses vary within 0.2 g', () => {
    const aged = { ...bag, roastDate: '2025-12-25' };
    const doses = [16.0, 16.1, 15.9, 16.05, 16.0, 16.1, 15.9, 16.05];
    const eight = doses.map((doseGrams, i) => shot(i, { doseGrams, brewTimeSec: 32 - i }));
    const r = prepSpread(eight[0], eight, aged);
    expect(r?.shots).toBe(8);
    expect(r?.sdSec).toBeCloseTo(0, 6);
    expect(r?.unstable).toBe(false);
  });
});

describe('ageAdjust, dose handling', () => {
  it('corrects drift when doses vary within 0.2 g', () => {
    const aged = { ...bag, roastDate: '2025-12-25' };
    const doses = [16.0, 16.1, 15.9, 16.05, 16.0, 16.1, 15.9, 16.05];
    const eight = doses.map((doseGrams, i) => shot(i, { doseGrams }));
    const drifting = eight.map((_, i) => 32 - i);
    const out = ageAdjust(eight, drifting, aged);
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.000001);
  });
});

describe('confirmedRecipe, pairing rules', () => {
  it('returns null when two good shots differ only in grind', () => {
    const shots = [shot(1, { rating: 9, grindSetting: 15 }), shot(2, { rating: 9, grindSetting: 14 })];
    expect(confirmedRecipe(shots, 28, 28)).toBeNull();
  });
  it('returns null when two good shots differ only in temperature', () => {
    const shots = [shot(1, { rating: 9, machineTemp: 'medium' }), shot(2, { rating: 9, machineTemp: 'high' })];
    expect(confirmedRecipe(shots, 28, 28)).toBeNull();
  });
  it('uses an older matching pair when the newest good shot has no match', () => {
    const shots = [
      shot(1, { rating: 9, grindSetting: 15, brewTimeSec: 29 }),
      shot(2, { rating: 9, grindSetting: 15, brewTimeSec: 31 }),
      shot(3, { rating: 9, grindSetting: 14 }),
    ];
    const r = confirmedRecipe(shots, 28, 28);
    expect(r?.grind).toBe(15);
    expect(r?.shotIds).toEqual(['s2', 's1']);
  });
});

describe('confirmedRecipe on a pressurized basket', () => {
  it('has none, whatever the time', () => {
    const shots = [1, 2].map((n) => shot(n, { rating: 9, basketType: 'Pressurized (מקורית)' }));
    expect(confirmedRecipe(shots, 28, 28)).toBeNull();
  });
});
