import { describe, expect, it } from 'vitest';
import type { AiAdvice } from '../domain/types';
import { shot } from '../services/coffee/testData';
import { dialInStepLine, isolateRanges, monthLabel, rangeText, recommendationConfidence } from './labels';

describe('recommendationConfidence', () => {
  it('says there are no shots of these beans when there are none', () => {
    expect(recommendationConfidence({ confidence: 'rules', basedOnShots: 0 }))
      .toBe('נקודת פתיחה בלבד: אין עדיין שוטים ללמוד מהם בפולים האלה.');
  });
  it('says what is missing when there are shots of these beans', () => {
    const text = 'נקודת פתיחה בלבד: אין שוט תקין של הפולים האלה על המטחנה והמספור הנוכחיים.';
    expect(recommendationConfidence({ confidence: 'rules', basedOnShots: 1 })).toBe(text);
    expect(recommendationConfidence({ confidence: 'rules', basedOnShots: 4 })).toBe(text);
  });
  it('counts the shots next to the level', () => {
    expect(recommendationConfidence({ confidence: 'low', basedOnShots: 1 }))
      .toBe('ביטחון נמוך · שוט אחד בפולים האלה');
    expect(recommendationConfidence({ confidence: 'medium', basedOnShots: 2 }))
      .toBe('ביטחון בינוני · 2 שוטים בפולים האלה');
    expect(recommendationConfidence({ confidence: 'high', basedOnShots: 15 }))
      .toBe('ביטחון גבוה · 15 שוטים בפולים האלה');
  });
  it('gives only the level when no shot of these beans can be counted', () => {
    expect(recommendationConfidence({ confidence: 'low', basedOnShots: 0 })).toBe('ביטחון נמוך');
    expect(recommendationConfidence({ confidence: 'medium', basedOnShots: 0 })).toBe('ביטחון בינוני');
  });
});

describe('dialInStepLine', () => {
  const advice: AiAdvice = {
    engineVersion: 3, tone: 'warn', lastShotSummary: '', diagnosis: '', changeKind: 'grind', changeLabel: '',
    instruction: '', expectedResult: '', confidenceReasons: [], warnings: [], recipeNote: null, reminder: '',
    targets: { doseGrams: 16, yieldGrams: 31.5, stopGrams: 28, grindSetting: 14, machineTemp: 'medium' },
  };
  it('says where the advice sent the next shot', () => {
    expect(dialInStepLine(shot(1, { aiAdvice: advice })).next).toBe('טחינה 14');
  });
  it('does not compare the targets with numbers that were edited since', () => {
    const line = dialInStepLine(shot(1, { aiAdvice: { ...advice, editedAfter: true } }));
    expect(line).toEqual({ input: '29ש · טחינה 15 · 31.5ג · לא תויג 6/10', next: 'השוט נערך אחרי ההמלצה' });
  });
});

const LRI = '\u2066';
const PDI = '\u2069';

describe('טווחי מספרים בתוך משפט עברי', () => {
  it('טווח נעטף כך שייקרא משמאל לימין', () => {
    expect(rangeText(28, 32)).toBe(`${LRI}28–32${PDI}`);
  });

  it('משפט מוכן: רק הטווחים נעטפים', () => {
    expect(isolateRanges('הטווח 28–32 שניות, טחינה 14')).toBe(`הטווח ${LRI}28–32${PDI} שניות, טחינה 14`);
  });

  it('יחסים ומספרים עשרוניים הם טווח אחד', () => {
    expect(isolateRanges('בין 1:1.8–1:2.4.')).toBe(`בין ${LRI}1:1.8–1:2.4${PDI}.`);
    expect(isolateRanges('15.8–16.5')).toBe(`${LRI}15.8–16.5${PDI}`);
  });

  it('קו מפריד שאינו בין מספרים לא נוגעים בו', () => {
    const text = 'שקית סבירה — אולי ננסה משהו חדש';
    expect(isolateRanges(text)).toBe(text);
  });
});

describe('שם חודש', () => {
  it('נכתב במלואו עם השנה', () => {
    expect(monthLabel('2026-12')).toBe('דצמבר 2026');
  });
});
