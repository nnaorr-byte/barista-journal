import { describe, expect, it } from 'vitest';
import { bag, bean, grinder, shot } from './coffee/testData';
import { analyzeRecurringProblems, detectFix } from './recurringProblems';

describe('detectFix', () => {
  it('reads the stop weight, not the drip after it', () => {
    expect(detectFix(shot(1), shot(2, { yieldGrams: 34 }))).toBe('none');
    expect(detectFix(shot(1), shot(2, { yieldStopGrams: 26, yieldGrams: 31.5 }))).toBe('stop');
  });
  it('falls back to the final weight when a stop was not measured', () => {
    expect(detectFix(shot(1, { yieldStopGrams: null }), shot(2, { yieldGrams: 34 }))).toBe('stop');
  });
});

describe('analyzeRecurringProblems', () => {
  const run = (over: Parameters<typeof shot>[1][], g = grinder) => analyzeRecurringProblems({
    shots: over.map((o, i) => shot(i + 1, o)), beans: [bean], bags: [bag], grinders: [g],
  });
  it('knows strength from the new question and from the old tag', () => {
    const thin = { strength: 'thin' as const };
    const problems = run([thin, thin, { tasteTags: ['watery'] }, { strength: 'strong' }, { strength: 'strong' },
      { strength: 'strong' }, {}, {}]);
    expect(problems.map((p) => [p.kind, p.count])).toEqual([['watery', 3], ['strong', 3]]);
  });
  it('a new dial numbering is not a grind change', () => {
    const sour = { tasteTags: ['sour' as const], grindSetting: 3 };
    const shots = [sour, sour, sour, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }];
    expect(run(shots)[0].fixes.map((f) => f.kind)).toContain('grind');
    expect(run(shots, { ...grinder, dialResetAt: shot(4).createdAt })[0].fixes.map((f) => f.kind)).toEqual(['none']);
  });
});
