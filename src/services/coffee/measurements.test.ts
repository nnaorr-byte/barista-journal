import { describe, expect, it } from 'vitest';
import {
  basketKey, comparableTime, isPressurized, shotMetrics, typicalDrip, validateMeasurements,
} from './measurements';
import { shot } from './testData';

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
  it('flags shots it cannot convert', () => {
    expect(sec(28, 6)).toEqual({ status: 'too-fast', sec: 6 });
    expect(sec(19, 28)).toEqual({ status: 'not-comparable' });
    expect(sec(41, 28)).toEqual({ status: 'not-comparable' });
    expect(sec(28, 0)).toEqual({ status: 'unmeasured' });
    expect(comparableTime(shot(1, { yieldStopGrams: null }), 28)).toEqual({ status: 'unmeasured' });
  });
});

describe('typicalDrip', () => {
  it('estimates 3.5 g until three shots were measured', () => {
    const two = [shot(1), shot(2)];
    expect(typicalDrip(two, 'm', 'IMS/מקצועית')).toEqual({ grams: 3.5, estimated: true });
  });
  it('takes the median of the last ten on the same basket, whatever its spelling', () => {
    const old = shot(0, { yieldGrams: 36 });
    const ten = Array.from({ length: 10 }, (_, i) => shot(i + 1, { yieldGrams: 32 }));
    const other = shot(20, { basketType: 'Pressurized', yieldGrams: 35 });
    expect(typicalDrip([old, ...ten, other], 'm', 'IMS / מקצועית')).toEqual({ grams: 4, estimated: false });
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
});
