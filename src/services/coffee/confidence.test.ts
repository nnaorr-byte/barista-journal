import { expect, it } from 'vitest';
import { rateConfidence } from './confidence';

const base = {
  measured: true, unclearTaste: false, usesLearnedGrinder: false, hasRecipe: false, comparableShots: 1, pressurized: false, notComparable: false,
};

it('rates confidence from evidence, with a reason', () => {
  expect(rateConfidence(base)).toEqual({ level: 'low', reason: 'few-shots' });
  expect(rateConfidence({ ...base, comparableShots: 3 })).toEqual({ level: 'medium', reason: 'enough-shots' });
  expect(rateConfidence({ ...base, hasRecipe: true })).toEqual({ level: 'high', reason: 'recipe' });
  expect(rateConfidence({ ...base, usesLearnedGrinder: true })).toEqual({ level: 'high', reason: 'grinder-learned' });
  expect(rateConfidence({ ...base, hasRecipe: true, unclearTaste: true }).level).toBe('low');
  expect(rateConfidence({ ...base, hasRecipe: true, measured: false }).level).toBe('low');
  expect(rateConfidence({ ...base, pressurized: true, measured: false, hasRecipe: true }))
    .toEqual({ level: 'low', reason: 'pressurized-basket' });
  expect(rateConfidence({ ...base, hasRecipe: true, measured: false, notComparable: true }))
    .toEqual({ level: 'low', reason: 'not-comparable' });
  expect(rateConfidence({ ...base, pressurized: true, notComparable: true }).reason).toBe('pressurized-basket');
});
