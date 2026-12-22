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
  const attemptsOf = (over: Parameters<typeof shot>[1][], kind: string) =>
    run(over).find((p) => p.kind === kind)!.fixes.map((f) => [f.attempts, f.resolved]);
  it('does not call an unanswered strength question solved', () => {
    for (const [kind, strength] of [['strong', 'strong'], ['watery', 'thin']] as const) {
      const hit = { strength };
      const none = { strength: null };
      expect(attemptsOf([hit, none, hit, none, hit, none, {}, {}], kind)).toEqual([]);
      expect(attemptsOf([hit, { strength: 'right' }, hit, none, hit, none, {}, {}], kind)).toEqual([[1, 1]]);
    }
  });
  it('takes the old watery tag as an answer about strength', () => {
    const old = { tasteTags: ['watery' as const] };
    const none = { strength: null };
    expect(attemptsOf([{ strength: 'strong' }, old, { strength: 'strong' }, none, { strength: 'strong' }, none, {}, {}], 'strong'))
      .toEqual([[1, 1]]);
    expect(attemptsOf([{ strength: 'thin' }, old, none, { strength: 'thin' }, none, {}, {}, {}], 'watery'))
      .toEqual([[1, 0]]);
  });
  it('takes a missing watery tag as the answer on a shot from before the question', () => {
    const old = { tasteTags: ['watery' as const] };
    expect(attemptsOf([old, {}, old, old, {}, {}, {}, {}], 'watery')).toEqual([[3, 2]]);
  });
  it('does not wait for a strength answer on other problems', () => {
    const sour = { tasteTags: ['sour' as const] };
    const none = { strength: null };
    expect(attemptsOf([sour, none, sour, none, sour, none, {}, {}], 'sour')).toEqual([[3, 3]]);
  });
  it('counts strength also on a shot that is sour and bitter', () => {
    const both = { tasteTags: ['sour' as const, 'bitter' as const] };
    const strong = { ...both, strength: 'strong' as const };
    const thin = { ...both, strength: 'thin' as const };
    const problems = run([strong, strong, strong, thin, thin, thin, {}, {}]);
    expect(problems.map((p) => [p.kind, p.count])).toEqual([['channeling', 6], ['watery', 3], ['strong', 3]]);
  });
  it('a new dial numbering is not a grind change', () => {
    const sour = { tasteTags: ['sour' as const], grindSetting: 3 };
    const shots = [sour, sour, sour, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }, { grindSetting: 9 }];
    expect(run(shots)[0].fixes.map((f) => f.kind)).toContain('grind');
    expect(run(shots, { ...grinder, dialResetAt: shot(4).createdAt })[0].fixes.map((f) => f.kind)).toEqual(['none']);
  });
});
