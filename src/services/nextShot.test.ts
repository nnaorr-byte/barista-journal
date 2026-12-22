import { describe, expect, it } from 'vitest';
import type { DialInSession, Grinder, Shot } from '../domain/types';
import { bag, bean, grinder, shot, user } from './coffee/testData';
import { adviceForShot, nextShotRecommendation, repeatShot } from './nextShot';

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
  it('widens the time range to a good shot outside it, like the card says', () => {
    const good = (over: Partial<Shot>) => next([shot(1, { rating: 9, tasteTags: ['balanced'], ...over })]);
    const fast = good({ brewTimeSec: 21 });
    expect(fast.recommendation).toMatchObject({ brewTimeSecMin: 21, brewTimeSecMax: 32 });
    expect(fast.advice?.expectedResult).toContain('בערך 21 שניות');
    expect(good({ brewTimeSec: 40 }).recommendation).toMatchObject({ brewTimeSecMin: 27, brewTimeSecMax: 40 });
    for (const over of [{ brewTimeSec: 29 }, { brewTimeSec: 26, rating: 6 }, { brewTimeSec: 21, yieldStopGrams: null }]) {
      expect(good(over).recommendation).toMatchObject({ brewTimeSecMin: 27, brewTimeSecMax: 32 });
    }
  });
  it('keeps recommending the dose of the good shot after it', () => {
    const good = shot(1, { rating: 9, tasteTags: ['balanced'], doseGrams: 17 });
    expect(next([good]).recommendation.doseGrams).toBe(17);
    const after = next([good, shot(2, { tasteTags: ['sour'], doseGrams: 17 })]);
    expect(after.recommendation.doseGrams).toBe(17);
    expect(after.advice?.instruction).not.toContain('שקול');
  });
  it('puts the lead reason first', () => {
    expect(next([shot(1)], { leadReason: 'שקית חדשה' }).recommendation.reasons[0]).toBe('שקית חדשה');
  });
});

describe('starting point sentence', () => {
  const old = (n: number, over: Partial<Shot> = {}) => shot(n, { bagId: 'old', grindSetting: 12, ...over });
  const good = (n: number, over: Partial<Shot> = {}) => old(n, { rating: 9, tasteTags: ['balanced'], ...over });
  const other = shot(5, { bagId: 'x', beanId: 'other' });
  it.each<[string, Shot[], string]>([
    ['a choke wall', [good(1), old(2, { choked: true, rating: 2 })],
      'המכונה כבר נחנקה בפולים האלה, ולכן מתחילים מעט גס מהדרגה שנחנקה.'],
    ['a grind outside the scale', [good(1, { grindSetting: 45 })],
      'הדרגה מהשוטים הקודמים מחוץ לסקאלה של המטחנה, ולכן מתחילים מהקצה שלה.'],
    ['a confirmed recipe', [good(1), good(2)],
      'פולים מוכרים: מתחילים מהטחינה ומהטמפרטורה של המתכון המאושר שלהם.'],
    ['a good shot', [good(1), old(2, { grindSetting: 18 })],
      'פולים מוכרים: מתחילים מהטחינה של השוט הטוב האחרון שלהם על המטחנה הזו.'],
    ['no good shot', [old(1)],
      'פולים מוכרים: מתחילים מהטחינה האחרונה שלהם על המטחנה הזו.'],
    ['a new bean', [other],
      'פולים חדשים: מתחילים מהדרגה של השוט התקין האחרון על המטחנה, והזמן של השוט הראשון יכוון.'],
    ['a seen bean without a usable shot here', [old(1, { excluded: true }), other],
      'אין עדיין שוט תקין של הפולים האלה על המטחנה הזו: מתחילים מהדרגה של השוט התקין האחרון עליה, והזמן של השוט הראשון יכוון.'],
    ['nothing to start from', [],
      'אין על המטחנה הזו שוט שאפשר להתחיל ממנו. התחל מאמצע הסקאלה, והזמן של השוט הראשון יכוון.'],
  ])('%s', (_, shots, text) => {
    expect(next(shots).recommendation.reasons[0]).toBe(text);
  });
});

