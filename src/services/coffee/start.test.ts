import { describe, expect, it } from 'vitest';
import type { Grinder, Shot } from '../../domain/types';
import { startRecipe } from './start';
import { bean, grinder, shot, user } from './testData';

const start = (shots: Shot[], g: Grinder | undefined = grinder, b = bean) =>
  startRecipe({ user, bean: b, shots, grinder: g });
const good = (n: number, over: Partial<Shot> = {}) =>
  shot(n, { rating: 9, tasteTags: ['balanced'], bagId: 'old', ...over });

describe('startRecipe', () => {
  it('a returning bean starts from its confirmed grind and temperature', () => {
    const s = start([good(1, { grindSetting: 12, machineTemp: 'high' }), good(2, { grindSetting: 12, machineTemp: 'high' }),
      shot(3, { bagId: 'old', grindSetting: 18 })]);
    expect(s).toMatchObject({ source: 'recipe', grind: 12, temp: 'high', stop: 28 });
  });
  it('one good shot is not a recipe, but beats a later weak one', () => {
    expect(start([good(1, { grindSetting: 12 }), shot(2, { grindSetting: 18 })]))
      .toMatchObject({ source: 'bean', grind: 12 });
  });
  it('a new bean starts where the grinder stands, at medium temperature', () => {
    expect(start([shot(1, { beanId: 'other', grindSetting: 9.5, machineTemp: 'high' })]))
      .toMatchObject({ source: 'grinder', grind: 9.5, temp: 'medium' });
  });
  it('ignores numbers from before a dial change and from other grinders', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(5).createdAt };
    expect(start([good(1), good(2)], reset)).toMatchObject({ source: 'none', grind: null });
    expect(start([good(1, { grinderId: 'x' })])).toMatchObject({ source: 'none', grind: null });
  });
  it('skips choked and excluded shots', () => {
    expect(start([shot(1, { grindSetting: 14 }), shot(2, { grindSetting: 5, choked: true }),
      shot(3, { grindSetting: 6, excluded: true })])).toMatchObject({ grind: 14 });
  });
  it('works with an empty journal', () => {
    expect(start([], undefined)).toMatchObject({
      source: 'none', dose: 16, stop: 28, expectedFinal: 31.5, finalEstimated: true, grind: null, temp: 'medium',
    });
  });
  it('uses the stop accepted for the bean and the measured drip', () => {
    const s = start([1, 2, 3].map((n) => shot(n, { yieldGrams: 32 })), grinder, { ...bean, acceptedStopGrams: 26 });
    expect(s).toMatchObject({ stop: 26, expectedFinal: 30, finalEstimated: false });
  });
  it('starts one increment above a choke wall of this bean, even from a confirmed recipe', () => {
    const s = start([good(1, { grindSetting: 12 }), good(2, { grindSetting: 12 }),
      shot(3, { grindSetting: 12, choked: true, rating: 2 }), shot(4, { grindSetting: 13, rating: 7 })]);
    expect(s).toMatchObject({ grind: 13 });
  });
  it('starts one increment above a choke wall of this bean, from one good shot without a recipe', () => {
    const s = start([good(1, { grindSetting: 12 }), shot(2, { grindSetting: 12, choked: true, rating: 2 }),
      shot(3, { grindSetting: 13, rating: 7 })]);
    expect(s).toMatchObject({ source: 'bean', grind: 13 });
  });
  it('a choked shot of another bean does not move the start', () => {
    const s = start([good(1, { grindSetting: 12 }), good(2, { grindSetting: 12 }),
      shot(3, { beanId: 'other', grindSetting: 13, choked: true, rating: 2 })]);
    expect(s).toMatchObject({ grind: 12 });
  });
  it('a shot recorded above the grinder scale starts at scaleMax', () => {
    expect(start([good(1, { grindSetting: 45 })])).toMatchObject({ source: 'bean', grind: 40 });
  });
  it('says why the start grind differs from the wanted one', () => {
    expect(start([good(1, { grindSetting: 12 })])).toMatchObject({ moved: null });
    expect(start([good(1, { grindSetting: 12 }), shot(2, { grindSetting: 12, choked: true, rating: 2 })]))
      .toMatchObject({ grind: 13, moved: 'choke' });
    expect(start([good(1, { grindSetting: 45 })])).toMatchObject({ grind: 40, moved: 'scale' });
    expect(start([good(1, { grindSetting: 3 })], { ...grinder, scaleMin: 5 }))
      .toMatchObject({ grind: 5, moved: 'scale' });
    // גם כשיש קיר חניקה, דרגה שנחתכה בראש הסקאלה נחתכה בגלל הסקאלה
    expect(start([good(1, { grindSetting: 45 }), shot(2, { grindSetting: 12, choked: true, rating: 2 })]))
      .toMatchObject({ grind: 40, moved: 'scale' });
    expect(start([])).toMatchObject({ grind: null, moved: null });
  });
  it('says whether the grind comes from a good shot', () => {
    expect(start([good(1), shot(2)])).toMatchObject({ source: 'bean', knownGood: true });
    expect(start([good(1), good(2)])).toMatchObject({ source: 'recipe', knownGood: true });
    expect(start([shot(1, { bagId: 'old' })])).toMatchObject({ source: 'bean', knownGood: false });
    expect(start([shot(1, { beanId: 'other', rating: 9, tasteTags: ['balanced'] })]))
      .toMatchObject({ source: 'grinder', knownGood: false });
  });
  it('an excluded newest shot on another basket and drip does not change expectedFinal', () => {
    const ims = [4, 5, 6].map((n) => good(n, { grindSetting: 12, yieldGrams: 31.5 }));
    const other = [1, 2, 3].map((n) => shot(n, { grindSetting: 12, basketType: 'Other', yieldGrams: 36, rating: 6 }));
    const s = start([...other, ...ims, shot(7, { basketType: 'Other', yieldGrams: 36, excluded: true })]);
    expect(s).toMatchObject({ expectedFinal: 31.5, finalEstimated: false });
  });
});
