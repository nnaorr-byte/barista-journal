import { describe, expect, it } from 'vitest';
import type { DialInSession, Shot } from '../../domain/types';
import { decide } from './decide';
import { dialInState, sessionRecipe, shotToKeep } from './dialIn';
import { bag, bean, grinder, shot, user } from './testData';

const session: DialInSession = {
  id: 'd', userId: 'u', bagId: 'bag', status: 'active', startedAt: '', completedAt: null, bestShotId: null,
};
const state = (sessionShots: Shot[], before: Shot[] = []) => {
  const last = sessionShots[sessionShots.length - 1];
  const decision = decide({ shot: last, shots: [...before, ...sessionShots], user, bean, bag, bags: [bag], grinder });
  const recipe = sessionRecipe({ shot: last, sessionShots, user, bean, grinder });
  return dialInState({ decision, recipe, session, sessionShots });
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
