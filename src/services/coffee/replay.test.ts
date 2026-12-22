import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { assertOutsideRepo, possibleCopies, readBackup, replay, replayReport, withDialReset } from './replay';
import { bag, bean, grinder, learned4, shot, user } from './testData';
import type { Shot } from '../../domain/types';
import { decide, type Change, type Decision } from './decide';
import type { Journal } from './replay';

// כברירת מחדל המנוע אמיתי, ובדיקה יכולה להכתיב תשובה אחת
vi.mock('./decide', async (original) => {
  const real = await original<typeof import('./decide')>();
  return { ...real, decide: vi.fn(real.decide) };
});

const shots = [
  shot(1, { brewTimeSec: 14, rating: 6, tasteTags: ['sour'] }),
  shot(2, { brewTimeSec: 29, rating: 9, tasteTags: ['sweet'], grindSetting: 13 }),
  shot(3, { brewTimeSec: 30, rating: 9, tasteTags: ['sweet'], grindSetting: 13 }),
];
const json = JSON.stringify({
  app: 'barista-journal',
  tables: { users: [user], beans: [bean], bags: [bag], grinders: [grinder], shots },
});

describe('replay', () => {
  it('replays every shot', () => {
    const { rows, skipped } = replay(readBackup(json));
    expect(skipped).toBe(0);
    expect(rows.map((r) => r.direction)).toEqual(['finer', 'no change', 'no change']);
  });
  it('lists possible quick-repeat copies', () => {
    expect(possibleCopies(shots).map((s) => s.id)).toEqual(['s3']);
  });
  it('writes a report', () => {
    expect(replayReport(readBackup(json))).toContain('Stop weight measured: 3 of 3');
  });
});

const journal = (list: Shot[], over: Partial<Journal> = {}): Journal => (
  { user, beans: [bean], bags: [bag], grinders: [grinder], shots: list, ...over }
);

