import { describe, expect, it } from 'vitest';
import { dialJumps, grindIncrement, learnGrinderResponse, sameNumbering } from './grinderResponse';
import { bag, grinder, learned4, shot } from './testData';

const learn = (shots = learned4, g = grinder) => learnGrinderResponse(shots, g, [bag], 28);

describe('learnGrinderResponse', () => {
  it('learns the seconds one finer step adds', () => {
    expect(learn()?.secPerStep).toBeCloseTo(4);
    expect(learn()?.shots).toBe(6);
  });
  it('scales to the grinder step', () => {
    expect(learn(learned4, { ...grinder, scaleStep: 0.5 })?.secPerStep).toBeCloseTo(2);
  });
  it('needs six shots and two settings', () => {
    expect(learn(learned4.slice(0, 5))).toBeNull();
    expect(learn(learned4.map((s) => ({ ...s, grindSetting: 15 })))).toBeNull();
  });
  it('rejects an unclear or reversed relationship', () => {
    expect(learn(learned4.map((s, i) => ({ ...s, brewTimeSec: 25 + (i % 2) * 6 })))).toBeNull();
    expect(learn(learned4.map((s) => ({ ...s, brewTimeSec: 14 + s.grindSetting })))).toBeNull();
  });
  it('does not mistake a slower bag for a grind effect', () => {
    const shots = Array.from({ length: 8 }, (_, i) => shot(i, {
      bagId: i < 4 ? 'a' : 'z', grindSetting: i < 4 ? 14 : 16, brewTimeSec: i < 4 ? 34 : 24,
    }));
    expect(learn(shots)).toBeNull();
  });
  it('ignores the pressurized basket', () => {
    expect(learn(learned4.map((s) => ({ ...s, basketType: 'Pressurized' })))).toBeNull();
  });
});

describe('learnGrinderResponse, edge cases', () => {
  // 60 s is far off the 4 s-per-step line, so any shot that slips in moves the result
  const extra = (over: Partial<ReturnType<typeof shot>>, n = 40) =>
    shot(n, { id: `x${n}`, bagId: 'old', grindSetting: 15, brewTimeSec: 60, ...over });

  it('leaves out excluded and choked shots', () => {
    const r = learn([...learned4, extra({ excluded: true }, 40), extra({ choked: true }, 41)]);
    expect(r).toMatchObject({ shots: 6 });
    expect(r?.secPerStep).toBeCloseTo(4);
  });
  it('uses only the grinder it was asked about', () => {
    expect(learn([...learned4, extra({ grinderId: 'other' })])).toMatchObject({ shots: 6 });
  });
  it('ignores settings outside the grinder scale, and keeps the edges', () => {
    const g = { ...grinder, scaleMin: 14, scaleMax: 16 };
    const r = learn([...learned4, extra({ grindSetting: 17 }, 40), extra({ grindSetting: 13 }, 41)], g);
    expect(r).toMatchObject({ shots: 6 });
    expect(r?.secPerStep).toBeCloseTo(4);
  });
  it('keeps shots within 0.3 g of the bag median dose, and drops 0.4 g', () => {
    // 29 s sits on the line for grind 15, so the shot only changes the count
    expect(learn([...learned4, extra({ doseGrams: 16.3, brewTimeSec: 29 })])).toMatchObject({ shots: 7 });
    expect(learn([...learned4, extra({ doseGrams: 16.4, brewTimeSec: 29 })])).toMatchObject({ shots: 6 });
    // the reference is the median, not the first shot listed
    expect(learn([extra({ doseGrams: 16.4, brewTimeSec: 29 }), ...learned4])).toMatchObject({ shots: 6 });
  });
  it.each([
    ['not timed', { brewTimeSec: 0 }],
    ['stop not measured', { yieldStopGrams: null }],
    ['too fast to compare', { brewTimeSec: 5 }],
    ['stop too far from 28 g', { yieldStopGrams: 14 }],
  ])('skips a shot with no comparable time: %s', (_, over) => {
    expect(learn([...learned4, extra(over)])).toMatchObject({ shots: 6 });
  });
  it('compares times at 28 g, not at the stop each shot was pulled to', () => {
    const at30 = learned4.map((s) => ({
      ...s, yieldStopGrams: 30, yieldGrams: 33, brewTimeSec: 6 + ((s.brewTimeSec - 6) * 30) / 28,
    }));
    expect(learn(at30)?.secPerStep).toBeCloseTo(4);
  });
  it('does not count a bag that has only one setting', () => {
    const solo = Array.from({ length: 8 }, (_, i) => shot(50 + i, {
      id: `solo${i}`, bagId: 'solo', grindSetting: 15, brewTimeSec: 20 + i * 3,
    }));
    expect(learn([...learned4, ...solo])).toMatchObject({ shots: 6 });
  });
  it('accepts a correlation of exactly -0.7, and rejects one just weaker', () => {
    const data = (grinds: number[], times: number[]) => grinds.map((grindSetting, i) =>
      shot(i, { id: `c${i}`, bagId: 'old', grindSetting, brewTimeSec: times[i] }));
    const grinds = [14, 14, 15, 15, 16, 16];
    expect(learn(data(grinds, [34.25, 29.25, 30.25, 29.75, 28.5, 28]))).toMatchObject({ shots: 6 });
    expect(learn(data(grinds, [34.35, 29.25, 30.25, 29.75, 28.5, 28]))).toBeNull();
  });
  it('accepts exactly 0.5 s per step, and rejects less', () => {
    expect(learn(learned4, { ...grinder, scaleStep: 0.125 })?.secPerStep).toBeCloseTo(0.5);
    expect(learn(learned4, { ...grinder, scaleStep: 0.1225 })).toBeNull();
  });
  it('centres each bag on its own mean, not on the pooled mean', () => {
    const two = [
      ...[14, 15, 14].map((grindSetting, i) => shot(i, { id: `a${i}`, bagId: 'a', grindSetting, brewTimeSec: [33, 29, 33][i] })),
      ...[16, 17, 16].map((grindSetting, i) => shot(10 + i, { id: `z${i}`, bagId: 'z', grindSetting, brewTimeSec: [35, 31, 35][i] })),
    ];
    expect(learn(two)?.secPerStep).toBeCloseTo(4);
    expect(learn(two)).toMatchObject({ shots: 6 });
  });
  it('removes roast-age drift before reading the grind effect', () => {
    // 9 shots, one a day. Grind cycles 14, 15, 16 and the time drifts +0.5 s a day.
    const aged = Array.from({ length: 9 }, (_, i) => {
      const g = 14 + (i % 3);
      return shot(i, { id: `a${i}`, bagId: 'aged', grindSetting: g, brewTimeSec: 29 + (15 - g) * 4 + 0.5 * i });
    });
    const agedBag = { ...bag, id: 'aged', roastDate: '2026-01-01' };
    // a different bag comes first, so the correction must match by bag id, not by position
    const otherBag = { ...bag, id: 'other', roastDate: '2025-12-01' };
    expect(learnGrinderResponse(aged, grinder, [otherBag, agedBag], 28)?.secPerStep).toBeCloseTo(4, 1);
    // without a roast date the drift cannot be removed, so the grind effect reads low
    expect(learnGrinderResponse(aged, grinder, [bag], 28)?.secPerStep).toBeCloseTo(3.5, 1);
  });
});

