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
