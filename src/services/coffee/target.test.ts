import { describe, expect, it } from 'vitest';
import type { RoastLevel } from '../../domain/types';
import { confirmedRecipe } from './consistency';
import { targetFor, timerRange } from './target';
import { bean, shot, user } from './testData';

describe('targetFor', () => {
  it('starts at 28 g and 27–32 s, with the aim set by roast', () => {
    const aim = (roastLevel: RoastLevel) => targetFor(user, { ...bean, roastLevel }, null).aimSec;
    expect(targetFor(user, bean, null)).toMatchObject({
      refStop: 28, stop: 28, minSec: 27, maxSec: 32, toleranceSec: 2, source: 'preference',
    });
    expect(aim('light')).toBeCloseTo(31);
    expect(aim('medium')).toBeCloseTo(29.5);
    expect(aim('dark')).toBeCloseTo(28);
    expect(aim('light-medium')).toBeCloseTo(31);
    expect(aim('medium-dark')).toBeCloseTo(28);
  });
  it('follows edited settings', () => {
    const t = targetFor(
      { ...user, preferredStopGrams: 30, preferredTimeMinSec: 25, preferredTimeMaxSec: 30 }, bean, null,
    );
    expect(t).toMatchObject({ refStop: 30, stop: 30, minSec: 25, maxSec: 30, aimSec: 27.5 });
  });
  it('centres on a confirmed recipe, without extra tolerance', () => {
    const recipe = confirmedRecipe([1, 2].map((n) => shot(n, { rating: 9, brewTimeSec: 26 })), 28, 28);
    expect(targetFor(user, bean, recipe)).toMatchObject({
      minSec: 23, maxSec: 29, aimSec: 26, toleranceSec: 0, source: 'recipe',
    });
  });
  it('keeps the reference at 28 g for a bean with its own stop', () => {
    const t = targetFor(user, { ...bean, acceptedStopGrams: 30 }, null);
    expect(t).toMatchObject({ refStop: 28, stop: 30, minSec: 27, maxSec: 32 });
    expect(timerRange(t).min).toBeCloseTo(28.5);
    expect(timerRange(t).max).toBeCloseTo(33.86, 2);
  });
});
