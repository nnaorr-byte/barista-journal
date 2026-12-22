import { describe, expect, it } from 'vitest';
import { comparableSec, latestPrepSpread } from './summary';
import { bag, grinder, shot } from './testData';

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
