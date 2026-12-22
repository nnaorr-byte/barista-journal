import { describe, expect, it } from 'vitest';
import type { AiAdvice, Shot } from '../domain/types';
import { adviceOutcomeForShot, auditAllAdvice, isAdviceFollowed, summarizeAudit } from './adviceAudit';
import { grinder, shot } from './coffee/testData';

const scale = { min: grinder.scaleMin, max: grinder.scaleMax, step: grinder.scaleStep };

function advice(changeKind: AiAdvice['changeKind'], over: Partial<AiAdvice> = {}): AiAdvice {
  return {
    engineVersion: 3, tone: 'warn', lastShotSummary: '', diagnosis: '', changeKind, changeLabel: '',
    instruction: '', expectedResult: '', confidenceReasons: [], warnings: [], recipeNote: null,
    reminder: '', grinderScale: scale,
    targets: { doseGrams: 16, yieldGrams: 31.5, stopGrams: 28, grindSetting: 15, machineTemp: 'medium' },
    ...over,
  };
}
const targets = (over: Partial<AiAdvice['targets']>) => ({ targets: { ...advice('grind').targets, ...over } });

describe('isAdviceFollowed', () => {
  it('a small grind move counts only when the dial really moved', () => {
    const small = advice('grind', targets({ grindSetting: 14.8 }));
    expect(isAdviceFollowed(small, shot(1), shot(2, { grindSetting: 15 }))).toBe(false);
    expect(isAdviceFollowed(small, shot(1), shot(2, { grindSetting: 14.8 }))).toBe(true);
    const large = advice('grind', targets({ grindSetting: 12 }));
    expect(isAdviceFollowed(large, shot(1), shot(2, { grindSetting: 13 }))).toBe(true);
    expect(isAdviceFollowed(large, shot(1), shot(2, { grindSetting: 13.5 }))).toBe(false);
  });
  it('a stop is judged by the measured stop, and is unknown without it', () => {
    const stop = advice('stop', { stopOffer: { from: 28, to: 26 } });
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 26.5 }))).toBe(true);
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 27 }))).toBe(false);
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 28 }))).toBe(false);
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: null }))).toBeNull();
  });
  it('a large stop offer is still judged within one gram', () => {
    const stop = advice('stop', { stopOffer: { from: 32, to: 26 } });
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 27 }))).toBe(true);
    expect(isAdviceFollowed(stop, shot(1), shot(2, { yieldStopGrams: 27.5 }))).toBe(false);
  });
  it('advice for a shot edited since cannot be judged', () => {
    const edited = advice('grind', { editedAfter: true, ...targets({ grindSetting: 14 }) });
    expect(isAdviceFollowed(edited, shot(1), shot(2, { grindSetting: 14 }))).toBeNull();
    const old = { ...edited, engineVersion: undefined };
    expect(isAdviceFollowed(old, shot(1), shot(2, { grindSetting: 14 }))).toBeNull();
  });
  it('going back means both grind and temperature', () => {
    const back = advice('back', targets({ grindSetting: 14, machineTemp: 'high' }));
    expect(isAdviceFollowed(back, shot(1), shot(2, { grindSetting: 14, machineTemp: 'high' }))).toBe(true);
    expect(isAdviceFollowed(back, shot(1), shot(2, { grindSetting: 14 }))).toBe(false);
  });
  it('keeping the recipe means the same grind, temperature, dose and stop', () => {
    expect(isAdviceFollowed(advice('none'), shot(1), shot(2))).toBe(true);
    expect(isAdviceFollowed(advice('none'), shot(1), shot(2, { yieldStopGrams: 31 }))).toBe(false);
    expect(isAdviceFollowed(advice('none'), shot(1), shot(2, { machineTemp: 'high' }))).toBe(false);
  });
  it('old advice keeps the tolerance it was given with', () => {
    const old = advice('grind', { engineVersion: undefined, ...targets({ grindSetting: 14.8 }) });
    expect(isAdviceFollowed(old, shot(1), shot(2, { grindSetting: 15 }))).toBe(true);
  });
});

describe('auditAllAdvice', () => {
  const finer = advice('grind', targets({ grindSetting: 14 }));
  const pair = (a: AiAdvice, next: Partial<Shot> = {}): Shot[] => [
    shot(2, { grindSetting: 14, rating: 8, ...next }), shot(1, { aiAdvice: a }),
  ];
  it('marks each result with its engine', () => {
    expect(auditAllAdvice(pair(finer), [grinder])).toMatchObject([
      { shotId: 's1', nextShotId: 's2', engineVersion: 3, followed: true, improved: true },
    ]);
    expect(auditAllAdvice(pair({ ...finer, engineVersion: undefined }), [grinder]))
      .toMatchObject([{ engineVersion: null }]);
  });
  it('leaves out what cannot be judged', () => {
    expect(auditAllAdvice(pair(advice('repeat')), [grinder])).toEqual([]);
    expect(auditAllAdvice(pair(finer, { excluded: true }), [grinder])).toEqual([]);
    expect(auditAllAdvice(pair(finer, { bagId: 'other' }), [grinder])).toEqual([]);
    expect(auditAllAdvice(pair(finer, { basketType: 'Pressurized' }), [grinder])).toEqual([]);
    expect(auditAllAdvice(pair(finer), [{ ...grinder, scaleStep: 0.5 }])).toEqual([]);
    expect(auditAllAdvice(pair(finer), [{ ...grinder, dialResetAt: shot(2).createdAt }])).toEqual([]);
  });
  it('another spelling of the same basket is still judged', () => {
    expect(auditAllAdvice(pair(finer, { basketType: 'IMS / מקצועית' }), [grinder])).toHaveLength(1);
  });
  it('leaves out advice for a shot edited since, in both audits', () => {
    const shots = pair({ ...finer, editedAfter: true });
    expect(auditAllAdvice(shots, [grinder])).toEqual([]);
    expect(adviceOutcomeForShot(shots[1], shots, grinder)).toBeNull();
  });
  it('a shot that is not analyzable is not judged on its own either', () => {
    for (const flag of [{ excluded: true }, { choked: true }]) {
      const shots = [shot(2, { grindSetting: 14, rating: 8 }), shot(1, { aiAdvice: finer, ...flag })];
      expect(adviceOutcomeForShot(shots[1], shots, grinder)).toBeNull();
    }
  });
  it('one shot gives the same answer as the full list', () => {
    const shots = pair(finer);
    expect(adviceOutcomeForShot(shots[1], shots, grinder)).toEqual(auditAllAdvice(shots, [grinder])[0]);
    expect(adviceOutcomeForShot(shots[0], shots, grinder)).toBeNull();
  });
});

describe('summarizeAudit', () => {
  it('counts real changes apart from "keep"', () => {
    const [change] = auditAllAdvice([
      shot(1, { aiAdvice: advice('grind', targets({ grindSetting: 14 })) }), shot(2, { grindSetting: 14, rating: 8 }),
    ], [grinder]);
    expect(summarizeAudit([
      change, { ...change, improved: false }, { ...change, followed: false }, { ...change, changeKind: 'none' },
    ])).toEqual({ followed: 2, improved: 1, notFollowed: 1, kept: 1 });
  });
});