describe('a grinder that moved since the judged shot', () => {
  const date = new Date(shot(1).createdAt).toLocaleDateString('he-IL');
  const byGrind = `ההמלצה נשענת על השוט מ-${date} בטחינה 15, ולא על השוט האחרון במטחנה. `;
  const byTemp = `ההמלצה נשענת על השוט מ-${date}, בטמפרטורה בינונית, ולא על השוט האחרון במטחנה. `;
  const check = (later: Shot, prefix: string) => {
    const plain = next([shot(1)]);
    const n = next([shot(1), later], { grinderId: 'g' });
    const diagnosis = `${prefix}${plain.advice!.diagnosis}`;
    expect(n.judged?.id).toBe('s1');
    expect(n.advice?.diagnosis).toBe(diagnosis);
    expect(n.recommendation.reasons[0]).toBe(`${diagnosis} ${n.advice!.instruction}`);
    expect(n.advice?.targets).toEqual(plain.advice?.targets);
  };
  it('says so after an excluded shot at another grind', () => {
    check(shot(2, { excluded: true, grindSetting: 12 }), byGrind);
  });
  it('says so after a shot of another bag, by the setting that differs', () => {
    check(shot(2, { bagId: 'old', beanId: 'other', grindSetting: 12 }), byGrind);
    check(shot(2, { bagId: 'old', beanId: 'other', grindSetting: 12, machineTemp: 'high' }), byGrind);
    check(shot(2, { bagId: 'old', beanId: 'other', machineTemp: 'high' }), byTemp);
  });
  it('"same settings" starts with turning the grinder back, only when it has moved', () => {
    const elsewhere = (over: Partial<Shot>) => shot(2, { bagId: 'old', beanId: 'other', ...over });
    const run = (judged: Shot, later: Shot) => next([judged, later], { grinderId: 'g' });
    const back = 'כוון את המטחנה בחזרה ל-15. ';
    const repeat = shot(1); // בלי טעם: חוזרים על אותן הגדרות
    const keep = shot(1, { rating: 9, tasteTags: ['balanced'] });
    for (const [judged, kind] of [[repeat, 'repeat'], [keep, 'none']] as const) {
      const plain = next([judged]).advice!;
      expect(plain.changeKind).toBe(kind);
      const moved = run(judged, elsewhere({ grindSetting: 12 }));
      expect(moved.advice?.instruction).toBe(back + plain.instruction);
      expect(moved.recommendation.reasons[0]).toContain(back + plain.instruction);
      expect(run(judged, elsewhere({ machineTemp: 'high' })).advice?.instruction).toBe(plain.instruction);
    }
    const third = run(shot(1, { grindSetting: 9.333333 }), elsewhere({}));
    expect(third.advice?.instruction).toMatch(/^כוון את המטחנה בחזרה ל-9.33. /);
    // מהלך טחינה כבר אומר לאיזו דרגה לכוון
    const move = run(shot(1, { brewTimeSec: 15 }), elsewhere({ grindSetting: 12 }));
    expect(move.advice).toMatchObject({ changeKind: 'grind' });
    expect(move.advice?.instruction).not.toContain('בחזרה');
  });
  it('says nothing when the grinder stands where the judged shot left it', () => {
    check(shot(2, { excluded: true }), '');
    check(shot(2, { bagId: 'old', beanId: 'other', grinderId: 'x', grindSetting: 12 }), '');
    expect(next([shot(1)]).advice?.diagnosis).not.toContain('ההמלצה נשענת');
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

describe('repeatShot after a good shot outside the range', () => {
  const judged = shot(5, { rating: 9, tasteTags: ['balanced'], brewTimeSec: 21, grindSetting: 17 });
  const range = (s: Shot) => {
    const { brewTimeSecMin, brewTimeSecMax } = repeatShot(s, next([shot(1), judged]).recommendation, 'x');
    return [brewTimeSecMin, brewTimeSecMax];
  };
  it('keeps the wider range only for that shot itself', () => {
    expect(range(judged)).toEqual([21, 32]);
    expect(range(shot(1))).toEqual([27, 32]);
  });
});

describe('adviceForShot', () => {
  it('uses only what the journal held at that moment', () => {
    const first = shot(1, { brewTimeSec: 40 });
    const context = { user, bean, bag, bags: [bag], grinder };
    expect(adviceForShot({ ...context, shot: first, shots: [first, shot(2), shot(3)] }))
      .toEqual(adviceForShot({ ...context, shot: first, shots: [first] }));
  });
});
