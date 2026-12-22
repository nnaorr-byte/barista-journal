import { describe, expect, it } from 'vitest';
import type { Shot } from '../../domain/types';
import { isGoodShot, readTaste } from './taste';
import { shot } from './testData';

const taste = (over: Partial<Shot>) => readTaste(shot(1, over));

describe('readTaste', () => {
  it('maps old tags onto two axes', () => {
    expect(taste({ tasteTags: ['sour'] }).flavour).toBe('sour');
    expect(taste({ tasteTags: ['dry'] }).flavour).toBe('bitter');
    expect(taste({ tasteTags: ['sour', 'bitter'] }).flavour).toBe('mixed');
    expect(taste({ tasteTags: ['flat'] }).flavour).toBe('flat');
    expect(taste({ tasteTags: ['sweet'] }).flavour).toBe('balanced');
    expect(taste({ tasteTags: ['watery'] })).toEqual({ flavour: null, strength: 'thin' });
    expect(taste({ body: 'poor' }).strength).toBe('thin');
    expect(taste({})).toEqual({ flavour: null, strength: null });
  });
  it('prefers the new strength answer over an old tag', () => {
    expect(taste({ tasteTags: ['watery'], strength: 'right' }).strength).toBe('right');
  });
});

describe('isGoodShot', () => {
  it('needs 8+ and no complaint', () => {
    expect(isGoodShot(shot(1, { rating: 8 }))).toBe(true);
    expect(isGoodShot(shot(1, { rating: 4, tasteTags: ['sweet'] }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 9, tasteTags: ['sour'] }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 9, strength: 'strong' }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 7 }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 9, tasteTags: ['sweet'] }))).toBe(true);
    expect(isGoodShot(shot(1, { rating: 9, tasteTags: ['balanced'] }))).toBe(true);
    expect(isGoodShot(shot(1, { rating: 9, strength: 'thin' }))).toBe(false);
    expect(isGoodShot(shot(1, { rating: 9, strength: 'right' }))).toBe(true);
  });
});