describe('reading a backup', () => {
  const tables = { users: [user], shots: [shot(2), shot(1), shot(3)] };
  const read = (file: object) => readBackup(JSON.stringify(file));
  it('sorts by time and fills missing tables', () => {
    const j = read({ app: 'barista-journal', tables });
    expect(j.shots.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect([j.beans, j.bags, j.grinders]).toEqual([[], [], []]);
    expect(j.user).toEqual(user);
  });
  it('rejects anything that is not a backup of this app', () => {
    for (const file of [
      { app: 'other', tables },
      { app: 'barista-journal' },
      { app: 'barista-journal', tables: { shots: [] } },
      { app: 'barista-journal', tables: { users: [], shots: [] } },
      { app: 'barista-journal', tables: { users: [user] } },
    ]) expect(() => read(file)).toThrow('Not a Barista Journal backup');
  });
});

describe('the direction', () => {
  const after = (change: Change) => {
    vi.mocked(decide).mockReturnValueOnce({ change } as Decision);
    return replay(journal([shot(1)])).rows[0].direction;
  };
  it('reads every kind of change', () => {
    const grind = { kind: 'grind', steps: 1, from: 15, to: 14 } as const;
    expect(after({ ...grind, direction: 'finer' })).toBe('finer');
    expect(after({ ...grind, direction: 'coarser' })).toBe('coarser');
    expect(after({ kind: 'temp', from: 'medium', to: 'high' })).toBe('hotter');
    expect(after({ kind: 'temp', from: 'low', to: 'medium' })).toBe('hotter');
    expect(after({ kind: 'temp', from: 'medium', to: 'low' })).toBe('cooler');
    expect(after({ kind: 'temp', from: 'high', to: 'medium' })).toBe('cooler');
    expect(after({ kind: 'offer-stop', from: 28, to: 30 })).toBe('more yield');
    expect(after({ kind: 'offer-stop', from: 28, to: 26 })).toBe('less yield');
    expect(after({ kind: 'go-back', toShotId: 's0' })).toBe('go back');
    expect(after({ kind: 'keep' })).toBe('no change');
    expect(after({ kind: 'repeat' })).toBe('no change');
  });
  it('hands the engine the whole journal and the records of the shot', () => {
    const j = journal([shot(1), shot(2)], { bags: [bag, { ...bag, id: 'other' }] });
    replay(j);
    expect(vi.mocked(decide).mock.lastCall![0])
      .toEqual({ shot: j.shots[1], shots: j.shots, user, bean, bag, bags: j.bags, grinder });
  });
});

describe('skipping', () => {
  it('skips excluded shots and shots without a bean, a bag or a grinder', () => {
    for (const over of [{ excluded: true }, { beanId: 'x' }, { bagId: 'x' }, { grinderId: 'x' }]) {
      const { rows, skipped } = replay(journal([shot(1), shot(2, over), shot(3)]));
      expect(rows.map((r) => r.shot.id)).toEqual(['s1', 's3']);
      expect(skipped).toBe(1);
    }
  });
});

describe('copies', () => {
  const tags: Shot['tasteTags'] = ['sweet', 'balanced'];
  const first = shot(1, { tasteTags: tags });
  const next = (over: Partial<Shot>) => possibleCopies([first, shot(2, { tasteTags: tags, ...over })]);
  it('needs the same bean, weights, taste and rating', () => {
    for (const over of [
      { beanId: 'x' }, { doseGrams: 16.1 }, { yieldStopGrams: 27 }, { yieldGrams: 32 },
      { tasteTags: ['sweet'] as Shot['tasteTags'] }, { rating: 7 },
    ]) expect(next(over)).toEqual([]);
    expect(next({ brewTimeSec: 35, grindSetting: 3 })).toHaveLength(1);
  });
  it('ignores the order of the tags without reordering the shot', () => {
    expect(next({ tasteTags: ['balanced', 'sweet'] })).toHaveLength(1);
    expect(first.tasteTags).toEqual(['sweet', 'balanced']);
  });
  it('treats a missing stop weight like an empty one', () => {
    expect(possibleCopies([
      shot(1, { yieldStopGrams: undefined }), shot(2, { yieldStopGrams: null }),
    ])).toHaveLength(1);
  });
  it('compares only with the shot just before', () => {
    expect(possibleCopies([shot(1), shot(2, { rating: 7 }), shot(3)])).toEqual([]);
  });
});

describe('the report', () => {
  const good = { rating: 9, tasteTags: ['sweet'] as Shot['tasteTags'] };
  const lines = (j: Journal) => replayReport(j).split('\n');

  it('counts, measures and compares times of analysable shots only', () => {
    const report = lines(journal([
      shot(1, { ...good, brewTimeSec: 26.9, yieldGrams: 30 }),
      shot(2, { ...good, brewTimeSec: 27, yieldGrams: 31 }),
      shot(3, { ...good, brewTimeSec: 32, yieldGrams: 32 }),
      shot(4, { ...good, brewTimeSec: 32.1, yieldGrams: 33 }),
      shot(5, { brewTimeSec: 20, yieldGrams: 34 }),
      shot(6, { ...good, yieldStopGrams: null }),
      shot(7, { ...good, excluded: true, yieldGrams: 50 }),
      shot(8, { choked: true, yieldGrams: 50 }),
    ]));
    expect(report).toContain('- Shots: 8, replayed 7, skipped 1');
    expect(report).toContain('- Stop weight measured: 5 of 6');
    expect(report).toContain('- Typical drip: 4 g');
    expect(report).toContain('- Good shots (8+, no complaint): 4 shots, median 29.5 s, 2 inside 27–32 s');
    expect(report).toContain('- Other shots: 1 shots, median 20 s, 0 inside 27–32 s');
  });
  it('compares at the preferred stop and counts inside the preferred times', () => {
    const report = lines(journal([shot(1, { ...good, brewTimeSec: 29 })], {
      user: { ...user, preferredStopGrams: 35, preferredTimeMinSec: 30, preferredTimeMaxSec: 40 },
    }));
    expect(report).toContain('- Good shots (8+, no complaint): 1 shots, median 34.8 s, 1 inside 30–40 s');
  });
  it('says so when nothing was measured', () => {
    const report = lines(journal([shot(1, { yieldStopGrams: null })], { beans: [] }));
    expect(report).toContain('- Typical drip: none');
    expect(report).toContain('- Good shots (8+, no complaint): none');
    expect(report).toContain('- Other shots: none');
    expect(report).toContain('- Prep spread: no group of 6');
  });
  it('compares at 28 g when there are no beans', () => {
    expect(lines(journal([shot(1, { ...good, brewTimeSec: 29 })], { beans: [] })))
      .toContain('- Good shots (8+, no complaint): 1 shots, median 29 s, 1 inside 27–32 s');
  });
  it('takes the age of the bag out of the prep spread', () => {
    const list = [20, 21, 22, 23, 24, 25].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
    expect(lines(journal(list, { bags: [{ ...bag, roastDate: '2025-12-25' }] })))
      .toContain('- Prep spread: 0–0 s SD');
  });
  it('reports what each grinder taught', () => {
    const report = lines(journal(learned4, { grinders: [grinder, { ...grinder, id: 'x', name: 'Other' }] }));
    expect(report).toContain('- Grinder "Test": 4 s per step, 6 shots');
    expect(report).toContain('- Grinder "Other": not learned');
  });
  it('reports the range of the prep spread over analysable shots', () => {
    const same = [1, 2, 3, 4, 5, 6].map((n) => shot(n));
    const loose = [11, 12, 13, 14, 15, 16].map((n) => shot(n, { grindSetting: 20, brewTimeSec: 20 + 2 * (n % 2) }));
    expect(lines(journal([...same, ...loose]))).toContain('- Prep spread: 0–1.1 s SD');
    // שוט מוחרג לא פותח קבוצה משלו
    const off = [
      shot(7, { doseGrams: 16.4, brewTimeSec: 36 }),
      shot(8, { doseGrams: 16.2, excluded: true }),
    ];
    expect(lines(journal([...same, ...off]))).toContain('- Prep spread: 0–0 s SD');
  });
  it('lists the copies and one row per replayed shot', () => {
    const answer = (status: 'ok' | 'unmeasured') => vi.mocked(decide).mockReturnValueOnce({
      change: { kind: 'repeat' }, reason: 'good', confidence: { level: 'high' },
      basis: { comparable: status === 'ok' ? { status, sec: 29.44 } : { status } },
    } as Decision);
    answer('ok');
    answer('unmeasured');
    const report = lines(journal([
      shot(1, { tasteTags: ['sweet', 'sour'] }),
      shot(2, { tasteTags: ['sweet', 'sour'], yieldStopGrams: 28 }),
    ]));
    expect(report).toContain('| Date | Bean | Grinder | Grind | Temp | In | Stop | Final | Time | Comparable | Taste | Rating | Advice | Reason | Confidence |');
    expect(report).toContain('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    expect(report.slice(report.indexOf('## Possible quick-repeat copies')).slice(0, 4))
      .toEqual(['## Possible quick-repeat copies', '', '- 2026-01-03 10:00', '']);
    expect(report).toContain('| 2026-01-02 10:00 | Test | Test | 15 | medium | 16 | 28 | 31.5 | 29 | 29.4 | sweet+sour | 6 | no change | good | high |');
    expect(report).toContain('| 2026-01-03 10:00 | Test | Test | 15 | medium | 16 | 28 | 31.5 | 29 | unmeasured | sweet+sour | 6 | no change | good | high |');
  });
  it('dashes a missing stop weight and taste', () => {
    expect(replayReport(journal([shot(1, { yieldStopGrams: null })])))
      .toContain('| 2026-01-02 10:00 | Test | Test | 15 | medium | 16 | - | 31.5 | 29 | unmeasured | - | 6 |');
  });
});

describe('the report, settings and suggestions', () => {
  const lines = (j: Journal) => replayReport(j).split('\n');
  const cells = (j: Journal) => lines(j).filter((l) => l.startsWith('| 2'))
    .map((l) => l.slice(2, -2).split(' | '));
  const suggest = (change: Change, next: Partial<Decision['next']> = {}) => {
    vi.mocked(decide).mockReturnValueOnce({
      change, next, reason: 'good', confidence: { level: 'high' }, basis: { comparable: { status: 'unmeasured' } },
    } as Decision);
    return cells(journal([shot(1, { grindSetting: 7.8 })]))[0][12];
  };
  it('shows the suggested value', () => {
    const grind = { kind: 'grind', steps: 1, from: 7.8, to: 7.3 } as const;
    expect(suggest({ ...grind, direction: 'finer' })).toBe('finer 7.8 > 7.3');
    expect(suggest({ kind: 'temp', from: 'medium', to: 'high' })).toBe('hotter medium > high');
    expect(suggest({ kind: 'offer-stop', from: 28, to: 30 })).toBe('more yield 28 > 30');
    expect(suggest({ kind: 'go-back', toShotId: 's0' }, { grind: 8.3, temp: 'low' })).toBe('go back 8.3, low');
    expect(suggest({ kind: 'keep' })).toBe('no change');
    expect(suggest({ kind: 'repeat' })).toBe('no change');
  });
  it('names the bean and grinder of each shot, and keeps the table whole', () => {
    const j = journal([shot(1, { grindSetting: 7.3, machineTemp: 'high' })], {
      beans: [{ ...bean, name: 'Kenya | AA' }], grinders: [{ ...grinder, name: 'Niche\nZero' }],
    });
    expect(lines(j).find((l) => l.startsWith('| 2')))
      .toContain('| Kenya \\| AA | Niche Zero | 7.3 | high | 16 |');
  });
  it('writes times in Israel, summer and winter, past local midnight', () => {
    const at = (createdAt: string) => cells(journal([shot(1, { createdAt })]))[0][0];
    expect(at('2026-07-01T09:00:00.000Z')).toBe('2026-07-01 12:00');
    expect(at('2026-01-15T09:00:00.000Z')).toBe('2026-01-15 11:00');
    expect(at('2026-07-01T21:30:00.000Z')).toBe('2026-07-02 00:30');
    expect(at('2026-01-15T22:05:00.000Z')).toBe('2026-01-16 00:05');
  });
  it('says none when there are no copies', () => {
    const report = lines(journal([shot(1)]));
    const at = report.indexOf('## Possible quick-repeat copies');
    expect(report.slice(at, at + 4)).toEqual(['## Possible quick-repeat copies', '', 'none', '']);
  });
  it('leaves pressurized shots out of the time summaries', () => {
    const p = { basketType: 'Pressurized', brewTimeSec: 12 };
    const report = lines(journal([
      shot(1, { rating: 9 }), shot(2), shot(3, { ...p, rating: 9 }), shot(4, p),
    ]));
    expect(report).toContain('- Good shots (8+, no complaint): 1 shots, median 29 s, 1 inside 27–32 s');
    expect(report).toContain('- Other shots: 1 shots, median 29 s, 1 inside 27–32 s');
  });
  it('compares at the preferred stop even without beans', () => {
    const report = lines(journal([shot(1, { rating: 9 })], {
      beans: [], user: { ...user, preferredStopGrams: 35 },
    }));
    expect(report).toContain('- Good shots (8+, no complaint): 1 shots, median 34.8 s, 0 inside 27–32 s');
  });
});

describe('a dial reset in the report', () => {
  const two = [grinder, { ...grinder, id: 'x', name: 'Other' }];
  const reset = '2026-01-05T00:00:00.000Z';
  const lines = (j: Journal) => replayReport(j).split('\n');

  it('applies the date to every grinder and says so', () => {
    const j = withDialReset(journal([shot(1)], { grinders: two }), reset);
    expect(j.grinders.map((g) => g.dialResetAt)).toEqual([reset, reset]);
    expect(lines(j)).toContain(`- Dial reset: ${reset}, applied to 2 grinders`);
    expect(lines(withDialReset(journal([shot(1)]), reset))).toContain(`- Dial reset: ${reset}, applied to 1 grinders`);
    expect(replayReport(journal([shot(1)]))).not.toMatch(/dial reset/i);
  });
  it('rejects a date it cannot read, and changes nothing without one', () => {
    expect(() => withDialReset(journal([shot(1)]), 'july')).toThrow('REPLAY_DIAL_RESET');
    const j = journal([shot(1)]);
    expect(withDialReset(j, undefined)).toBe(j);
  });
  it('learns the grinder line from the current numbering', () => {
    expect(lines(withDialReset(journal(learned4), reset))).toContain('- Grinder "Test": not learned');
    expect(lines(withDialReset(journal(learned4), '2026-01-01T00:00:00.000Z')))
      .toContain('- Grinder "Test": 4 s per step, 6 shots');
  });
  it('does not group times across the change for the prep spread', () => {
    const list = [20, 21, 22, 23, 24, 25].map((brewTimeSec, i) => shot(i + 1, { brewTimeSec }));
    expect(lines(withDialReset(journal(list), shot(4).createdAt))).toContain('- Prep spread: no group of 6');
    expect(lines(withDialReset(journal(list), shot(1).createdAt))).not.toContain('- Prep spread: no group of 6');
  });
});

describe('the repository guard', () => {
  const repo = resolve('made-up', 'Repo');
  const refused = (file: string) => () => assertOutsideRepo(file, repo);
  it('refuses a file inside the repository', () => {
    for (const file of [
      join(repo, 'b.json'), join(repo, 'a', 'b.json'), join(repo, '..b.json'), join(repo, '..a', 'b.json'), repo,
    ]) expect(refused(file)).toThrow('Keep the backup outside the repository');
  });
  it('allows a file outside it', () => {
    for (const file of [
      resolve(repo, '..', 'b.json'), resolve(repo, '..'), resolve(repo, '..', 'Repo-backup', 'b.json'),
    ]) expect(refused(file)).not.toThrow();
  });
  it('resolves relative paths', () => {
    expect(() => assertOutsideRepo('b.json', '.')).toThrow();
    expect(() => assertOutsideRepo('../b.json', '.')).not.toThrow();
  });
  it.runIf(process.platform === 'win32')('ignores letter case and allows another drive on Windows', () => {
    expect(refused(join(repo, 'b.json').toUpperCase())).toThrow();
    const other = parse(repo).root.startsWith('Q') ? 'R:\\' : 'Q:\\';
    expect(refused(join(other, 'b.json'))).not.toThrow();
  });
});

// REPLAY_FILE=<נתיב לגיבוי> npm test -- replay
// REPLAY_DIAL_RESET=<זמן ISO> מסמן מתי הוחלף המספור בחוגה, לכל המטחנות שביומן.
// לציין אזור זמן, למשל 2026-07-26T00:00:00+03:00; תאריך בלבד נקרא כחצות UTC
// הגיבוי אישי והמאגר ציבורי, ולכן קובץ בתוך המאגר נדחה.
const file = process.env.REPLAY_FILE;
it.skipIf(!file)('replays a real backup', () => {
  const path = resolve(file!);
  assertOutsideRepo(path, process.cwd());
  writeFileSync(join(dirname(path), 'engine-replay.md'), replayReport(
    withDialReset(readBackup(readFileSync(path, 'utf8')), process.env.REPLAY_DIAL_RESET),
  ));
});