describe('grindIncrement', () => {
  const half = { ...grinder, scaleStep: 0.5 };
  const at = (...grinds: number[]) => grinds.map((grindSetting, i) => shot(i, { grindSetting }));
  it('is 0.1 once 3 shots of the grinder were ground between steps', () => {
    expect(grindIncrement(half, at(7.8, 8.2, 8, 7.5))).toBe(0.5);
    expect(grindIncrement(half, at(7.8, 8.2, 8.3))).toBe(0.1);
  });
  it('counts only the shots of this grinder', () => {
    expect(grindIncrement(half, [...at(7.8, 8.2), shot(5, { grindSetting: 8.3, grinderId: 'x' })])).toBe(0.5);
  });
  it('does not read float noise as a setting between steps', () => {
    const noise = at(0.1 * 3, 0.1 * 3, 0.1 * 3);
    expect(grindIncrement({ ...grinder, scaleStep: 0.15 }, noise)).toBe(0.15);
  });
  it('keeps the step of a grinder that already moves in 0.1 or less', () => {
    expect(grindIncrement({ ...grinder, scaleStep: 0.1 }, at(7.85, 8.25, 8.35))).toBe(0.1);
    expect(grindIncrement({ ...grinder, scaleStep: 0.05 }, at(7.81, 8.21, 8.31))).toBe(0.05);
  });
  it('treats a scale step of 0 as 1', () => {
    expect(grindIncrement({ ...grinder, scaleStep: 0 }, [])).toBe(1);
  });
});

describe('sameNumbering', () => {
  const reset = { ...grinder, dialResetAt: '2026-07-26T00:00:00.000Z' };
  const before = '2026-07-25T23:59:59.999Z';
  const at = '2026-07-26T00:00:00.000Z';
  const after = '2026-08-01T08:00:00.000Z';
  it('splits at the reset moment, which belongs to the new numbering', () => {
    expect(sameNumbering(reset, before, at)).toBe(false);
    expect(sameNumbering(reset, at, after)).toBe(true);
    expect(sameNumbering(reset, '2026-01-01T00:00:00.000Z', before)).toBe(true);
  });
  it('without a second moment, asks about the current numbering', () => {
    expect(sameNumbering(reset, at)).toBe(true);
    expect(sameNumbering(reset, before)).toBe(false);
  });
  it('reads the reset in any ISO spelling', () => {
    const local = { ...grinder, dialResetAt: '2026-07-26T03:00:00+03:00' };
    expect(sameNumbering(local, at)).toBe(true);
    expect(sameNumbering(local, before)).toBe(false);
  });
  it('is always true for a grinder that was never renumbered', () => {
    expect(sameNumbering(grinder, before, after)).toBe(true);
    expect(sameNumbering(grinder, before)).toBe(true);
  });
});

describe('dialJumps', () => {
  it('lists jumps of 4 steps or more on this grinder, in time order', () => {
    const shots = [shot(3, { grindSetting: 8 }), shot(1, { grindSetting: 0.4 }), shot(2, { grindSetting: 30, grinderId: 'x' }),
      shot(4, { grindSetting: 9 })];
    expect(dialJumps(shots, grinder)).toEqual([{ at: shot(3).createdAt, from: 0.4, to: 8 }]);
    expect(dialJumps([shot(1, { grindSetting: 5 }), shot(2, { grindSetting: 7 })], { ...grinder, scaleStep: 0.5 })).toHaveLength(1);
    expect(dialJumps([], grinder)).toEqual([]);
  });
});
