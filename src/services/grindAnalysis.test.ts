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

  // count שוטים זהים, החל מהיום from
  const same = (from: number, count: number, over: Partial<Shot>) =>
    Array.from({ length: count }, (_, i) => shot(from + i, over));
  const text = (shots: Shot[]) => analyze(shots)!.conclusions.join('\n');
  const analyzeOn = (shots: Shot[], grinders: Grinder[]) => analyzeGrind({
    shots, beanId: 'b', bags: [bag], beans: [bean], grinders, refStop: 28,
    inRange: makeInRange(user, [bean], grinders, shots),
  });

  it('does not let a two-shot time band win, and says there is only one band', () => {
    const fast = same(1, 5, { grindSetting: 15, brewTimeSec: 29, rating: 6 });
    const two = [...fast, ...same(6, 2, { grindSetting: 14, brewTimeSec: 36, rating: 10 })];
    expect(analyze(two)?.winningTime).toMatchObject({ runnerUp: null, decisive: false });
    expect(text(two)).toContain('רק ברצועה אחת, 29–33 שניות, יש לפחות 3 שוטים שאפשר להשוות. אין רצועה שנייה להשוות אליה.');
    const three = [...fast, ...same(6, 3, { grindSetting: 14, brewTimeSec: 36, rating: 10 })];
    expect(analyze(three)?.winningTime).toMatchObject({ decisive: true });
  });
  it('does not treat identical ratings as an error of zero', () => {
    const pair = (other: number) => analyze([
      ...same(1, 3, { grindSetting: 15, brewTimeSec: 29, rating: 9 }),
      ...same(4, 3, { grindSetting: 14, brewTimeSec: 36, rating: other }),
    ])!;
    expect(pair(8).verdict?.se).toBe(0.6);
    expect(pair(8).winningTime?.se).toBe(0.6);
    expect(pair(8.5).verdict?.decisive).toBe(false);
    expect(pair(8.5).winningTime?.decisive).toBe(false);
  });
  it('three ratings against three, one point apart, do not decide', () => {
    const pair = (other: number) => analyze([
      ...same(1, 3, { grindSetting: 15, brewTimeSec: 29, rating: 9 }),
      ...same(4, 3, { grindSetting: 14, brewTimeSec: 36, rating: other }),
    ])!;
    expect(pair(8)).toMatchObject({ verdict: { decisive: false }, winningTime: { decisive: false } });
    expect(pair(7)).toMatchObject({ verdict: { decisive: true }, winningTime: { decisive: true } });
    expect(pair(8).verdict?.needed).toBeCloseTo(1.1431, 4);
    expect(pair(8).conclusions.join('\n')).toContain('ההפרש 1 נקודות קטן מדי. צריך יותר מפי שניים משגיאת המדידה (1.14) וגם 0.4 לפחות.');
    expect(pair(7).conclusions.join('\n')).toContain('(פי שניים משגיאת המדידה: 1.14).');
  });
  it('says which gap the time bands need, the same one that decides', () => {
    const pair = (other: number, count = 3) => analyze([
      ...same(1, count, { grindSetting: 15, brewTimeSec: 29, rating: 9 }),
      ...same(1 + count, count, { grindSetting: 14, brewTimeSec: 36, rating: other }),
    ])!;
    const needed = 'כדי להכריז צריך פער גדול מ-1.14.';
    expect(pair(8).winningTime?.needed).toBeCloseTo(1.1431, 4);
    const [open, decided] = [pair(8).conclusions[0], pair(7).conclusions[0]];
    expect(open).toContain(`הפער 1.0. ${needed}`);
    expect(decided).toContain(`פער של 2.0 נקודות. ${needed}`);
    for (const line of [open, decided]) expect(line).not.toContain('שגיאת');
    // גם במדגם גדול הפער חייב להיות מורגש
    expect(pair(8.7, 30).winningTime).toMatchObject({ needed: 0.4, decisive: false });
  });
  it('names the 0.4 minimum when only it stops the grinds from being decided', () => {
    // 9.0 מול 8.7, 60 שוטים בכל צד: הפער גדול מפי שניים משגיאת המדידה
    const result = analyze([
      ...same(1, 60, { grindSetting: 15, rating: 9 }),
      ...Array.from({ length: 60 }, (_, i) => shot(61 + i, { grindSetting: 14, rating: i % 10 < 7 ? 9 : 8 })),
    ])!;
    expect(result.verdict).toMatchObject({ decisive: false, deltaRating: 0.3 });
    expect(result.conclusions.join('\n')).toContain('אין הכרעה בין טחינה 15 ל-14: ההפרש 0.3 נקודות קטן מדי. '
      + 'צריך יותר מפי שניים משגיאת המדידה (0.26) וגם 0.4 לפחות. מהשוטים האלה אי אפשר לדעת');
  });
  it('gives the same answer to the same gap, whatever the averages are', () => {
    // 30 שוטים בכל צד: high מהם בדירוג top, והשאר נקודה מתחת
    const side = (from: number, top: number, high: number, over: Partial<Shot>) =>
      Array.from({ length: 30 }, (_, i) => shot(from + i, { ...over, rating: i < high ? top : top - 1 }));
    const pair = (a: [number, number], b: [number, number]) => analyze([
      ...side(1, ...a, { grindSetting: 15, brewTimeSec: 29 }),
      ...side(31, ...b, { grindSetting: 14, brewTimeSec: 36 }),
    ])!;
    // 9.0 מול 8.6, ואז 8.1 מול 7.7
    for (const result of [pair([9, 30], [9, 18]), pair([9, 3], [8, 21])]) {
      const lines = result.conclusions.join('\n');
      expect(result.winningTime).toMatchObject({ delta: 0.4, needed: 0.4, decisive: false });
      expect(lines).toContain('הפער 0.4. כדי להכריז צריך פער גדול מ-0.40.');
      // בכרטיס הדרגות כתוב "0.4 לפחות", ולכן 0.4 מספיק
      expect(result.verdict).toMatchObject({ deltaRating: 0.4, decisive: true });
      expect(lines).toContain('טחינה 15 עדיפה על 14 בפער של 0.4 נקודות');
    }
  });
  it('counts every shot rated like the third best among the good ones', () => {
    const rated = (ratings: number[]) => analyze(ratings.map((rating, i) =>
      shot(i + 1, { grindSetting: 14 + (i % 2), brewTimeSec: 28 + i, rating })))?.sweetSpot;
    expect(rated([9, 9, 7, 7, 5])).toMatchObject({ shots: 4, minRating: 7, timeMin: 28, timeMax: 31 });
    expect(rated([9, 9, 7, 6, 5])).toMatchObject({ shots: 3, minRating: 7 });
  });
  it('does not take the fine wall from an excluded choke', () => {
    const shots = (excluded?: boolean) => [
      shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 15 }), shot(3, { grindSetting: 13, choked: true, rating: 0, excluded }),
    ];
    expect(analyze(shots())?.floor).toBe(13);
    expect(analyze(shots(true))?.floor).toBeNull();
  });
  it('takes the grinder of the newest shot, not the most used one', () => {
    const newer: Grinder = { ...grinder, id: 'n', name: 'Newer' };
    const result = analyzeOn([
      ...same(1, 5, { grindSetting: 14 }), shot(6, { grindSetting: 30 }),
      shot(7, { grinderId: 'n', grindSetting: 3 }), shot(8, { grinderId: 'n', grindSetting: 4 }),
    ], [grinder, newer]);
    expect(result?.grinderName).toBe('Newer');
    expect(result?.rows.map((r) => r.grindSetting)).toEqual([3, 4]);
  });
  it('skips a deleted grinder even when it has the most and newest shots', () => {
    const result = analyze([
      shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 15 }),
      ...same(3, 4, { grinderId: 'gone', grindSetting: 30 }),
    ]);
    expect(result?.grinderName).toBe('Test');
    expect(result?.rows.map((r) => r.grindSetting)).toEqual([14, 15]);
  });
  it('shows nothing after a dial change with no later shot', () => {
    const shots = [shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 15 })];
    expect(analyze(shots, { ...grinder, dialResetAt: shot(3).createdAt })).toBeNull();
  });
  it('counts the shots left out of the time figures', () => {
    const result = analyze([
      shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 15 }),
      shot(3, { grindSetting: 15, yieldStopGrams: null }),
      shot(4, { grindSetting: 15, basketType: 'Pressurized (מקורית)' }),
    ]);
    expect(result?.untimed).toBe(2);
    expect(analyze([shot(1, { grindSetting: 14 }), shot(2)])?.untimed).toBe(0);
  });
  it('says "most of them" only for more than half of the good shots', () => {
    const shots = (grinds: number[]) => [
      ...grinds.map((grindSetting, i) => shot(i + 1, { grindSetting, brewTimeSec: 29, rating: 10 })),
      ...same(5, 3, { grindSetting: 15, brewTimeSec: 36, rating: 5 }),
    ];
    const half = analyze(shots([14, 14, 15, 16]))!;
    expect(half.winningTime?.best.grindMajority).toBe(false);
    expect(half.sweetSpot?.grindMajority).toBe(false);
    expect(half.conclusions.join('\n')).toContain('טחינה 14–16');
    expect(half.conclusions.join('\n')).not.toContain('רובם');
    const most = text(shots([14, 14, 14, 16]));
    expect(most).toContain('טחינה 14–16, רובם 14');
    expect(most).toContain('טחינה 14–16 (רובם על 14)');
  });
  it('calls a grind more consistent only with 3 judged shots on both sides', () => {
    // ב-14 הדירוג גבוה וכל שוט שאפשר לשפוט מחוץ לטווח, ב-15 כולם בטווח
    const pair = (judged14: number, judged15: number) => [
      ...[0, 1, 2].map((i) => shot(i + 1, {
        grindSetting: 14, rating: 10, brewTimeSec: 5, yieldStopGrams: i < judged14 ? 28 : null,
      })),
      ...[0, 1, 2].map((i) => shot(i + 4, {
        grindSetting: 15, rating: 8, yieldStopGrams: i < judged15 ? 28 : null,
      })),
    ];
    expect(analyze(pair(1, 3))?.rows.map((r) => r.judgedShots)).toEqual([1, 3]);
    expect(text(pair(3, 3))).toContain('שים לב להיפוך');
    expect(text(pair(1, 3))).not.toContain('שים לב להיפוך');
    expect(text(pair(3, 1))).not.toContain('שים לב להיפוך');
  });
  it('says what the shots cannot tell', () => {
    const out = text([
      ...same(1, 3, { grindSetting: 14, rating: 8 }), ...same(4, 3, { grindSetting: 15, rating: 8 }),
    ]);
    expect(out).toContain('(1.14) וגם 0.4 לפחות. מהשוטים האלה אי אפשר לדעת אם אחת מהן טובה יותר.');
    expect(out).not.toContain('שתיהן');
    expect(out).toContain('הקשר בין הטחינה לזמן עדיין לא ברור. צריך לפחות 6 שוטים עם משקל עצירה, בשקית אחת ובכמה דרגות טחינה, וגם אז הקשר צריך להיות עקבי.');
    expect(out).not.toContain('בצעדים קטנים');
  });
});
