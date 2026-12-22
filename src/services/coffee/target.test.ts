import { describe, expect, it } from 'vitest';
import type { RoastLevel } from '../../domain/types';
import { confirmedRecipe } from './consistency';
import { targetFor, targetSettingsError, timerRange } from './target';
import { bean, shot, user } from './testData';

describe('targetFor', () => {
  it('starts at 28 g and 27–32 s, with the aim set by roast', () => {
    const aim = (roastLevel: RoastLevel) => targetFor(user, { ...bean, roastLevel }, null).aimSec;
    expect(targetFor(user, bean, null)).toMatchObject({
      refStop: 28, stop: 28, minSec: 27, maxSec: 32, flowMinSec: 25, flowMaxSec: 34, source: 'preference',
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
  it('centres on a confirmed recipe', () => {
    const recipe = confirmedRecipe([1, 2].map((n) => shot(n, { rating: 9, brewTimeSec: 26 })), 28, 28);
    expect(targetFor(user, bean, recipe)).toMatchObject({
      minSec: 23, maxSec: 32, flowMinSec: 23, flowMaxSec: 34, aimSec: 26, source: 'recipe',
    });
  });
  it('widens a recipe range to hold the whole preferred range', () => {
    const range = (brewTimeSec: number, over = {}) => {
      const recipe = confirmedRecipe([1, 2].map((n) => shot(n, { rating: 9, brewTimeSec })), 28, 28);
      const t = targetFor({ ...user, ...over }, bean, recipe);
      return [t.minSec, t.maxSec, t.aimSec];
    };
    expect(range(35)).toEqual([27, 38, 35]);
    expect(range(20)).toEqual([17, 32, 20]);
    expect(range(29.5)).toEqual([26.5, 32.5, 29.5]);
    expect(range(30)).toEqual([27, 33, 30]);
    expect(range(29)).toEqual([26, 32, 29]);
    expect(range(35, { preferredTimeMinSec: 25, preferredTimeMaxSec: 30 })).toEqual([25, 38, 35]);
    expect(range(20, { preferredTimeMinSec: 25, preferredTimeMaxSec: 40 })).toEqual([17, 40, 20]);
  });
  it('only widens the flow check for a recipe, never narrows it', () => {
    const flow = (brewTimeSec: number, over = {}) => {
      const recipe = confirmedRecipe([1, 2].map((n) => shot(n, { rating: 9, brewTimeSec })), 28, 28);
      const t = targetFor({ ...user, ...over }, bean, recipe);
      return [t.flowMinSec, t.flowMaxSec];
    };
    expect(flow(29)).toEqual([25, 34]);
    expect(flow(24)).toEqual([21, 34]);
    expect(flow(35)).toEqual([25, 38]);
    expect(flow(35, { preferredTimeMinSec: 30, preferredTimeMaxSec: 40 })).toEqual([28, 42]);
  });
  it('keeps the reference at 28 g for a bean with its own stop', () => {
    const t = targetFor(user, { ...bean, acceptedStopGrams: 30 }, null);
    expect(t).toMatchObject({ refStop: 28, stop: 30, minSec: 27, maxSec: 32 });
    expect(timerRange(t).min).toBeCloseTo(28.5);
    expect(timerRange(t).max).toBeCloseTo(33.86, 2);
  });
});

describe('targetSettingsError', () => {
  it('accepts the defaults and rejects what cannot work', () => {
    expect(targetSettingsError(28, 27, 32)).toBeNull();
    expect(targetSettingsError(0, 27, 32)).toContain('העצירה');
    expect(targetSettingsError(null, 27, 32)).toContain('העצירה');
    expect(targetSettingsError(28, null, 32)).toContain('הזמן');
    expect(targetSettingsError(28, 32, 27)).toContain('המרבי');
    expect(targetSettingsError(28, 30, 31)).toContain('המרבי');
  });
});
