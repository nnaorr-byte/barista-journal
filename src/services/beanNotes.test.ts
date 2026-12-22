import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beanNotes } from './beanNotes';
import { bag, bean } from './coffee/testData';

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-06-01T12:00:00.000Z') }));
afterEach(() => vi.useRealTimers());

// קלויה לפני 100 יום
const roasted = { ...bag, roastDate: '2026-02-21T12:00:00.000Z' };
const opened = { ...roasted, openDate: '2026-05-22T12:00:00.000Z' };

describe('the roast age note of an aged roast', () => {
  it('a bean marked as aged', () => {
    expect(beanNotes({ ...bean, roastType: 'aged' }, opened, [])).toContain(
      'הקלייה בת 100 ימים, אבל הפולים סומנו כקלייה ישנה: הגזים יצאו מזמן, והזמן שנמדד הוא מהפתיחה.');
  });
  it('a bag that counts as aged by its dates', () => {
    expect(beanNotes(bean, opened, [])).toContain(
      'הקלייה בת 100 ימים, והשקית נפתחה 45 ימים או יותר אחריה, ולכן היא נחשבת קלייה ישנה: הגזים יצאו מזמן, והזמן שנמדד הוא מהפתיחה.');
  });
  it('a marked bean without an opening date', () => {
    expect(beanNotes({ ...bean, roastType: 'aged' }, roasted, [])).toEqual([
      'הקלייה בת 100 ימים, אבל הפולים סומנו כקלייה ישנה: הגזים יצאו מזמן.',
    ]);
  });
});
