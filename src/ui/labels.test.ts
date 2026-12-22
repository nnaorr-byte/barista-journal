import { describe, expect, it } from 'vitest';
import { recommendationConfidence } from './labels';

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
});
