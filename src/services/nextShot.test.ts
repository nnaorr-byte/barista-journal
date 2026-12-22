import { describe, expect, it } from 'vitest';
import type { DialInSession, Grinder, Shot } from '../domain/types';
import { bag, bean, grinder, shot, user } from './coffee/testData';
import { nextShotRecommendation, repeatShot } from './nextShot';

const next = (shots: Shot[], over: Partial<Parameters<typeof nextShotRecommendation>[0]> = {}) =>
  nextShotRecommendation({ user, bean, bag, bags: [bag], shots, grinders: [grinder], sessions: [], ...over });

describe('nextShotRecommendation', () => {
  it('judges the last shot of the bag, in any input order', () => {
    const shots = [shot(1, { brewTimeSec: 40 }), shot(3, { brewTimeSec: 15 }), shot(2)];
    const n = next(shots);
    expect(n.judged?.id).toBe('s3');
    expect(n.advice?.changeKind).toBe('grind');
    expect(n.recommendation).toMatchObject({
      doseGrams: 16, stopAtGrams: 28, yieldGrams: 31.5, ratio: 2, brewTimeSecMin: 27, brewTimeSecMax: 32,
    });
    expect(n.recommendation.grindSetting).toBe(n.advice?.targets.grindSetting);
  });
  it('goes past an excluded shot, but not past a choked one', () => {
    expect(next([shot(1), shot(2, { excluded: true })]).judged?.id).toBe('s1');
    expect(next([shot(1), shot(2, { choked: true })]).judged?.id).toBe('s2');
  });
  it('a bag without shots gets a starting recipe and no advice', () => {
    const n = next([shot(1, { bagId: 'old', grindSetting: 13 })]);
    expect(n).toMatchObject({ advice: null, judged: null, start: 'bean' });
    expect(n.recommendation).toMatchObject({ grindSetting: 13, brewTimeSecMin: 27, brewTimeSecMax: 32 });
  });
  it('does not judge a shot from before the dial change', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(2).createdAt };
    expect(next([shot(1)], { grinders: [reset] })).toMatchObject({ judged: null, start: 'none' });
  });
  it('a stop offer does not change the recipe until it is accepted', () => {
    const thin = [shot(1, { tasteTags: ['balanced'], strength: 'thin' })];
    const offered = next(thin);
    expect(offered.advice?.stopOffer).toEqual({ from: 28, to: 26 });
    expect(offered.recommendation.stopAtGrams).toBe(28);
    expect(next(thin, { bean: { ...bean, acceptedStopGrams: 26 } }).recommendation)
      .toMatchObject({ stopAtGrams: 26, brewTimeSecMin: 26, brewTimeSecMax: 30 });
  });
  it('adds the stage only while a dial-in of this bag is active', () => {
    const session: DialInSession = {
      id: 'd', userId: 'u', bagId: 'bag', status: 'active', startedAt: '', completedAt: null, bestShotId: null,
    };
    const shots = [shot(2, { dialInSessionId: 'd' }), shot(1, { dialInSessionId: 'd' })];
    const n = next(shots, { sessions: [session] });
    expect(n.sessionShots.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(n.advice?.dialIn).toMatchObject({ shotIndex: 2 });
    expect(next(shots, { sessions: [{ ...session, status: 'dialed-in' }] }).advice?.dialIn).toBeNull();
    expect(next(shots, { sessions: [{ ...session, bagId: 'other' }] }).advice?.dialIn).toBeNull();
  });
  it('puts the lead reason first', () => {
    expect(next([shot(1)], { leadReason: 'שקית חדשה' }).recommendation.reasons[0]).toBe('שקית חדשה');
  });
});

describe('repeatShot', () => {
  it('keeps the normal stop and range, not those of the repeated shot', () => {
    const base = next([shot(1)]).recommendation;
    const old = shot(1, { grindSetting: 11, doseGrams: 16.2, brewTimeSec: 41, yieldStopGrams: 33 });
    expect(repeatShot(old, base, 'x')).toMatchObject({
      grindSetting: 11, doseGrams: 16.2, stopAtGrams: 28, brewTimeSecMin: 27, brewTimeSecMax: 32, reasons: ['x'],
    });
  });
});
