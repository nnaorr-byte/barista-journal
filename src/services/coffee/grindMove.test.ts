import { describe, expect, it } from 'vitest';
import { flowSize, grindDial, moveGrind, tasteSize } from './grindMove';
import { grinder, shot } from './testData';

const half = { ...grinder, scaleStep: 0.5 };
// שלוש טחינות בין הצעדים, כלומר המטחנה של המשתמש נעה ב-0.1
const between = [7.8, 8.2, 8.3].map((grindSetting, i) => shot(i, { grindSetting }));
const fine = grindDial(half, between, []);
const coarse = grindDial(half, [], []);
const learned = (secPerStep: number) => ({ secPerStep, shots: 6 });

describe('grindDial', () => {
  it('sets the fine limit one increment above the choke wall', () => {
    const wall = [shot(9, { choked: true, grindSetting: 7.5 })];
    expect(grindDial(half, between, wall)).toEqual({ step: 0.5, increment: 0.1, min: 7.6, max: 40 });
    expect(grindDial(half, [], wall)).toEqual({ step: 0.5, increment: 0.5, min: 8, max: 40 });
    expect(grindDial({ ...half, scaleMin: 9 }, between, wall).min).toBe(9);
  });
});

describe('move sizes, in dial units', () => {
  it('moves 0.6 of a step for taste, or a full step without increments', () => {
    expect(tasteSize(fine)).toBeCloseTo(0.3, 9);
    expect(tasteSize(coarse)).toBe(0.5);
    expect(tasteSize(grindDial(grinder, [], []))).toBe(1);
    // 0.15 מתעגל כלפי מעלה
    const quarter = [7.1, 7.2, 7.3].map((grindSetting, i) => shot(i, { grindSetting }));
    expect(tasteSize(grindDial({ ...grinder, scaleStep: 0.25 }, quarter, []))).toBeCloseTo(0.2, 9);
  });
  it('rounds a learned flow move to the increment, from one increment to 3 steps', () => {
    expect(flowSize(fine, 5.5, learned(4))).toBeCloseTo(0.7, 9);
    expect(flowSize(fine, 5.5, learned(40))).toBeCloseTo(0.1, 9);
    expect(flowSize(fine, 20, learned(4))).toBeCloseTo(1.5, 9);
    expect(flowSize(coarse, 5.5, learned(4))).toBe(0.5);
    expect(flowSize(coarse, 6, learned(4))).toBe(1);
  });
  it('never exceeds 3 steps when 3 steps fall between increments', () => {
    const quarter = [7.1, 7.2, 7.3].map((grindSetting, i) => shot(i, { grindSetting }));
    expect(flowSize(grindDial({ ...grinder, scaleStep: 0.25 }, quarter, []), 20, learned(2)))
      .toBeCloseTo(0.7, 9);
  });
  it('moves 1 or 2 full steps when the grinder is not learned', () => {
    expect(flowSize(fine, 9.9, null)).toBe(0.5);
    expect(flowSize(fine, 10, null)).toBe(1);
  });
});

describe('moveGrind', () => {
  it('returns clean dial values and the move in steps', () => {
    expect(moveGrind(fine, 7.8, 'finer', tasteSize(fine)))
      .toEqual({ kind: 'grind', direction: 'finer', steps: 0.6, from: 7.8, to: 7.5 });
  });
  it('does not leak float noise into the dial value', () => {
    // בלי עיגול: 5.1000000000000005 ו-5.3999999999999995
    expect(moveGrind(fine, 5.4, 'finer', tasteSize(fine))?.to).toBe(5.1);
    expect(moveGrind(fine, 5.1, 'coarser', tasteSize(fine))?.to).toBe(5.4);
  });
  it('stops at the limit, and gives nothing when there is no room', () => {
    const walled = grindDial(half, between, [shot(9, { choked: true, grindSetting: 7.5 })]);
    expect(moveGrind(walled, 8, 'finer', 1)).toMatchObject({ to: 7.6, steps: 0.8 });
    expect(moveGrind(walled, 7.6, 'finer', 0.3)).toBeNull();
  });
});
