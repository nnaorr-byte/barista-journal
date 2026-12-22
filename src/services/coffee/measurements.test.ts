import { describe, expect, it } from 'vitest';
import {
  basketKey, comparableTime, isPressurized, shotMetrics, typicalDrip, validateMeasurements,
} from './measurements';
import { shot } from './testData';
import type { Shot } from '../../domain/types';

const ok = { dose: 16, stop: 28, stopNotMeasured: false, final: 31.5, time: 29 };

describe('shotMetrics', () => {
  it('uses the stop weight for flow and the final weight for ratio', () => {
    const m = shotMetrics(shot(1, { yieldStopGrams: 28.5, yieldGrams: 32, brewTimeSec: 24 }));
    expect(m.flow).toBeCloseTo(1.1875);
    expect(m.ratio).toBeCloseTo(2);
    expect(m.drip).toBeCloseTo(3.5);
  });
  it('gives no flow or drip without a usable stop', () => {
    for (const yieldStopGrams of [null, undefined, 0, 40]) {
      const m = shotMetrics(shot(1, { yieldStopGrams }));
      expect(m.flow).toBeNull();
      expect(m.drip).toBeNull();
    }
  });
});

describe('comparableTime', () => {
  const sec = (stop: number, time: number) =>
    comparableTime(shot(1, { yieldStopGrams: stop, yieldGrams: stop + 3.5, brewTimeSec: time }), 28);
  it('leaves a 28 g stop unchanged', () => expect(sec(28, 29)).toEqual({ status: 'ok', sec: 29 }));
  it('corrects a long shot', () => {
    const c = sec(38, 28);
    expect(c.status === 'ok' && c.sec).toBeCloseTo(22.21, 2);
  });
  it('corrects a late stop', () => {
    const c = sec(30, 29);
    expect(c.status === 'ok' && c.sec).toBeCloseTo(27.47, 2);
  });
  it('still converts at exactly 0.7 and 1.4 of the reference scale', () => {
    const lo = sec(40, 28);
    expect(lo.status === 'ok' && lo.sec).toBeCloseTo(21.4, 2);
    const hi = sec(20, 28);
    expect(hi.status === 'ok' && hi.sec).toBeCloseTo(36.8, 2);
  });
  it('flags shots it cannot convert', () => {
    expect(sec(28, 6)).toEqual({ status: 'too-fast', sec: 6 });
    expect(sec(19, 28)).toEqual({ status: 'not-comparable' });
    expect(sec(41, 28)).toEqual({ status: 'not-comparable' });
    expect(sec(28, 0)).toEqual({ status: 'unmeasured' });
    expect(comparableTime(shot(1, { yieldStopGrams: null }), 28)).toEqual({ status: 'unmeasured' });
  });
});

