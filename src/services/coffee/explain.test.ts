import { describe, expect, it } from 'vitest';
import type { Bag, Bean, Shot } from '../../domain/types';
import { decide } from './decide';
import { explain } from './explain';
import { bag, bean, grinder, learned4, shot, user } from './testData';

const run = (over: Partial<Shot>, before: Shot[] = [], b: Partial<Bean> = {}, g: Partial<Bag> = {}) => {
  const s = shot(20, over);
  const theBag = { ...bag, ...g };
  const decision = decide({
    shot: s, shots: [...before, s], user, bean: { ...bean, ...b }, bag: theBag, bags: [theBag], grinder,
  });
  return { decision, advice: explain({ decision, shot: s, grinder, dialIn: null }) };
};
const sour = { tasteTags: ['sour' as const] };
const balanced = { tasteTags: ['balanced' as const] };

describe('explain', () => {
  it('19 s with a learned grinder: the move, the expected time and why it is trusted', () => {
    const { advice } = run({ brewTimeSec: 19, ...sour }, learned4);
    expect(advice).toMatchObject({
      engineVersion: 3, changeKind: 'grind', changeLabel: 'טחינה 12', tone: 'warn', confidenceLevel: 'high',
      targets: { grindSetting: 12, stopGrams: 28, doseGrams: 16 },
      basis: ['16 גרם נכנס · עצירה ב-28 · 31.5 בכוס · 19 שניות', 'יחס 1:2.0 · טפטוף 3.5 גרם · זרימה 1.47 גרם לשנייה'],
    });
    expect(advice.diagnosis).toContain('27–32');
    expect(advice.instruction).toContain('טחן דק יותר: מ-15 ל-12');
    expect(advice.expectedResult).toContain('בערך 31 שניות');
    expect(advice.confidenceReasons[0]).toContain('4 שניות');
  });
  it('without a learned grinder shows the range, not a guess', () => {
    expect(run({ brewTimeSec: 19 }).advice.expectedResult).toContain('המטרה: 27–32 שניות עד 28 גרם');
  });
  it('shows the comparable time only when it differs from the measured one', () => {
    expect(run({ brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41.5 }).advice.basis?.[2]).toContain('22 שניות עד 28 גרם');
    expect(run({}).advice.basis).toHaveLength(2);
  });
  it('a missing stop: no flow and no drip, and it says so', () => {
    const { advice } = run({ yieldStopGrams: null, ...balanced });
    expect(advice.basis).toEqual(['16 גרם נכנס · העצירה לא נמדדה · 31.5 בכוס · 29 שניות', 'יחס 1:2.0']);
    expect(advice.confidenceLevel).toBe('low');
    expect(advice.confidenceReasons[0]).toContain('העצירה');
  });
  it('a stop offer waits for an answer and does not change the target', () => {
    const { advice } = run({ ...balanced, strength: 'thin' });
    expect(advice).toMatchObject({ changeKind: 'stop', stopOffer: { from: 28, to: 26 }, targets: { stopGrams: 28 } });
  });
  it('names the original complaint when nothing is left or the offer was declined', () => {
    const declined = run({ ...balanced, strength: 'thin' }, [], {}, { stopOfferDeclined: true });
    expect(declined.decision.reason).toBe('stop-declined');
    expect(declined.advice.diagnosis).toContain('מאוזן, דליל');
  });
  it('an accepted stop shows its own time range', () => {
    expect(run({ brewTimeSec: 15, yieldStopGrams: 30, yieldGrams: 33.5 }, [], { acceptedStopGrams: 30 }).advice.diagnosis)
      .toContain('29–34');
  });
  it('every situation reads as a full sentence, with no broken values and no extraction claims', () => {
    const cases: Parameters<typeof run>[] = [
      [{ excluded: true }], [{ choked: true, brewTimeSec: 0, yieldGrams: 0, yieldStopGrams: null }],
      [{ flowSeen: 'spurting' }], [{ flowSeen: 'one-sided' }, [shot(19, { flowSeen: 'spurting' })]],
      [{ rating: 9, ...balanced }], [{ doseGrams: 17 }], [{ yieldStopGrams: 45, yieldGrams: 48 }],
      [{ brewTimeSec: 15 }], [{ brewTimeSec: 45 }], [{ brewTimeSec: 45, grindSetting: 40 }],
      [{ vsPrevious: 'worse', grindSetting: 14 }, [shot(19)]], [{}], [{ tasteTags: ['sour', 'bitter'] }],
      [{ tasteTags: ['sour', 'bitter'] }, [shot(19, { tasteTags: ['sour', 'bitter'] })]],
      [{ tasteTags: ['flat'] }], [sour], [{ tasteTags: ['bitter'] }], [{ ...balanced, strength: 'strong' }],
      [balanced], [{ ...balanced, strength: 'thin', yieldStopGrams: null }],
      [{ ...balanced, strength: 'thin', yieldStopGrams: 31, yieldGrams: 34 }],
      [{ basketType: 'Pressurized', ...sour }], [{ brewTimeSec: 5 }],
    ];
    const seen = new Set<string>();
    for (const c of cases) {
      const { decision, advice } = run(...c);
      seen.add(decision.reason);
      const all = [advice.diagnosis, advice.instruction, advice.changeLabel, advice.expectedResult,
        ...advice.confidenceReasons, ...(advice.basis ?? [])];
      for (const text of all) {
        expect(text.length, decision.reason).toBeGreaterThan(3);
        expect(text, decision.reason).not.toMatch(/undefined|null|NaN|Infinity|%|TDS/);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(19);
  });
});

describe('explain: only what the engine checked', () => {
  const sourCase = { tasteTags: ['sour' as const] };
  const balancedCase = { tasteTags: ['balanced' as const] };

  it('balanced without a usable time does not claim the time is in range', () => {
    const noStop = run({ ...balancedCase, yieldStopGrams: null });
    expect(noStop.decision.reason).toBe('balanced');
    expect(noStop.advice.diagnosis).toBe('הטעם מאוזן. אין סיבה לשנות.');
    const pressurized = run({ ...balancedCase, basketType: 'Pressurized' });
    expect(pressurized.decision.reason).toBe('balanced');
    expect(pressurized.advice.diagnosis).toBe('הטעם מאוזן. אין סיבה לשנות.');
  });
  it('balanced with a measured stop says the time is in range', () => {
    const { decision, advice } = run({ ...balancedCase, brewTimeSec: 29 });
    expect(decision.reason).toBe('balanced');
    expect(advice.diagnosis).toBe('הזמן בטווח והטעם מאוזן. אין סיבה לשנות.');
  });
  it('taste missing with a usable time', () => {
    const { decision, advice } = run({ brewTimeSec: 29 });
    expect(decision.reason).toBe('taste-missing');
    expect(advice.diagnosis).toBe('הזמן בסדר, אבל לא נרשם אם הטעם חמוץ, מאוזן או מר, ולכן אין לפי מה לכוון.');
  });
  it('taste missing without a usable time', () => {
    const { decision, advice } = run({ brewTimeSec: 29, yieldStopGrams: null });
    expect(decision.reason).toBe('taste-missing');
    expect(advice.diagnosis).toBe('לא נרשם אם הטעם חמוץ, מאוזן או מר, ולכן אין לפי מה לכוון.');
  });
  it('taste missing with only the strength recorded uses the same taste sentence', () => {
    const { decision, advice } = run({ brewTimeSec: 29, strength: 'thin' });
    expect(decision.reason).toBe('taste-missing');
    expect(advice.diagnosis).toContain('לא נרשם אם הטעם חמוץ, מאוזן או מר');
  });
  it('nothing left after an accepted stop that is still thin speaks only of the stop', () => {
    const { decision, advice } = run({ ...balancedCase, strength: 'thin', yieldStopGrams: 26, yieldGrams: 29 }, [], { acceptedStopGrams: 26 });
    expect(decision.reason).toBe('nothing-left');
    expect(advice.diagnosis).toBe('הטעם: מאוזן, דליל. אין עצירה אחרת להציע בפולים האלה.');
  });
  it('pressurized basket with a learned grinder shows no seconds', () => {
    const { advice } = run({ basketType: 'Pressurized', brewTimeSec: 19, ...sourCase }, learned4);
    expect(advice.expectedResult).toMatch(/^המטרה: עצירה ב-28 גרם, /);
    expect(advice.expectedResult).not.toContain('שניות');
  });
  it('stopped at 38 g after 28 s gives the range at 28 g and the equivalent time', () => {
    const { decision, advice } = run({ brewTimeSec: 28, yieldStopGrams: 38, yieldGrams: 41.5 });
    expect(decision.reason).toBe('too-fast');
    expect(advice.diagnosis).toBe('מהיר מדי: הטווח שלך הוא 27–32 שניות עד 28 גרם, והשוט הזה שווה ל-22 שניות.');
  });
  it('accepted 30 g stop, stopped at 30 g after 15 s: range at 30 g and no equivalent line', () => {
    const { decision, advice } = run({ brewTimeSec: 15, yieldStopGrams: 30, yieldGrams: 33.5 }, [], { acceptedStopGrams: 30 });
    expect(decision.reason).toBe('too-fast');
    expect(advice.diagnosis).toBe('מהיר מדי: הטווח שלך הוא 29–34 שניות עד 30 גרם.');
    expect(advice.basis).toHaveLength(2);
  });
  it('accepted 30 g stop, stopped at 28 g: the equivalent time is given up to 30 g', () => {
    const { advice } = run({ brewTimeSec: 27, yieldStopGrams: 28, yieldGrams: 31.5 }, [], { acceptedStopGrams: 30 });
    expect(advice.basis?.[2]).toMatch(/^שווה ערך ל-\d+ שניות עד 30 גרם$/);
  });
  it('rated 9 and stopped at 45 g does not say "again"', () => {
    const far = run({ rating: 9, ...balancedCase, yieldStopGrams: 45, yieldGrams: 48 });
    expect(far.advice.instruction).not.toContain('שוב');
    expect(far.advice.instruction).toBe('אל תשנה את ההגדרות. עצור ב-28 גרם.');
  });
  it('rated 9 and stopped at 28.5 g does say "again"', () => {
    const near = run({ rating: 9, ...balancedCase, brewTimeSec: 29, yieldStopGrams: 28.5, yieldGrams: 31.5 });
    expect(near.advice.instruction).toBe('אל תשנה דבר. עצור שוב ב-28 גרם.');
  });
  it('worse than previous with grind and temperature both changed does not claim one change', () => {
    const { decision, advice } = run({ vsPrevious: 'worse', grindSetting: 14, machineTemp: 'high' }, [shot(19, { machineTemp: 'medium' })]);
    expect(decision.reason).toBe('worse-than-previous');
    expect(advice.diagnosis).toBe('סימנת שהשוט יצא פחות טוב מהקודם.');
  });
  it('a grinder step of 0.25 shows 9.25, not a rounded value', () => {
    const fine = { ...grinder, scaleStep: 0.25 };
    const s = shot(20, { grindSetting: 9.25, brewTimeSec: 19, ...sourCase });
    const decision = decide({ shot: s, shots: [s], user, bean, bag, bags: [bag], grinder: fine });
    const advice = explain({ decision, shot: s, grinder: fine, dialIn: null });
    expect(advice.instruction).toContain('מ-9.25');
    expect(advice.instruction).not.toContain('9.3');
  });
  it('choked: one basis line and the confidence sentence about missing time and weight', () => {
    const { advice } = run({ choked: true, brewTimeSec: 0, yieldGrams: 0, yieldStopGrams: null });
    expect(advice.basis).toEqual(['16 גרם נכנס · המכונה נחנקה']);
    expect(advice.confidenceReasons[0]).toBe('המכונה נחנקה, ולכן אין זמן ומשקל להשוות.');
  });
  it('choked at the coarse end of the scale: there is nowhere to grind, so check the dose and the tamp', () => {
    const extra = 'המטחנה כבר בקצה הגס של הסקאלה: בדוק את כמות הקפה ואת ההידוק.';
    const choke = { choked: true, brewTimeSec: 0, yieldGrams: 0, yieldStopGrams: null };
    const atEnd = run({ ...choke, grindSetting: 40 });
    expect(atEnd.decision).toMatchObject({ reason: 'choked', change: { kind: 'repeat' } });
    expect(atEnd.advice.instruction).toBe(`חזור על אותן הגדרות ועצור ב-28 גרם. ${extra}`);
    const withRoom = run(choke);
    expect(withRoom.decision.change.kind).toBe('grind');
    expect(withRoom.advice.instruction).not.toContain('בקצה הגס');
  });
  it('uneven flow twice shows the target, not a prediction, also with a learned grinder', () => {
    const { decision, advice } = run({ flowSeen: 'spurting' }, [...learned4, shot(19, { flowSeen: 'spurting' })]);
    expect(decision).toMatchObject({ reason: 'uneven-flow-twice', change: { kind: 'grind' } });
    expect(decision.basis.grinder).not.toBeNull();
    expect(advice.expectedResult).toMatch(/^המטרה: 27–32 שניות עד 28 גרם, /);
  });
  it('keep without a measured stop does not say "nothing" or "again"', () => {
    const { decision, advice } = run({ rating: 9, ...balancedCase, yieldStopGrams: null });
    expect(decision.change.kind).toBe('keep');
    expect(advice.instruction).toBe('אל תשנה את ההגדרות. עצור ב-28 גרם.');
  });
  it('nothing left for a sour shot names everything that was ruled out', () => {
    // הזמן בצד האיטי, הטמפרטורה בקצה, והעצירה כבר הוזזה ונוסתה
    const { decision, advice } = run(
      { ...sourCase, machineTemp: 'high', brewTimeSec: 34, yieldStopGrams: 30, yieldGrams: 33.5 },
      [], { acceptedStopGrams: 30 },
    );
    expect(decision.reason).toBe('nothing-left');
    expect(advice.diagnosis).toBe('הטעם: חמוץ. טחינה, טמפרטורה ועצירה כבר נוסו מההגדרות האלה, או שאין להן לאן לזוז.');
    expect(advice.instruction).toContain('ייתכן שזה האופי של הפולים.');
  });
});

describe('explain: a good shot and its own time and stop', () => {
  const good = { rating: 9, ...balanced };
  const plain = 'דירוג 9 בלי תלונה על הטעם. הכוס קובעת.';
  const odd = 'דירוג 9 בלי תלונה על הטעם. הכוס קובעת, גם אם הזמן חריג.';

  it('mentions an unusual time only when the time is known and outside the range', () => {
    expect(run({ ...good, brewTimeSec: 21 }).advice.diagnosis).toBe(odd);
    expect(run({ ...good, brewTimeSec: 40 }).advice.diagnosis).toBe(odd);
    expect(run({ ...good, brewTimeSec: 5 }).advice.diagnosis).toBe(odd);
    for (const over of [
      { brewTimeSec: 27 }, { brewTimeSec: 32 }, { brewTimeSec: 21, yieldStopGrams: null },
      { brewTimeSec: 21, basketType: 'Pressurized' }, { brewTimeSec: 5, basketType: 'Pressurized' },
      { brewTimeSec: 21, yieldStopGrams: 45, yieldGrams: 48 },
    ]) {
      expect(run({ ...good, ...over }).advice.diagnosis).toBe(plain);
    }
  });
  it('expects the time of the shot itself when that time is outside the range', () => {
    const cup = 'בכוס בערך 31.5 גרם (הערכה).';
    expect(run({ ...good, brewTimeSec: 21 }).advice.expectedResult).toBe(`צפוי: בערך 21 שניות עד 28 גרם, כמו בשוט הזה, ${cup}`);
    expect(run({ ...good, brewTimeSec: 29 }).advice.expectedResult).toBe(`המטרה: 27–32 שניות עד 28 גרם, ${cup}`);
    // רק שוט טוב מתיר זמן חריג
    expect(run({ ...balanced, brewTimeSec: 26 }).advice.expectedResult).toContain('27–32');
  });
  it('gives the expected time at the stop of the beans, not of the shot', () => {
    expect(run({ ...good, brewTimeSec: 21 }, [], { acceptedStopGrams: 26 }).advice.expectedResult)
      .toMatch(/^צפוי: בערך 20 שניות עד 26 גרם, כמו בשוט הזה, /);
  });
  it('compares the time as it is shown, so the text never contradicts the range', () => {
    // 28 שניות ל-29.5 גרם הן 26.9 ל-28 גרם, ומוצגות כ-27
    const { advice } = run({ ...good, brewTimeSec: 28, yieldStopGrams: 29.5, yieldGrams: 33 });
    expect(advice.diagnosis).toBe(plain);
    expect(advice.expectedResult).toContain('27–32');
  });
  it('the label keeps the whole recipe only when the stop stays too', () => {
    const label = (over: Partial<Shot>, b: Partial<Bean> = {}) => run({ ...good, ...over }, [], b).advice.changeLabel;
    expect(label({})).toBe('שמור על המתכון');
    expect(label({ yieldStopGrams: 29 })).toBe('שמור על המתכון');
    expect(label({}, { acceptedStopGrams: 26 })).toBe('שמור על ההגדרות');
    expect(label({ yieldStopGrams: null })).toBe('שמור על ההגדרות');
  });
});

describe('explain: too strong or too thin', () => {
  const why = (strength: 'thin' | 'strong', yieldStopGrams: number) => {
    const { decision, advice } = run({ ...balanced, strength, yieldStopGrams, yieldGrams: yieldStopGrams + 3.5 });
    expect(decision.reason).toBe(strength);
    return advice.diagnosis;
  };
  it('does not promise that the offered stop helps when the shot already reached it', () => {
    expect(why('strong', 30)).toBe('הטעם מאוזן אבל חזק מדי, גם כשהשוט נעצר ב-30 גרם.');
    expect(why('strong', 31)).toBe('הטעם מאוזן אבל חזק מדי, גם כשהשוט נעצר ב-31 גרם.');
    expect(why('thin', 26)).toBe('הטעם מאוזן אבל דליל, גם כשהשוט נעצר ב-26 גרם.');
    expect(why('thin', 25)).toBe('הטעם מאוזן אבל דליל, גם כשהשוט נעצר ב-25 גרם.');
  });
  it('explains the direction when the shot did not reach the offered stop', () => {
    for (const stop of [28, 29]) expect(why('strong', stop)).toContain('מעט יותר נוזל');
    for (const stop of [28, 27]) expect(why('thin', stop)).toContain('פחות נוזל');
  });
});

describe('explain: offering the fixed stop back', () => {
  it('speaks of the fixed stop, not of these beans only', () => {
    const strong = { ...balanced, strength: 'strong' as const, yieldStopGrams: 26, yieldGrams: 29.5 };
    const { decision, advice } = run(strong, [], { acceptedStopGrams: 26 });
    expect(decision.change).toEqual({ kind: 'offer-stop', from: 26, to: 28 });
    expect(advice.instruction).toBe('אפשר לחזור לעצירה הקבועה שלך, 28 גרם, במקום 26. ההחלטה שלך.');
  });
  it('any other stop is for these beans only', () => {
    expect(run({ ...balanced, strength: 'thin' }).advice.instruction)
      .toBe('אפשר לנסות לעצור ב-26 גרם במקום 28, רק בפולים האלה. ההחלטה שלך.');
  });
});
