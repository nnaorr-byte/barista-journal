import { describe, expect, it } from 'vitest';
import type { AiAdvice, Shot } from '../domain/types';
import { shot } from './coffee/testData';
import { keepAdvice } from './shotEdit';

const advice: AiAdvice = {
  engineVersion: 3, tone: 'warn', lastShotSummary: '', diagnosis: '', changeKind: 'grind', changeLabel: '',
  instruction: '', expectedResult: '', confidenceReasons: [], warnings: [], recipeNote: null, reminder: '',
  targets: { doseGrams: 16, yieldGrams: 31.5, stopGrams: 28, grindSetting: 14, machineTemp: 'medium' },
};
const before = shot(1, { aiAdvice: advice, tasteTags: ['sour', 'bitter'] });
const edit = (over: Partial<Shot>) => keepAdvice(before, { ...before, ...over });

describe('keepAdvice', () => {
  it.each<[string, Partial<Shot>]>([
    ['doseGrams', { doseGrams: 17 }],
    ['yieldStopGrams', { yieldStopGrams: null }],
    ['yieldGrams', { yieldGrams: 33 }],
    ['brewTimeSec', { brewTimeSec: 31 }],
    ['grindSetting', { grindSetting: 14 }],
    ['machineTemp', { machineTemp: 'high' }],
    ['basketType', { basketType: 'x' }],
    ['strength', { strength: 'thin' }],
    ['flowSeen', { flowSeen: 'spurting' }],
    ['rating', { rating: 7 }],
    ['vsPrevious', { vsPrevious: 'worse' }],
    ['choked', { choked: true }],
    ['excluded', { excluded: true }],
    ['a removed taste', { tasteTags: ['sour'] }],
    ['a replaced taste', { tasteTags: ['sour', 'sweet'] }],
    ['an added taste', { tasteTags: ['sour', 'bitter', 'sweet'] }],
  ])('marks the advice when %s changed', (_name, over) => {
    expect(edit(over)).toEqual({ ...advice, editedAfter: true });
  });
  it('leaves the advice as is when nothing it rests on changed', () => {
    expect(edit({
      notes: 'x', body: 'good', portafilterType: 'Standard', tasteTags: ['bitter', 'sour'],
      strength: null, flowSeen: null, vsPrevious: null, choked: undefined, excluded: false,
    })).toBe(advice);
  });
  it('stays marked after a later edit of the notes', () => {
    const marked = { ...before, aiAdvice: { ...advice, editedAfter: true } };
    expect(keepAdvice(marked, { ...marked, notes: 'x' })).toEqual({ ...advice, editedAfter: true });
  });
  it('has nothing to mark without advice', () => {
    expect(keepAdvice(shot(1, { aiAdvice: null }), shot(1, { rating: 9 }))).toBeNull();
    expect(keepAdvice(shot(1), shot(1, { rating: 9 }))).toBeUndefined();
  });
});
