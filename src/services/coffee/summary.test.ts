import { describe, expect, it } from 'vitest';
import { averageFlow, bagAgingSlope, comparableSec, latestPrepSpread, timeBands, timedShots } from './summary';
import { bag, grinder, shot, user } from './testData';

describe('latestPrepSpread', () => {
  const six = [28, 30, 28, 30, 28, 30].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
  it('measures the settings of the last measured shot', () => {
    const unmeasured = shot(9, { yieldStopGrams: null, grindSetting: 12 });
    const excluded = shot(8, { excluded: true, grindSetting: 12 });
    expect(latestPrepSpread([unmeasured, excluded, ...six], [bag], [grinder])).toMatchObject({ shots: 6, unstable: false });
    expect(latestPrepSpread([shot(9, { grindSetting: 12 }), ...six], [bag], [grinder])).toBeNull();
  });
  it('returns the grind and dose of the last measured shot, rounded', () => {
    const same = [1, 2, 3, 4, 5].map((i) => shot(i, { grindSetting: 15.126, doseGrams: 16 }));
    const last = shot(6, { grindSetting: 15.126, doseGrams: 16.14 });
    expect(latestPrepSpread([last, ...same.reverse()], [bag], [grinder])).toMatchObject({ grind: 15.13, dose: 16.1 });
  });
  it('says nothing on a pressurized basket', () => {
    const pressurized = six.map((s) => ({ ...s, basketType: 'Pressurized' }));
    expect(latestPrepSpread(pressurized, [bag], [grinder])).toBeNull();
  });
  it('does not mix the two sides of a dial change', () => {
    const reset = { ...grinder, dialResetAt: shot(4).createdAt };
    expect(latestPrepSpread(six, [bag], [reset])).toBeNull();
  });
  it('is empty without shots or grinder', () => {
    expect(latestPrepSpread([], [bag], [grinder])).toBeNull();
    expect(latestPrepSpread(six, [bag], [])).toBeNull();
  });
});

describe('comparableSec', () => {
  it('corrects the time to the reference stop, or gives nothing', () => {
    expect(comparableSec(shot(1, { brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41 }), 28)).toBeCloseTo(22.2, 1);
    expect(comparableSec(shot(1, { brewTimeSec: 5 }), 28)).toBe(5);
    expect(comparableSec(shot(1, { yieldStopGrams: null }), 28)).toBeNull();
    expect(comparableSec(shot(1, { yieldStopGrams: 15 }), 28)).toBeNull();
    expect(comparableSec(shot(1, { basketType: 'Pressurized (מקורית)' }), 28)).toBeNull();
  });
});

describe('timeBands', () => {
  it('puts every time in exactly one band, around the range of the user', () => {
    const bands = timeBands(user);
    expect(bands.map((b) => b.label)).toEqual(['מתחת ל-22', '22–27', '27–32', '32–37', 'מעל 37']);
    for (const sec of [10, 22, 26.9, 27, 32, 32.1, 37, 50]) {
      expect(bands.filter((b) => b.test(sec))).toHaveLength(1);
    }
    expect(timeBands({ ...user, preferredTimeMinSec: 25, preferredTimeMaxSec: 30 })[2].label).toBe('25–30');
  });
});

describe('averageFlow', () => {
  it('uses the stop weight and counts what is missing', () => {
    const result = averageFlow([
      shot(1, { yieldStopGrams: 28, brewTimeSec: 28 }), shot(2, { yieldStopGrams: 28, brewTimeSec: 14 }),
      shot(3, { yieldStopGrams: null }),
    ]);
    expect(result).toEqual({ flow: 1.5, missing: 1 });
    expect(averageFlow([])).toEqual({ flow: null, missing: 0 });
  });
});

describe('timedShots', () => {
  it('gives the corrected times and counts the shots left out', () => {
    const result = timedShots([
      shot(1, { yieldStopGrams: 28, brewTimeSec: 28 }), shot(2, { yieldStopGrams: 25, yieldGrams: 29, brewTimeSec: 25 }),
      shot(3, { yieldStopGrams: null }), shot(4, { basketType: 'Pressurized' }),
    ], 28);
    expect(result.missing).toBe(2);
    expect(result.sec).toHaveLength(2);
    expect(result.sec[0]).toBeCloseTo(28);
    expect(result.sec[1]).toBeCloseTo(6 + 19 * (28 / 25));
    expect(timedShots([], 28)).toEqual({ sec: [], missing: 0 });
  });
});

describe('bagAgingSlope', () => {
  const roasted = { ...bag, roastDate: '2025-12-25' };
  it('does not take a later stop for ageing beans', () => {
    // בכל יום עוד גרם, באותה זרימה בדיוק: הזמן עולה, הפולים לא השתנו
    const shots = [0, 1, 2, 3, 4, 5].map((i) => shot(i + 1, {
      yieldStopGrams: 28 + i, yieldGrams: 32 + i, brewTimeSec: 6 + (28 + i) * 0.82,
    }));
    const slope = bagAgingSlope(shots, roasted, [grinder], 28, null);
    expect(slope).toMatchObject({ measured: true, meaningful: false });
    expect(slope?.secPerDay).toBeCloseTo(0);
  });
  it('measures a real drift', () => {
    const shots = [32, 31, 30, 29, 28, 27].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
    expect(bagAgingSlope(shots, roasted, [grinder], 28, null)?.secPerDay).toBeCloseTo(-1);
    expect(bagAgingSlope([], roasted, [grinder], 28, null)).toBeNull();
  });
});
