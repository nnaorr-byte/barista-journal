import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shot } from '../domain/types';
import { shot } from './coffee/testData';
import { monthlyBreakdown, ratingTrend, weeklySummary } from './stats';

describe('weeklySummary', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 5, 10, 12)); });
  afterEach(() => { vi.useRealTimers(); });

  const today = (n: number, over: Partial<Shot> = {}) =>
    shot(n, { createdAt: new Date(2026, 5, 10, 8 + n).toISOString(), rating: 8, ...over });

  it('takes the percentage only from shots that can be judged', () => {
    const shots = [today(0), today(1), today(2, { rating: 6 }), today(3)];
    const inRange = (s: Shot) => (s.id === 's3' ? null : s.id !== 's1');
    expect(weeklySummary(shots, 0, inRange))
      .toMatchObject({ count: 4, measurable: 3, inTargetCount: 1, inTargetPct: 33, prevInTargetPct: null });
  });
  it('has no percentage when nothing can be judged', () => {
    expect(weeklySummary([today(0)])).toMatchObject({ count: 1, measurable: 0, inTargetPct: null });
  });
});

describe('monthlyBreakdown', () => {
  const inMonth = (month: string, over: Partial<Shot> = {}) =>
    shot(1, { createdAt: `${month}-10T08:00:00.000Z`, rating: 8, ...over });

  it('counts every shot, and rates only those that can be analyzed', () => {
    expect(monthlyBreakdown([
      inMonth('2026-05'), inMonth('2026-05', { choked: true, rating: 0 }), inMonth('2026-05', { excluded: true, rating: 2 }),
      inMonth('2026-06', { choked: true, rating: 0 }),
    ])).toEqual([
      { month: '2026-05', shots: 3, avgRating: 8 },
      { month: '2026-06', shots: 1, avgRating: null },
    ]);
  });
});

describe('ratingTrend', () => {
  const rated = (bagId: string, ratings: number[]) =>
    ratings.map((rating, i) => shot(i + 1, { bagId, rating }));
  const previousBag = rated('bag-old', Array(11).fill(10));

  it('does not call a new bag that keeps improving a drop', () => {
    const shots = [...rated('bag-new', [10, 10, 10, 10, 9, 9, 9, 8, 7, 6]), ...previousBag];
    expect(ratingTrend(shots)).toEqual({ direction: 'up', recentAvg: 9.8, previousAvg: 7.8 });
  });
  it('still reports a drop inside one bag', () => {
    expect(ratingTrend(rated('bag-new', [7, 7, 7, 9, 9, 9]))).toMatchObject({ direction: 'down' });
  });
  it('says nothing until the latest bag has six shots', () => {
    const shots = [...rated('bag-new', [6, 6, 6, 6, 6]), ...previousBag];
    expect(ratingTrend(shots).direction).toBe('insufficient');
  });
});
