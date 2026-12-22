import { describe, expect, it } from 'vitest';
import { checkShot, parseNumber, type ShotFields } from './shotForm';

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
