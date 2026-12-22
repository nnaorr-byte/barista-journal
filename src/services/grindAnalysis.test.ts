import { describe, expect, it } from 'vitest';
import { makeInRange } from './coffee/context';
import { bag, bean, grinder, learned4, shot, user } from './coffee/testData';
import { analyzeGrind } from './grindAnalysis';
import type { Grinder, Shot } from '../domain/types';

const analyze = (shots: Shot[], g: Grinder = grinder) => analyzeGrind({
  shots, beanId: 'b', bags: [bag], beans: [bean], grinders: [g], refStop: 28,
  inRange: makeInRange(user, [bean], [g], shots),
});

describe('analyzeGrind', () => {
  it('shows the seconds per step the engine uses', () => {
    const result = analyze(learned4);
    expect(result?.response?.secPerStep).toBeCloseTo(4);
    expect(result?.rows.map((r) => r.grindSetting)).toEqual([14, 15, 16]);
  });
  it('keeps the measured time in the table and corrects it elsewhere', () => {
    const result = analyze([
      shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 15, brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41 }),
    ]);
    expect(result?.rows[1].avgTimeSec).toBe(28);
    expect(result?.points.find((p) => p.shot.id === 's2')?.sec).toBeCloseTo(22.2, 1);
  });
  it('uses one dial numbering and one grinder', () => {
    const shots = [shot(1, { grindSetting: 3 }), shot(2, { grindSetting: 9 }), shot(3, { grindSetting: 10 }),
      shot(4, { grindSetting: 30, grinderId: 'other' })];
    const result = analyze(shots, { ...grinder, dialResetAt: shot(2).createdAt });
    expect(result?.rows.map((r) => r.grindSetting)).toEqual([9, 10]);
  });
  it('counts the in-range share only over shots that can be judged', () => {
    const result = analyze([
      shot(1, { grindSetting: 14, rating: 8 }), shot(2, { grindSetting: 14, rating: 8, yieldStopGrams: null }),
      shot(3, { grindSetting: 15, yieldStopGrams: null }),
    ]);
    expect(result?.rows.map((r) => r.inTargetPct)).toEqual([100, null]);
  });
  it('does not name a winner from two shots', () => {
    const rated = (from: number, count: number, grindSetting: number, rating: number) =>
      Array.from({ length: count }, (_, i) => shot(from + i, { grindSetting, rating }));
    expect(analyze([...rated(1, 5, 14, 8), ...rated(6, 2, 15, 10)])?.verdict).toBeNull();
    expect(analyze([...rated(1, 5, 14, 8), ...rated(6, 3, 15, 10)])?.verdict).toMatchObject({ decisive: true, best: 15 });
  });
  it('needs two grind settings', () => {
    expect(analyze([shot(1), shot(2)])).toBeNull();
    expect(analyze([])).toBeNull();
  });
});
