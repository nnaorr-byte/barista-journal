import { describe, expect, it } from 'vitest';
import { latestPrepSpread } from './summary';
import { bag, grinder, shot } from './testData';

describe('latestPrepSpread', () => {
  const six = [28, 30, 28, 30, 28, 30].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
  it('measures the settings of the last measured shot', () => {
    const unmeasured = shot(9, { yieldStopGrams: null, grindSetting: 12 });
    const excluded = shot(8, { excluded: true, grindSetting: 12 });
    expect(latestPrepSpread([unmeasured, excluded, ...six], [bag], [grinder])).toMatchObject({ shots: 6, unstable: false });
    expect(latestPrepSpread([shot(9, { grindSetting: 12 }), ...six], [bag], [grinder])).toBeNull();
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
