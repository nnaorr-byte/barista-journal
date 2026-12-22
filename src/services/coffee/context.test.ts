import { describe, expect, it } from 'vitest';
import type { Grinder, Shot } from '../../domain/types';
import { makeInRange, sameSetup, targetAt } from './context';
import { decide } from './decide';
import { bag, bean, grinder, shot, user } from './testData';

const good = (n: number, over: Partial<Shot> = {}) =>
  shot(n, { rating: 9, tasteTags: ['balanced'], brewTimeSec: 38, ...over });

describe('sameSetup', () => {
  const a = shot(1);
  it('needs the same bean, grinder, machine and basket', () => {
    expect(sameSetup(a, shot(2), grinder)).toBe(true);
    for (const over of [{ beanId: 'x' }, { grinderId: 'x' }, { machineId: 'x' }, { basketType: 'Pressurized' }]) {
      expect(sameSetup(a, shot(2, over), grinder)).toBe(false);
    }
  });
  it('separates the two sides of a dial change', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(2).createdAt };
    expect(sameSetup(a, shot(2), reset)).toBe(false);
    expect(sameSetup(shot(2), shot(3), reset)).toBe(true);
  });
});

describe('targetAt', () => {
  it('uses earlier shots only, never the shot itself', () => {
    const all = [good(1), good(2), good(3)];
    expect(targetAt(all[1], all, user, bean, grinder).recipe).toBeNull();
    expect(targetAt(all[2], all, user, bean, grinder).recipe?.shotIds).toHaveLength(2);
  });
});

describe('makeInRange', () => {
  const inRange = (s: Shot, before: Shot[] = []) =>
    makeInRange(user, [bean], [grinder], [...before, s])(s);
  it('judges with the engine limits: 25–34 s at 28 g', () => {
    expect([24, 25, 34, 35].map((t) => inRange(shot(9, { brewTimeSec: t })))).toEqual([false, true, true, false]);
  });
  it('widens to a confirmed recipe', () => {
    expect(inRange(shot(9, { brewTimeSec: 40 }))).toBe(false);
    expect(inRange(shot(9, { brewTimeSec: 40 }), [good(1), good(2)])).toBe(true);
  });
  it('says so when it cannot know', () => {
    expect(inRange(shot(9, { yieldStopGrams: null }))).toBeNull();
    expect(inRange(shot(9, { basketType: 'Pressurized' }))).toBeNull();
    expect(inRange(shot(9, { beanId: 'gone' }))).toBeNull();
    expect(inRange(shot(9, { grinderId: 'gone' }))).toBeNull();
    expect(makeInRange(undefined, [bean], [grinder], [])(shot(9))).toBeNull();
  });
  it('counts a shot under 6 s as out of range', () => {
    expect(inRange(shot(9, { brewTimeSec: 5 }))).toBe(false);
  });
});

// אחרי שמאשרים עצירה חדשה, השוט האחרון עדיין נעצר בישנה
describe('an accepted stop that was not tried yet', () => {
  const run = (over: Partial<Shot>, acceptedStopGrams: number | null) => decide({
    shot: shot(5, over), shots: [shot(5, over)], user, bean: { ...bean, acceptedStopGrams },
    bag, bags: [bag], grinder,
  });
  it('asks for the new stop instead of saying nothing is left', () => {
    const thin = run({ tasteTags: ['balanced'], strength: 'thin' }, 26);
    expect(thin).toMatchObject({ change: { kind: 'repeat' }, reason: 'stop-missed', next: { stop: 26 } });
    const strong = run({ tasteTags: ['balanced'], strength: 'strong' }, 30);
    expect(strong).toMatchObject({ change: { kind: 'repeat' }, reason: 'stop-missed', next: { stop: 30 } });
  });
});
