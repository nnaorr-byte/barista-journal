import { describe, expect, it } from 'vitest';
import type { DialInSession, Shot } from '../../domain/types';
import { decide } from './decide';
import { dialInState, sessionRecipe, shotToKeep } from './dialIn';
import { bag, bean, grinder, shot, user } from './testData';

const session: DialInSession = {
  id: 'd', userId: 'u', bagId: 'bag', status: 'active', startedAt: '', completedAt: null, bestShotId: null,
};
const state = (sessionShots: Shot[], before: Shot[] = [], over: Partial<DialInSession> = {}) => {
  const last = sessionShots[sessionShots.length - 1];
  const decision = decide({ shot: last, shots: [...before, ...sessionShots], user, bean, bag, bags: [bag], grinder });
  const recipe = sessionRecipe({ shot: last, sessionShots, user, bean, grinder });
  return dialInState({ decision, recipe, session: { ...session, ...over }, sessionShots });
};
const good = (n: number, over: Partial<Shot> = {}) => shot(n, { rating: 9, tasteTags: ['balanced'], ...over });

describe('dialInState', () => {
  it('flow first', () => {
    expect(state([shot(1, { brewTimeSec: 15 })])).toMatchObject({ phase: 'window', phaseStep: 1, readyToConfirm: false });
    expect(state([shot(1, { choked: true })]).phase).toBe('window');
  });
  it('then taste', () => {
    expect(state([shot(1, { tasteTags: ['sour'] })])).toMatchObject({ phase: 'taste', phaseStep: 2 });
  });
  it('one good shot waits for a second one', () => {
    expect(state([good(1)])).toMatchObject({ phase: 'confirm', phaseStep: 3, readyToConfirm: false });
    expect(state([good(1), good(2)])).toMatchObject({ phase: 'confirm', readyToConfirm: true, shotIndex: 2 });
  });
  it('a recipe from an earlier bag does not close a new dial-in', () => {
    const old = [good(1, { bagId: 'old' }), good(2, { bagId: 'old' })];
    expect(state([shot(5, { tasteTags: ['sour'] })], old).readyToConfirm).toBe(false);
  });
  it('a recipe stays ready after a weaker shot', () => {
    expect(state([good(1), good(2), shot(3, { tasteTags: ['sour'] })]).readyToConfirm).toBe(true);
  });
  it('the taste stage says the time is in range only when the time could be compared', () => {
    expect(state([shot(1, { tasteTags: ['sour'] })]).phaseLabel)
      .toBe('שלב 2 מתוך 3 — טעם: הזמן בטווח, מכוונים לפי הטעם');
    expect(state([shot(1, { tasteTags: ['sour'], yieldStopGrams: null })])).toMatchObject({
      phase: 'taste', phaseLabel: 'שלב 2 מתוך 3 — טעם: מכוונים לפי הטעם',
    });
  });
  it('a pressurized basket is never told that the time is in range', () => {
    expect(state([shot(1, { tasteTags: ['sour'], basketType: 'Pressurized (מקורית)' })])).toMatchObject({
      phase: 'taste', phaseLabel: 'שלב 2 מתוך 3 — טעם: מכוונים לפי הטעם',
    });
  });
  it('the confirm stage asks for a stop weight only while it is missing and needed', () => {
    const normal = 'שלב 3 מתוך 3 — אישור: שני שוטים טובים באותן הגדרות';
    expect(state([good(1)]).phaseLabel).toBe(normal);
    expect(state([good(1, { yieldStopGrams: null })])).toMatchObject({
      phase: 'confirm', readyToConfirm: false, phaseLabel: `${normal}, עם משקל עצירה`,
    });
    expect(state([good(1), good(2), good(3, { yieldStopGrams: null })])).toMatchObject({
      readyToConfirm: true, phaseLabel: normal,
    });
  });
  it('keeps the kind of the session, with a recipe and without one', () => {
    expect(state([shot(1, { tasteTags: ['sour'] })], [], { kind: 'recheck' }))
      .toMatchObject({ kind: 'recheck', phase: 'taste', readyToConfirm: false });
    expect(state([good(1), good(2)], [], { kind: 'recheck' }))
      .toMatchObject({ kind: 'recheck', phase: 'confirm', readyToConfirm: true });
    expect(state([good(1)]).kind).toBe('full');
  });
});

describe('shotToKeep', () => {
  it('takes the newest shot of the recipe', () => {
    const shots = [good(1), good(2), good(3, { rating: 10, grindSetting: 12 })];
    const recipe = sessionRecipe({ shot: shots[2], sessionShots: shots, user, bean, grinder });
    expect(shotToKeep(shots, recipe)?.id).toBe('s2');
  });
  it('without a recipe takes the best rated, the later one on a tie', () => {
    expect(shotToKeep([shot(1, { rating: 7 }), shot(2, { rating: 7 }), shot(3, { rating: 9, excluded: true })], null)?.id).toBe('s2');
    expect(shotToKeep([], null)).toBeNull();
  });
});
