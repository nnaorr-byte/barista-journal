import { describe, expect, it } from 'vitest';
import type { Grinder, Shot } from '../domain/types';
import { bag, bean, grinder, shot } from './coffee/testData';
import {
  checkShot, draftDose, draftProblem, formDose, formGrinder, parseNumber, quickWeights, savedRecipe, type ShotFields,
} from './shotForm';

const fields: ShotFields = { dose: '16', stop: '28', stopNotMeasured: false, final: '32', time: '29', grind: '9.5' };
const check = (over: Partial<ShotFields> = {}, p: Partial<Parameters<typeof checkShot>[1]> = {}) =>
  checkShot({ ...fields, ...over }, { usualDose: 16, rating: 9, choked: false, ...p });
const clean = { missing: [], errors: [], warnings: [] };

describe('checkShot', () => {
  it('a normal shot passes', () => expect(check()).toEqual(clean));
  it('asks for every empty field', () => {
    expect(check({ dose: '', stop: '', final: '', time: '', grind: '' }, { rating: 0 }).missing)
      .toEqual(['גרם נכנס', 'משקל בעצירה', 'משקל סופי בכוס', 'זמן חליטה', 'דרגת טחינה', 'דירוג אישי']);
  });
  it('"not measured" replaces the stop weight, even when a number was left behind', () => {
    expect(check({ stop: '', stopNotMeasured: true })).toEqual(clean);
    expect(check({ stop: '50', stopNotMeasured: true })).toEqual(clean);
  });
  it('zero or below is a mistake, not a missing field', () => {
    const r = check({ time: '0', dose: '-1' });
    expect(r.missing).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });
  it('a stop above the final weight blocks', () => {
    expect(check({ stop: '33' }).errors).toHaveLength(1);
  });
  it('unlikely values only ask', () => {
    expect(check({ final: '37' })).toMatchObject({ errors: [], warnings: ['הטפטוף אחרי העצירה גדול מ-8 גרם'] });
    expect(check({ dose: '18.5' }).warnings).toHaveLength(1);
  });
  it('a choked shot needs dose and grind only', () => {
    expect(check({ stop: '', final: '', time: '' }, { choked: true, rating: 0 })).toEqual(clean);
    expect(check({ dose: '', grind: '' }, { choked: true }).missing).toEqual(['גרם נכנס', 'דרגת טחינה']);
  });
  it('an excluded shot needs no rating', () => expect(check({}, { rating: 0, excluded: true })).toEqual(clean));
  it('grind 0 is a real setting', () => expect(check({ grind: '0' })).toEqual(clean));
});

it('reads a decimal comma', () => expect(parseNumber('9,5')).toBe(9.5));

describe('formDose', () => {
  it('a dose that was typed or copied stays', () => {
    expect(formDose('17', 16.2, 16)).toBe('17');
    expect(formDose('', 16.2, 16)).toBe(''); // שדה שנמחק נשאר ריק
  });
  it('otherwise the recommended dose, and before it the default of the user', () => {
    expect(formDose(null, 17, 16)).toBe('17');
    expect(formDose(null, undefined, 18)).toBe('18');
    expect(formDose(null, undefined, undefined)).toBe('16');
  });
});

describe('quickWeights', () => {
  it('a quick shot starts from the stop and final weights of the previous shot', () => {
    expect(quickWeights(shot(1, { yieldStopGrams: 28, yieldGrams: 32.5 }))).toEqual({ stop: '28', final: '32.5' });
  });
  it('a weight that was never measured stays empty', () => {
    expect(quickWeights(shot(1, { yieldStopGrams: null, yieldGrams: 32 }))).toEqual({ stop: '', final: '32' });
    expect(quickWeights(shot(1, { yieldStopGrams: undefined, yieldGrams: 0 }))).toEqual({ stop: '', final: '' });
  });
});

describe('draftDose', () => {
  it('only a typed or copied dose comes back from a draft', () => {
    expect(draftDose({ dose: '17', doseTyped: true })).toBe('17');
    expect(draftDose({ dose: '16', doseTyped: false })).toBeNull();
    expect(formDose(draftDose({ dose: '16', doseTyped: false }), 17, 16)).toBe('17');
  });
  it('a draft from before the field counts as typed', () => {
    expect(draftDose({ dose: '16' })).toBe('16');
    expect(draftDose({})).toBeNull();
  });
});

describe('formGrinder', () => {
  const grinders: Grinder[] = [
    { ...grinder, id: 'a', isDefault: false }, { ...grinder, id: 'd' }, { ...grinder, id: 'c', isDefault: false },
  ];
  const newest = (grinderId: string): Shot[] => [shot(2, { grinderId }), shot(1, { grinderId: 'a' })];
  it('takes the chosen one, then the one of the newest shot, then the default', () => {
    expect(formGrinder('a', newest('c'), grinders)?.id).toBe('a');
    expect(formGrinder('', newest('c'), grinders)?.id).toBe('c');
    expect(formGrinder('gone', newest('c'), grinders)?.id).toBe('c');
    expect(formGrinder('', newest('gone'), grinders)?.id).toBe('d');
    expect(formGrinder('', [], grinders)?.id).toBe('d');
  });
  it('works without a default and without grinders', () => {
    expect(formGrinder('', [], [grinders[2]])?.id).toBe('c');
    expect(formGrinder('', newest('c'), [])).toBeUndefined();
  });
});

describe('savedRecipe', () => {
  const favorite = (n: number, over: Partial<Shot> = {}) => shot(n, { favorite: true, ...over });
  it('takes the newest saved shot of the beans', () => {
    const shots = [shot(4), favorite(3, { beanId: 'x' }), favorite(2), favorite(1)];
    expect(savedRecipe(shots, 'b', [grinder])?.id).toBe('s2');
    expect(savedRecipe(shots, 'y', [grinder])).toBeNull();
  });
  it('does not offer a grind from another numbering or from a deleted grinder', () => {
    const reset: Grinder = { ...grinder, dialResetAt: shot(2).createdAt };
    expect(savedRecipe([favorite(1, { grindSetting: 0.4 })], 'b', [reset])).toBeNull();
    expect(savedRecipe([favorite(2)], 'b', [reset])?.id).toBe('s2');
    expect(savedRecipe([favorite(1, { grinderId: 'gone' })], 'b', [grinder])).toBeNull();
  });
});

describe('draftProblem', () => {
  it('names what is no longer available', () => {
    expect(draftProblem('gone', 'bag', [bean], [bag])).toBe('bean');
    expect(draftProblem('b', 'gone', [bean], [bag])).toBe('bag');
  });
  it('an open bag is fine, and so is one not chosen yet', () => {
    expect(draftProblem('b', 'bag', [bean], [bag])).toBeNull();
    expect(draftProblem('b', '', [bean], [bag])).toBeNull();
    expect(draftProblem('', '', [bean], [bag])).toBeNull();
  });
});