describe('typicalDrip', () => {
  const IMS = 'IMS/מקצועית';
  // yieldGrams = 28 + drip, כי ברירת המחדל של השוט היא עצירה ב-28 גרם
  const drip = (n: number, grams: number, over: Partial<Shot> = {}) =>
    shot(n, { yieldGrams: 28 + grams, ...over });

  it('estimates 3.5 g until three shots were measured', () => {
    const two = [shot(1), shot(2)];
    expect(typicalDrip(two, 'm', IMS)).toEqual({ grams: 3.5, estimated: true });
  });

  it('uses only the ten newest shots, newest first, whatever the order given', () => {
    // n=1..5 טיפטוף 8 (ישנים), n=6..10 טיפטוף 5, n=11..15 טיפטוף 4 (החדשים)
    const all = [
      ...[1, 2, 3, 4, 5].map((n) => drip(n, 8)),
      ...[6, 7, 8, 9, 10].map((n) => drip(n, 5)),
      ...[11, 12, 13, 14, 15].map((n) => drip(n, 4)),
    ];
    // סדר מעורבב, לא לפי זמן
    const shuffled = [7, 1, 14, 3, 11, 9, 0, 5, 12, 2, 8, 4, 13, 6, 10].map((i) => all[i]);
    // עשרת החדשים: חמישה של 5 וחמישה של 4 -> חציון 4.5
    expect(typicalDrip(shuffled, 'm', IMS)).toEqual({ grams: 4.5, estimated: false });
  });

  it('counts only shots on the same basket, under both spellings of IMS', () => {
    // IMS בשתי כתיבות (טיפטוף 4 ו-6), ומאחוריהן פרסורייז'ד חדש (טיפטוף 20)
    const shots = [
      ...[1, 2, 3].map((n) => drip(n, 4, { basketType: 'IMS/מקצועית' })),
      ...[4, 5, 6].map((n) => drip(n, 6, { basketType: 'IMS / מקצועית' })),
      ...[7, 8, 9, 10].map((n) => drip(n, 20, { basketType: 'Pressurized (מקורית)' })),
    ];
    expect(typicalDrip(shots, 'm', IMS)).toEqual({ grams: 5, estimated: false });
    expect(typicalDrip(shots, 'm', 'Pressurized')).toEqual({ grams: 20, estimated: false });
  });

  it('counts only shots from the same machine', () => {
    const shots = [
      ...[1, 2, 3].map((n) => drip(n, 4)),
      ...[4, 5, 6].map((n) => drip(n, 6)),
      ...[7, 8].map((n) => drip(n, 30, { machineId: 'other' })),
    ];
    expect(typicalDrip(shots, 'm', IMS)).toEqual({ grams: 5, estimated: false });
  });

  it('ignores excluded shots', () => {
    const shots = [
      ...[1, 2, 3].map((n) => drip(n, 4)),
      ...[4, 5, 6].map((n) => drip(n, 6)),
      ...[7, 8].map((n) => drip(n, 30, { excluded: true })),
    ];
    expect(typicalDrip(shots, 'm', IMS)).toEqual({ grams: 5, estimated: false });
  });

  it('ignores choked shots', () => {
    const shots = [
      ...[1, 2, 3].map((n) => drip(n, 4)),
      ...[4, 5, 6].map((n) => drip(n, 6)),
      ...[7, 8].map((n) => drip(n, 30, { choked: true })),
    ];
    expect(typicalDrip(shots, 'm', IMS)).toEqual({ grams: 5, estimated: false });
  });

  it('recognises both names of the pressurized basket', () => {
    expect(isPressurized('Pressurized (מקורית)')).toBe(true);
    expect(basketKey('Pressurized')).toBe(basketKey('Pressurized (מקורית)'));
  });
});

describe('validateMeasurements', () => {
  const check = (over: object) => validateMeasurements({ ...ok, ...over }, 16);
  it('accepts a normal shot', () => expect(check({})).toEqual({ errors: [], warnings: [] }));
  it('requires all four measurements', () => {
    expect(check({ dose: null, stop: null, final: null, time: null }).errors)
      .toEqual(['dose-missing', 'stop-missing', 'final-missing', 'time-missing']);
    expect(check({ time: 0 }).errors).toEqual(['time-missing']);
  });
  it('allows an explicit unmeasured stop', () => {
    expect(check({ stop: null, stopNotMeasured: true }).errors).toEqual([]);
  });
  it('blocks a stop above the final weight', () => {
    expect(check({ stop: 33 }).errors).toEqual(['stop-above-final']);
  });
  it('asks about unlikely values', () => {
    expect(check({ final: 37 }).warnings).toEqual(['drip-high']);
    expect(check({ time: 7 }).warnings).toEqual(['time-short']);
    expect(check({ time: 71 }).warnings).toEqual(['time-long']);
    expect(check({ stop: 12, final: 15 }).warnings).toEqual(['ratio-low']);
    expect(check({ stop: 62, final: 65 }).warnings).toEqual(['ratio-high']);
    expect(check({ dose: 18.5 }).warnings).toEqual(['dose-unusual']);
  });
  it('warns on a drip just above 8 g', () => {
    expect(check({ stop: 28.2, final: 36.3 }).warnings).toEqual(['drip-high']);
  });
  // כל מקרה גבול בודד: שאר הערכים בטווח, כך שרק הגבול הנבדק מופעל
  it('does not warn at a drip of exactly 8 g (floating point gives 8.000000000000004)', () => {
    expect(check({ stop: 28.2, final: 36.2 }).warnings).toEqual([]);
  });
  it('does not warn at exactly 8 s or 70 s', () => {
    expect(check({ time: 8 }).warnings).toEqual([]);
    expect(check({ time: 70 }).warnings).toEqual([]);
  });
  it('does not warn at a ratio of exactly 1 or 4', () => {
    expect(check({ stop: 12, final: 16 }).warnings).toEqual([]);
    expect(check({ stop: 60, final: 64 }).warnings).toEqual([]);
  });
  it('does not warn at a dose exactly 2 g off (floating point gives 2.0000000000000018)', () => {
    expect(validateMeasurements({ ...ok, dose: 17.6 }, 15.6).warnings).toEqual([]);
    expect(validateMeasurements({ ...ok, dose: 13.6 }, 15.6).warnings).toEqual([]);
  });
});
