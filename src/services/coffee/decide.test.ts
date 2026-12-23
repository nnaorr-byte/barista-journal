import { describe, expect, it } from 'vitest';
import type { Bag, Bean, Grinder, Shot } from '../../domain/types';
import { decide } from './decide';
import { bag, bean, grinder, learned4, shot, user } from './testData';

const run = (
  s: Shot, before: Shot[] = [],
  over: { bean?: Partial<Bean>; bag?: Partial<Bag>; grinder?: Grinder } = {},
) => {
  const theBag = { ...bag, ...over.bag };
  return decide({
    shot: s, shots: [...before, s], user, grinder: over.grinder ?? grinder,
    bean: { ...bean, ...over.bean }, bag: theBag, bags: [theBag],
  });
};
const at = (brewTimeSec: number, over: Partial<Shot> = {}) => shot(20, { brewTimeSec, ...over });

describe('worked examples from the design', () => {
  it('19 s, sour, learned grinder: 3 steps finer', () => {
    const d = run(at(19, { tasteTags: ['sour'] }), learned4);
    expect(d.change).toMatchObject({ kind: 'grind', direction: 'finer', steps: 3, to: 12 });
    expect(d.reason).toBe('too-fast');
    expect(d.confidence).toEqual({ level: 'high', reason: 'grinder-learned' });
  });
  it('14 s, rated 6 or 7, unknown grinder: 2 steps finer', () => {
    for (const rating of [5, 6, 7]) {
      expect(run(at(14, { rating, tasteTags: ['sour'] })).change)
        .toMatchObject({ kind: 'grind', direction: 'finer', steps: 2 });
    }
  });
  it('38 g in 28 s: too fast', () => {
    expect(run(at(28, { yieldStopGrams: 38, yieldGrams: 41.5, tasteTags: ['sour'] })).reason).toBe('too-fast');
  });
  it('30 g in 29 s, balanced: keep', () => {
    const d = run(at(29, { yieldStopGrams: 30, yieldGrams: 33.5, tasteTags: ['balanced'], strength: 'right' }));
    expect(d.change.kind).toBe('keep');
    expect(d.next).toMatchObject({ stop: 28, expectedFinal: 31.5, finalEstimated: true });
  });
  it('28 s, sour, learned: 1 step finer', () => {
    expect(run(at(28, { tasteTags: ['sour'] }), learned4).change).toMatchObject({ kind: 'grind', steps: 1, to: 14 });
  });
  it('31 s, sour, learned: hotter, because finer would overshoot', () => {
    expect(run(at(31, { tasteTags: ['sour'] }), learned4).change).toEqual({ kind: 'temp', from: 'medium', to: 'high' });
  });
  it('29 s, balanced but thin: offer 26 g, without changing the recipe', () => {
    const d = run(at(29, { tasteTags: ['balanced'], strength: 'thin' }));
    expect(d.change).toEqual({ kind: 'offer-stop', from: 28, to: 26 });
    expect(d.next.stop).toBe(28);
  });
  it('21 s, sweet, rated 9: keep', () => {
    expect(run(at(21, { tasteTags: ['sweet'], rating: 9 }))).toMatchObject({ change: { kind: 'keep' }, reason: 'good' });
  });
});

describe('step 1: valid measurement', () => {
  it('goes coarser after a choke and never back to the wall', () => {
    const choked = shot(19, { choked: true, grindSetting: 14 });
    expect(run(choked).change).toMatchObject({ kind: 'grind', direction: 'coarser', to: 15 });
    expect(run(at(14, { grindSetting: 16 }), [choked]).change).toMatchObject({ kind: 'grind', steps: 1, to: 15 });
    expect(run(at(14, { grindSetting: 15 }), [choked])).toMatchObject({ change: { kind: 'repeat' }, reason: 'grind-limit' });
  });
  it('repeats once for uneven flow, then goes coarser', () => {
    const s = at(29, { flowSeen: 'spurting', tasteTags: ['sour'] });
    expect(run(s)).toMatchObject({ change: { kind: 'repeat' }, reason: 'uneven-flow' });
    const before = [shot(19, { flowSeen: 'one-sided' })];
    expect(run(s, before).change).toMatchObject({ kind: 'grind', direction: 'coarser' });
    expect(run({ ...s, rating: 9, tasteTags: ['sweet'] }, before).change.kind).toBe('repeat');
  });
  it('uses taste at low confidence when the stop is missing', () => {
    const d = run(at(14, { yieldStopGrams: null, tasteTags: ['bitter'] }));
    expect(d.change).toMatchObject({ kind: 'grind', direction: 'coarser', steps: 1 });
    expect(d.confidence).toEqual({ level: 'low', reason: 'missing-measurement' });
  });
  it('does not judge flow on a pressurized basket', () => {
    expect(run(at(14, { basketType: 'Pressurized (מקורית)', tasteTags: ['balanced'] })).change.kind).toBe('keep');
  });
  it('stops chasing grind after two moves without a usable time', () => {
    const s = (n: number, grindSetting: number) =>
      shot(n, { yieldStopGrams: null, tasteTags: ['sour'], grindSetting });
    expect(run(s(20, 13), [s(18, 15), s(19, 14)]).change.kind).toBe('temp');
  });
  it('asks for a repeat when the stop was too far off', () => {
    expect(run(at(28, { yieldStopGrams: 18, yieldGrams: 21 })).reason).toBe('stop-far-off');
  });
  it('draws no conclusion when the dose is off', () => {
    expect(run(at(19, { doseGrams: 16.5 }))).toMatchObject({ change: { kind: 'repeat' }, reason: 'dose-off' });
    expect(run(at(19, { doseGrams: 16.3 })).reason).toBe('too-fast');
  });
});

describe('step 3: flow', () => {
  it('allows 2 s of tolerance around 27–32 s', () => {
    const t = { tasteTags: ['balanced' as const] };
    expect(run(at(25, t)).change.kind).toBe('keep');
    expect(run(at(34, t)).change.kind).toBe('keep');
    expect(run(at(24, t)).reason).toBe('too-fast');
    expect(run(at(35, t)).reason).toBe('too-slow');
  });
  it('does not let the judged shot shape its own range', () => {
    expect(run(at(50, { rating: 7, tasteTags: ['bitter'] })).change).toMatchObject({ kind: 'grind', direction: 'coarser', steps: 2 });
  });
  it('uses a confirmed recipe range from earlier shots', () => {
    const recipe = [10, 11].map((n) => shot(n, { rating: 9, brewTimeSec: 24 }));
    expect(run(at(24, { tasteTags: ['balanced'] }), recipe).change.kind).toBe('keep');
    expect(run(at(32, { tasteTags: ['balanced'] }), recipe).change.kind).toBe('keep');
    expect(run(at(34, { tasteTags: ['balanced'] }), recipe).change.kind).toBe('keep');
    expect(run(at(34.1, { tasteTags: ['balanced'] }), recipe).reason).toBe('too-slow');
    expect(run(at(21, { tasteTags: ['balanced'] }), recipe).change.kind).toBe('keep');
    expect(run(at(20.9, { tasteTags: ['balanced'] }), recipe).reason).toBe('too-fast');
  });
  it('gives the same answer whatever came later', () => {
    const s = at(24, { tasteTags: ['balanced'] });
    const later = [30, 31].map((n) => shot(n, { rating: 9, brewTimeSec: 24 }));
    expect(run(s, later)).toEqual(run(s));
  });
});

describe('step 4: every taste cell', () => {
  const cell = (tag: Shot['tasteTags'][number], strength: 'thin' | 'right' | 'strong', sec = 29) => {
    const c = run(at(sec, { tasteTags: [tag], strength })).change;
    return c.kind === 'grind' ? c.direction : c.kind === 'offer-stop' ? c.to : c.kind;
  };
  it.each([
    ['sour', 'thin', 'finer'], ['sour', 'right', 'finer'], ['sour', 'strong', 'finer'],
    ['balanced', 'thin', 26], ['balanced', 'right', 'keep'], ['balanced', 'strong', 30],
  ] as const)('%s and %s: %s', (tag, strength, expected) => {
    expect(cell(tag, strength)).toBe(expected);
  });
  it.each(['thin', 'right', 'strong'] as const)('bitter and %s: coarser', (strength) => {
    expect(cell('bitter', strength, 31)).toBe('coarser');
  });
  it('handles unclear tastes', () => {
    expect(run(at(29)).reason).toBe('taste-missing');
    const mixed = at(29, { tasteTags: ['sour', 'bitter'] });
    expect(run(mixed).change.kind).toBe('repeat');
    expect(run(mixed, [shot(19, { tasteTags: ['sour', 'dry'] })]).change).toMatchObject({ direction: 'coarser' });
    const flat = run(at(28, { tasteTags: ['flat'] }));
    expect(flat.change).toMatchObject({ direction: 'finer' });
    expect(flat.confidence.level).toBe('low');
    expect(run(at(31, { tasteTags: ['flat'] })).change).toMatchObject({ direction: 'coarser' });
  });
});

describe('order of changes', () => {
  const hot = at(31, { tasteTags: ['sour'], machineTemp: 'high' });
  it('offers a stop once temperature was tried', () => {
    expect(run(hot, [shot(19, { brewTimeSec: 31, tasteTags: ['sour'] })]).change)
      .toEqual({ kind: 'offer-stop', from: 28, to: 30 });
    expect(run(at(28, { tasteTags: ['bitter'], machineTemp: 'low' })).change)
      .toEqual({ kind: 'offer-stop', from: 28, to: 26 });
  });
  it('does not repeat a declined or already accepted offer', () => {
    expect(run(hot, [], { bag: { stopOfferDeclined: true } }).reason).toBe('stop-declined');
    const at30 = { ...hot, yieldStopGrams: 30, yieldGrams: 33.5, brewTimeSec: 33 };
    expect(run(at30, [], { bean: { acceptedStopGrams: 30 } }).reason).toBe('nothing-left');
  });
  it('does not say all was tried for a stop 1 g short of the one just accepted', () => {
    const sourAt = (yieldStopGrams: number) => run(
      at(32, { tasteTags: ['sour'], machineTemp: 'high', yieldStopGrams, yieldGrams: yieldStopGrams + 3.5 }),
      [], { bean: { acceptedStopGrams: 30 } },
    );
    const thinAt = (yieldStopGrams: number) => run(
      at(29, { tasteTags: ['balanced'], strength: 'thin', yieldStopGrams, yieldGrams: yieldStopGrams + 3.5 }),
      [], { bean: { acceptedStopGrams: 26 } },
    );
    for (const d of [sourAt(29), thinAt(27)]) {
      expect(d).toMatchObject({ change: { kind: 'repeat' }, reason: 'stop-missed' });
    }
    expect(sourAt(30).reason).toBe('nothing-left');
    expect(thinAt(26).reason).toBe('nothing-left');
  });
  it('asks for an accurate stop before offering another', () => {
    const thin = { tasteTags: ['balanced' as const], strength: 'thin' as const };
    expect(run(at(30, { ...thin, yieldStopGrams: 30, yieldGrams: 33.5 })).reason).toBe('stop-missed');
    expect(run(at(30, { ...thin, yieldStopGrams: null })).reason).toBe('measure-stop-first');
  });
  it('goes back after a worse shot and does not suggest the failed move again', () => {
    const first = shot(18, { brewTimeSec: 28, tasteTags: ['sour'] });
    const worse = shot(19, { brewTimeSec: 31, grindSetting: 14, tasteTags: ['bitter'], vsPrevious: 'worse' });
    const back = run(worse, [first]);
    expect(back.change).toEqual({ kind: 'go-back', toShotId: first.id });
    expect(back.next.grind).toBe(15);
    expect(run(at(28, { tasteTags: ['sour'] }), [first, worse]).change.kind).toBe('temp');
  });
  it('does not go back to a shot whose own flow was wrong', () => {
    const fast = shot(19, { brewTimeSec: 14, grindSetting: 17 });
    expect(run(at(28, { tasteTags: ['sour'], vsPrevious: 'worse' }), [fast]).change.kind).toBe('grind');
  });
  it('offers the fixed stop back when an accepted stop was worse', () => {
    const s = at(31, { yieldStopGrams: 30, yieldGrams: 33.5, tasteTags: ['bitter'], vsPrevious: 'worse' });
    expect(run(s, [shot(19)], { bean: { acceptedStopGrams: 30 } }).change)
      .toEqual({ kind: 'offer-stop', from: 30, to: 28 });
  });
});

// ---- בדיקות נוספות: כל מסנן, סף וענף ----

// מהחדש לישן: hist(a, b) => a הוא השוט שלפני הנשפט
const hist = (...overs: Partial<Shot>[]) => overs.map((o, i) => shot(19 - i, o));
const sour = { tasteTags: ['sour' as const] };
const bitter = { tasteTags: ['bitter' as const] };
const ok = { tasteTags: ['balanced' as const] };
const thin = { tasteTags: ['balanced' as const], strength: 'thin' as const };
const strong = { tasteTags: ['balanced' as const], strength: 'strong' as const };
const uneven = { flowSeen: 'spurting' as const };
const good = { rating: 9, tasteTags: ['sweet' as const] };
const OTHERS: Partial<Shot>[] = [{ beanId: 'x' }, { grinderId: 'x' }, { bagId: 'x' }];

// שישה שוטים בשקית ישנה, עם מספר שניות נתון לצעד
const learnedAt = (sec: number): Shot[] => learned4.map((s) =>
  ({ ...s, brewTimeSec: 29 + (15 - s.grindSetting) * sec }));

describe('which shots are read', () => {
  it('ignores a previous shot from another bean, grinder or bag, and excluded or choked ones', () => {
    for (const other of [...OTHERS, { excluded: true }, { choked: true }]) {
      expect(run(at(29, uneven), hist({ ...uneven, ...other })).reason).toBe('uneven-flow');
    }
    expect(run(at(29, uneven), hist(uneven)).reason).toBe('uneven-flow-twice');
  });
  it('takes the previous shot by date, in any journal order', () => {
    const list = [shot(10, uneven), shot(19), shot(11, uneven)];
    expect(run(at(29, uneven), list).reason).toBe('uneven-flow');
    expect(run(at(29, uneven), [shot(10), shot(19, uneven), shot(11)]).reason).toBe('uneven-flow-twice');
  });
  it('ignores a shot with the same time or the same id', () => {
    const s = at(29, uneven);
    expect(run(s, [{ ...s, id: 'twin' }]).reason).toBe('uneven-flow');
    expect(run(s, [shot(19, { ...uneven, id: s.id })]).reason).toBe('uneven-flow');
  });
  it('keeps the choke wall of the bean across bags, not of other beans or grinders', () => {
    const fast = at(14, { grindSetting: 15 });
    const choke = { choked: true, grindSetting: 15 };
    expect(run(fast, hist({ ...choke, bagId: 'x' })).reason).toBe('grind-limit');
    for (const other of [{ beanId: 'x' }, { grinderId: 'x' }]) {
      expect(run(fast, hist({ ...choke, ...other })).change).toMatchObject({ to: 13 });
    }
  });
  it('does not take the choke wall from an excluded shot', () => {
    const fast = at(14, { grindSetting: 15 });
    expect(run(fast, hist({ choked: true, excluded: true, grindSetting: 15 })).change).toMatchObject({ to: 13 });
  });
  it('reads a recipe from other bags of the bean, not from other beans or grinders', () => {
    const recipe = (over: Partial<Shot>) => [10, 11].map((n) => shot(n, { ...good, brewTimeSec: 24, ...over }));
    expect(run(at(24, ok), recipe({ bagId: 'x' })).basis.recipe).not.toBeNull();
    expect(run(at(24, ok), recipe({ beanId: 'x' })).basis.recipe).toBeNull();
    expect(run(at(24, ok), recipe({ grinderId: 'x' })).basis.recipe).toBeNull();
  });
  it('learns the grinder from earlier shots and the judged one only', () => {
    const s = shot(5, { bagId: 'old', grindSetting: 16, brewTimeSec: 25, ...ok });
    expect(run(s, learned4.slice(0, 5)).basis.grinder).toEqual({ secPerStep: 4, shots: 6 });
    expect(run(shot(2, ok), learned4).basis.grinder).toBeNull();
  });
  it('takes the typical drip from earlier shots and the judged one only', () => {
    const wet = { yieldGrams: 32 };
    const d = run(at(29, wet), [shot(18, wet), shot(19, wet)]);
    expect(d.next).toMatchObject({ expectedFinal: 32, finalEstimated: false });
    expect(run(at(29, wet), [shot(19, wet), shot(30, wet)]).next.finalEstimated).toBe(true);
  });
});

describe('dose', () => {
  const heavy = { doseGrams: 17 };
  it('uses the median of the last 5 in the bag, from 3 shots on', () => {
    expect(run(at(29, ok), hist(heavy, heavy)).next.dose).toBe(16);
    expect(run(at(29, ok), hist(heavy, heavy, heavy)).next.dose).toBe(17);
    expect(run(at(29, ok), hist(heavy, heavy, heavy, {}, {}, {}, {}, {})).next.dose).toBe(17);
  });
  it('prefers the recipe dose, rounded to one decimal', () => {
    const r = { ...good, doseGrams: 16.15, bagId: 'x' };
    expect(run(at(29, ok), hist(r, r)).next.dose).toBe(16.2);
  });
  it('tolerates exactly 0.3 g on both sides', () => {
    for (const doseGrams of [15.7, 16.3]) expect(run(at(29, { ...ok, doseGrams })).reason).toBe('balanced');
    for (const doseGrams of [15.69, 16.31]) expect(run(at(29, { ...ok, doseGrams })).reason).toBe('dose-off');
  });
  it('keeps the dose of the newest good shot in the bag when it is not the usual one', () => {
    const good17 = { ...good, ...heavy };
    const after = run(at(29, { ...sour, ...heavy }), hist(good17));
    expect(after.reason).toBe('sour');
    expect(after.next.dose).toBe(17);
    expect(run(at(29, ok), hist(good17))).toMatchObject({ reason: 'dose-off', next: { dose: 17 } });
    // דירוג גבוה עם תלונה, שוט פסול ושקית אחרת לא קובעים מנה
    for (const other of [sour, { excluded: true }, { bagId: 'x' }]) {
      expect(run(at(29, ok), hist({ ...good17, ...other })).next.dose).toBe(16);
    }
    expect(run(at(29, ok), hist(good, good17)).next.dose).toBe(16);
    expect(run(at(29, ok), hist(good17, good, good)).next.dose).toBe(17);
  });
  it('forgets the dose of a good shot after three shots without another good one', () => {
    const good17 = { ...good, ...heavy };
    const now = at(29, sour);
    expect(run(now, hist({}, {}, good17))).toMatchObject({ reason: 'dose-off', next: { dose: 17 } });
    expect(run(now, hist({}, {}, {}, good17))).toMatchObject({ reason: 'sour', next: { dose: 16 } });
    // שוט חנוק או פסול לא נספר בין השלושה
    expect(run(now, hist({}, { choked: true }, { excluded: true }, {}, good17)).reason).toBe('dose-off');
  });
  it('keeps the dose of an older good shot while the shots after it still follow it', () => {
    const recipe16 = { ...good, bagId: 'x' };
    const sour17 = { ...sour, ...heavy };
    const now = at(29, sour17);
    const before = (...last: Partial<Shot>[]) => run(now, hist(...last, { ...good, ...heavy }, recipe16, recipe16));
    expect(before(sour17, sour17, sour17)).toMatchObject({ reason: 'sour', next: { dose: 17 } });
    expect(before(sour17, sour17, sour17, sour17).reason).toBe('sour');
    // שוט אחד במנה שגויה לא משנה את המנה, בכל מקום מבין השלושה. שניים כן
    const wrong = { ...sour, doseGrams: 16 };
    expect(before(wrong, sour17, sour17)).toMatchObject({ reason: 'sour', next: { dose: 17 } });
    expect(before(sour17, wrong, sour17).reason).toBe('sour');
    expect(before(sour17, sour17, wrong).reason).toBe('sour');
    expect(before(sour17, wrong, wrong)).toMatchObject({ reason: 'dose-off', next: { dose: 16 } });
    // סטייה של עד 0.3 גרם היא אותה מנה
    expect(before(sour17, { ...sour, doseGrams: 16.7 }, wrong).reason).toBe('sour');
    expect(before(sour17, { ...sour, doseGrams: 16.6 }, wrong).reason).toBe('dose-off');
  });
  it('does not take the dose of a good shot that spurted or ran to one side', () => {
    for (const flowSeen of ['spurting', 'one-sided'] as const) {
      const spilt = { ...good, ...heavy, flowSeen };
      expect(run(at(29, sour), hist(spilt))).toMatchObject({ reason: 'sour', next: { dose: 16 } });
      // שוט טוב ונקי שלפניו עדיין קובע
      expect(run(at(29, sour), hist({ ...spilt, doseGrams: 18 }, { ...good, ...heavy })).next.dose).toBe(17);
    }
  });
  it('a good shot within 0.3 g does not move the usual dose', () => {
    expect(run(at(29, ok), hist({ ...good, doseGrams: 16.3 })).next.dose).toBe(16);
    expect(run(at(29, ok), hist({ ...good, doseGrams: 16.4 })).next.dose).toBe(16.4);
  });
  it('does not call a shot without a dose measured', () => {
    expect(run(at(29, { doseGrams: 0 })).confidence.reason).toBe('missing-measurement');
  });
});

describe('early exits', () => {
  it('draws nothing from an excluded shot', () => {
    const d = run(at(14, { excluded: true, choked: true }));
    expect(d).toMatchObject({ change: { kind: 'repeat' }, reason: 'excluded' });
    expect(d.next.grind).toBe(15);
  });
  it('repeats a choke at the coarse end of the scale', () => {
    expect(run(at(19, { choked: true, grindSetting: 40 })).change).toEqual({ kind: 'repeat' });
    expect(run(at(19, { choked: true, grindSetting: 39.5 })).change)
      .toMatchObject({ to: 40, steps: 0.5 });
  });
  it('treats one-sided flow like spurting, and even flow as fine', () => {
    expect(run(at(29, { flowSeen: 'one-sided' })).reason).toBe('uneven-flow');
    expect(run(at(29, { flowSeen: 'even' })).reason).toBe('taste-missing');
  });
});

describe('flow boundaries', () => {
  it('is exact at the tolerance edges', () => {
    expect(run(at(24.9, ok)).reason).toBe('too-fast');
    expect(run(at(34.1, ok)).reason).toBe('too-slow');
  });
  it('moves 2 blind steps from a 10 s gap', () => {
    const light = { bean: { roastLevel: 'light' as const } }; // מכוון ל-31
    expect(run(at(21), [], light).change).toMatchObject({ steps: 2, to: 13 });
    expect(run(at(21.1), [], light).change).toMatchObject({ steps: 1, to: 14 });
    expect(run(at(41), [], light).change).toMatchObject({ direction: 'coarser', steps: 2, to: 17 });
  });
  it('rounds learned steps, between 1 and 3', () => {
    expect(run(at(24, ok), learned4).change).toMatchObject({ steps: 1 });
    expect(run(at(23.5, ok), learned4).change).toMatchObject({ steps: 2 });
    expect(run(at(10, ok), learned4).change).toMatchObject({ steps: 3, to: 12 });
    expect(run(at(24, ok), learnedAt(12)).change).toMatchObject({ kind: 'grind', steps: 1 });
  });
  it('still goes finer for a shot of under 6 s', () => {
    expect(run(at(5)).change).toMatchObject({ direction: 'finer', steps: 2 });
  });
  it('stops at both ends of the scale', () => {
    expect(run(at(14, { grindSetting: 1 })).change).toMatchObject({ to: 0, steps: 1 });
    expect(run(at(14, { grindSetting: 0 })).reason).toBe('grind-limit');
    expect(run(at(45, { grindSetting: 39 })).change).toMatchObject({ to: 40, steps: 1 });
    expect(run(at(45, { grindSetting: 40 })).reason).toBe('grind-limit');
  });
  it('treats a scale step of 0 as 1', () => {
    const s = at(14);
    const d = decide({ shot: s, shots: [s], user, bean, bag, bags: [bag], grinder: { ...grinder, scaleStep: 0 } });
    expect(d.change).toMatchObject({ to: 13, steps: 2 });
  });
  it('does not reject a far stop on a pressurized basket', () => {
    const far = { yieldStopGrams: 18, yieldGrams: 21, ...ok };
    expect(run(at(28, { ...far, basketType: 'Pressurized' })).reason).toBe('balanced');
  });
});

describe('room to move', () => {
  it('without a learned grinder, allows both directions at the exact middle only', () => {
    expect(run(at(29.5, sour)).change).toMatchObject({ kind: 'grind', direction: 'finer' });
    expect(run(at(29.5, bitter)).change).toMatchObject({ kind: 'grind', direction: 'coarser' });
    expect(run(at(29.6, sour)).change.kind).toBe('temp');
    expect(run(at(29.4, bitter)).change.kind).toBe('temp');
  });
  it('with a learned grinder, keeps the rounded prediction inside the range', () => {
    expect(run(at(28.4, sour), learned4).change.kind).toBe('grind');
    expect(run(at(28.5, sour), learned4).change.kind).toBe('temp');
    expect(run(at(30.5, bitter), learned4).change).toMatchObject({ kind: 'grind', direction: 'coarser' });
    expect(run(at(30.4, bitter), learned4).change.kind).toBe('temp');
  });
  it('gives flat no move without room, and splits at the middle', () => {
    const flat = { tasteTags: ['flat' as const] };
    expect(run(at(29.5, flat)).change).toMatchObject({ direction: 'finer' });
    expect(run(at(29.6, flat)).change).toMatchObject({ direction: 'coarser' });
    expect(run(at(29, flat), learned4).change.kind).toBe('repeat');
    const blind = run(at(29, { ...flat, yieldStopGrams: null }));
    expect(blind).toMatchObject({ change: { kind: 'repeat' }, reason: 'not-sweet' });
  });
  it('falls back to temperature when the grinder is at the end', () => {
    expect(run(at(28, { ...sour, grindSetting: 0 })).change.kind).toBe('temp');
  });
});

describe('grind moves without a usable time', () => {
  const blind = { yieldStopGrams: null };
  const move = (tag: typeof sour | typeof bitter, now: number, ...grinds: number[]) =>
    run(at(29, { ...blind, ...tag, grindSetting: now }), hist(...grinds.map((grindSetting) => ({ grindSetting })))).change.kind;
  it('counts only consecutive newest moves in the same direction', () => {
    expect(move(sour, 14, 15)).toBe('grind');
    expect(move(sour, 13, 14, 15)).toBe('temp');
    expect(move(bitter, 17, 16, 15)).toBe('temp');
    expect(move(bitter, 13, 14, 15)).toBe('grind');
    expect(move(sour, 17, 16, 15)).toBe('grind');
    // שינוי טמפרטורה או חזרה לא מאפסים את הספירה
    expect(move(sour, 13, 13, 14, 15)).toBe('temp');
    expect(move(sour, 13, 14, 14, 15)).toBe('temp');
  });
});

describe('temperature', () => {
  const s = at(31, sour); // אין מקום לדק יותר
  it('has no level above high or below low', () => {
    expect(run(at(31, { ...sour, machineTemp: 'high' })).change).toEqual({ kind: 'offer-stop', from: 28, to: 30 });
    expect(run(at(28, { ...bitter, machineTemp: 'low' })).change).toEqual({ kind: 'offer-stop', from: 28, to: 26 });
    expect(run(at(28, bitter)).change).toEqual({ kind: 'temp', from: 'medium', to: 'low' });
  });
  it('counts temperature as moved when it is on that side of the oldest shot in the bag', () => {
    const med = { machineTemp: 'medium' as const };
    const low = { machineTemp: 'low' as const };
    const high = { machineTemp: 'high' as const };
    expect(run(s, hist(med, med, low)).change.kind).toBe('offer-stop');
    expect(run(s, hist(high, low, med)).change.kind).toBe('temp');
    expect(run(s, hist(low, med, high)).change.kind).toBe('temp');
  });
  it('does not repeat a temperature move that failed from these settings', () => {
    const h = (worse: Shot['vsPrevious'], from: Partial<Shot> = {}) =>
      run(s, hist({ grindSetting: 16 }, { machineTemp: 'high', vsPrevious: worse }, from)).change.kind;
    expect(h('worse')).toBe('offer-stop');
    expect(h('same')).toBe('temp');
    expect(h('worse', { grindSetting: 20 })).toBe('temp');
    // כישלון בכיוון ההפוך לא חוסם
    expect(run(s, hist({ machineTemp: 'high' }, { machineTemp: 'low', vsPrevious: 'worse' }, {})).change.kind).toBe('temp');
  });
  it('does not repeat a grind move that failed from these settings', () => {
    const h = (now: Shot, to: number) =>
      run(now, hist({ grindSetting: 20 }, { grindSetting: to, vsPrevious: 'worse' }, {})).change.kind;
    expect(h(at(28, sour), 14)).toBe('temp');
    expect(h(at(28, sour), 16)).toBe('grind');
    expect(h(at(31, bitter), 16)).toBe('temp');
    expect(h(at(31, bitter), 14)).toBe('grind');
  });
});

describe('offers', () => {
  it('moves 2 g at a time towards the limit', () => {
    const offer = (acceptedStopGrams: number, over: Partial<Shot>) => run(
      at(29, { ...over, yieldStopGrams: acceptedStopGrams, yieldGrams: acceptedStopGrams + 3.5 }),
      [], { bean: { acceptedStopGrams } },
    ).change;
    expect(offer(30, thin)).toEqual({ kind: 'offer-stop', from: 30, to: 28 });
    expect(offer(26, strong)).toEqual({ kind: 'offer-stop', from: 26, to: 28 });
    expect(offer(24, strong)).toEqual({ kind: 'offer-stop', from: 24, to: 26 });
    expect(offer(32, thin)).toEqual({ kind: 'offer-stop', from: 32, to: 30 });
    expect(offer(26, thin)).toEqual({ kind: 'repeat' });
  });
  it('accepts a stop up to exactly 1 g off', () => {
    const stop = (yieldStopGrams: number) => run(at(29, { ...thin, yieldStopGrams })).reason;
    expect(stop(29)).toBe('thin');
    expect(stop(27)).toBe('thin');
    expect(stop(29.1)).toBe('stop-missed');
    expect(stop(26.9)).toBe('thin');
  });
  it('calls a stop missed only when it fell short of the wanted direction', () => {
    const reach = (yieldStopGrams: number, over: Partial<Shot>, o = {}) =>
      run(at(29, { ...over, yieldStopGrams, yieldGrams: yieldStopGrams + 3.5 }), [], o);
    for (const grams of [30, 31]) {
      expect(reach(grams, strong)).toMatchObject({ change: { kind: 'offer-stop', from: 28, to: 30 }, reason: 'strong' });
    }
    expect(reach(25, thin)).toMatchObject({ change: { kind: 'offer-stop', from: 28, to: 26 }, reason: 'thin' });
    expect(reach(26.9, strong).reason).toBe('stop-missed');
    expect(reach(27, strong).reason).toBe('strong');
    // העצירה שאושרה בקצה: מי שעבר אותה בגרם כבר ניסה אותה
    const at30 = { bean: { acceptedStopGrams: 30 } };
    expect(reach(29, strong, at30).reason).toBe('stop-missed');
    expect(reach(31, strong, at30).reason).toBe('nothing-left');
  });
  it('keeps after a declined offer, and says nothing is left first', () => {
    const declined = { bag: { stopOfferDeclined: true } };
    for (const taste of [thin, strong]) {
      expect(run(at(29, taste), [], declined)).toMatchObject({ change: { kind: 'keep' }, reason: 'stop-declined' });
    }
    const at26 = at(29, { ...thin, yieldStopGrams: 26, yieldGrams: 29.5 });
    expect(run(at26, [], { ...declined, bean: { acceptedStopGrams: 26 } }).reason).toBe('nothing-left');
  });
});

describe('going back', () => {
  const worse = { ...sour, vsPrevious: 'worse' as const };
  const back = (prev: Partial<Shot>, over: Partial<Shot> = {}) =>
    run(at(28, { ...worse, ...over }), hist({ grindSetting: 17, ...prev })).change.kind;
  it('needs a worse mark and a changed setting', () => {
    expect(back({})).toBe('go-back');
    expect(back({}, { vsPrevious: 'same' })).toBe('grind');
    expect(back({ grindSetting: 15 })).toBe('grind');
    expect(back({ grindSetting: 15, machineTemp: 'low' })).toBe('go-back');
    expect(run(at(28, worse)).change.kind).toBe('grind');
  });
  it('needs the previous flow in range, with tolerance', () => {
    expect(back({ brewTimeSec: 34 })).toBe('go-back');
    expect(back({ brewTimeSec: 35 })).toBe('grind');
    expect(back({ brewTimeSec: 5 })).toBe('grind');
    expect(back({ yieldStopGrams: 18, yieldGrams: 21 })).toBe('grind');
    expect(back({ yieldStopGrams: null })).toBe('go-back');
  });
  it('takes both settings from the previous shot', () => {
    const d = run(at(28, worse), hist({ grindSetting: 17, machineTemp: 'low' }));
    expect(d.next).toMatchObject({ grind: 17, temp: 'low' });
  });
  it('offers the fixed stop back only when the accepted stop is what changed', () => {
    const accepted = { bean: { acceptedStopGrams: 30 } };
    const now = (yieldStopGrams: number, over: Partial<Shot> = {}) =>
      at(31, { ...bitter, vsPrevious: 'worse', yieldStopGrams, yieldGrams: yieldStopGrams + 3.5, ...over });
    const reason = (s: Shot, prev: Partial<Shot> = {}, o = accepted) => run(s, hist(prev), o).reason;
    expect(reason(now(31))).toBe('worse-than-previous');
    expect(reason(now(29))).toBe('worse-than-previous');
    expect(reason(now(31.1))).toBe('bitter');
    expect(reason(now(30), { yieldStopGrams: 28.9 })).toBe('worse-than-previous');
    expect(reason(now(30), { yieldStopGrams: 29 })).toBe('bitter');
    expect(reason(now(30), { yieldStopGrams: null })).toBe('bitter');
    expect(reason(now(30, { vsPrevious: 'same' }))).toBe('bitter');
    expect(run(now(30), [], accepted).reason).toBe('bitter');
    expect(run(now(28), hist({}), {}).reason).toBe('bitter');
  });
  it('does not offer the fixed stop back when the taste asks for the other direction', () => {
    const after = (taste: Partial<Shot>, acceptedStopGrams: number, yieldStopGrams: number) => run(
      at(28, { ...taste, vsPrevious: 'worse', yieldStopGrams, yieldGrams: yieldStopGrams + 3.5 }),
      hist({}), { bean: { acceptedStopGrams } },
    );
    expect(after(thin, 26, 25).change).not.toMatchObject({ kind: 'offer-stop', to: 28 });
    expect(after(strong, 30, 31).change).not.toMatchObject({ kind: 'offer-stop', to: 28 });
    // הטעם מבקש לחזור, או לא מבקש כלום
    for (const taste of [strong, ok]) {
      expect(after(taste, 26, 25).change).toEqual({ kind: 'offer-stop', from: 26, to: 28 });
    }
  });
});

describe('confidence of a decision', () => {
  it('counts only comparable shots of this bag', () => {
    expect(run(at(29, ok), hist({}, {})).confidence).toEqual({ level: 'medium', reason: 'enough-shots' });
    for (const other of [...OTHERS, { yieldStopGrams: null }]) {
      expect(run(at(29, ok), hist({}, other)).confidence.reason).toBe('few-shots');
    }
  });
  it('credits the learned grinder only for a grind change', () => {
    expect(run(at(29, ok), learned4).confidence.reason).toBe('few-shots');
    expect(run(at(29, {}), []).confidence.reason).toBe('unclear-taste');
  });
});

describe('gaps found by breaking the code', () => {
  it('does not build the recipe from the judged shot', () => {
    expect(run(at(29, good), hist(good)).basis.recipe).toBeNull();
  });
  it('counts 5 shots for the usual dose, not 4', () => {
    const heavy = { doseGrams: 17 };
    expect(run(at(29, ok), hist({}, {}, heavy, heavy, heavy)).next.dose).toBe(17);
  });
  it('stays on the scale when the choke wall is under it', () => {
    const s = at(14, { grindSetting: 10 });
    const d = decide({
      shot: s, shots: [...hist({ choked: true, grindSetting: 5 }), s],
      user, bean, bag, bags: [bag], grinder: { ...grinder, scaleMin: 10 },
    });
    expect(d.reason).toBe('grind-limit');
  });
  it('puts the change into the next recipe', () => {
    expect(run(at(14)).next).toMatchObject({ grind: 13, temp: 'medium' });
    expect(run(at(31, sour)).next).toMatchObject({ grind: 15, temp: 'high' });
  });
  it('is highly confident with a confirmed recipe', () => {
    const r = { ...good, bagId: 'x' };
    expect(run(at(29, ok), hist(r, r)).confidence).toEqual({ level: 'high', reason: 'recipe' });
  });
  it('accepts exactly 1 g off a decimal stop', () => {
    const s = at(29, { ...thin, yieldStopGrams: 32.2, yieldGrams: 35.7 });
    expect(run(s, [], { bean: { acceptedStopGrams: 31.2 } }).reason).toBe('thin');
  });
  it('counts sour and bitter as twice only when the previous shot was both', () => {
    const mixed = { tasteTags: ['sour' as const, 'bitter' as const] };
    expect(run(at(29, mixed), hist(sour)).reason).toBe('sour-and-bitter');
  });
});

describe('loops found in review', () => {
  const flat = { tasteTags: ['flat' as const] };
  const mixed = { tasteTags: ['sour' as const, 'bitter' as const] };
  const high = { machineTemp: 'high' as const };

  it('does not repeat a grind move that turned sour into bitter or back', () => {
    const h = (now: Shot, ...before: Partial<Shot>[]) => run(now, hist(...before)).change.kind;
    expect(h(at(28, sour), { ...bitter, grindSetting: 14 }, sour)).toBe('temp');
    expect(h(at(31, bitter), { ...sour, grindSetting: 16 }, bitter)).toBe('temp');
    expect(h(at(28, sour), { ...sour, grindSetting: 14 }, sour)).toBe('grind');
  });
  it('does not repeat a temperature move that turned sour into bitter', () => {
    expect(run(at(31, sour), hist({ ...bitter, ...high }, sour)).change.kind).toBe('offer-stop');
    expect(run(at(31, sour), hist({ ...sour, ...high }, sour)).change.kind).toBe('temp');
  });
  it('does not offer a stop that already failed from these settings', () => {
    const s = at(31, { ...sour, ...high });
    const h = (to: Partial<Shot>, from: Partial<Shot> = {}) => run(s, hist(
      { ...high, yieldStopGrams: 30, yieldGrams: 33.5, ...to }, { ...high, ...sour, ...from },
    ));
    expect(h(bitter)).toMatchObject({ change: { kind: 'repeat' }, reason: 'nothing-left' });
    expect(h({ ...sour, vsPrevious: 'worse' }).reason).toBe('nothing-left');
    expect(h(sour).change.kind).toBe('offer-stop');
    expect(h({ ...bitter, grindSetting: 16 }).change.kind).toBe('offer-stop');
    expect(h(bitter, { grindSetting: 16 }).change.kind).toBe('offer-stop');
    expect(h({ ...bitter, yieldStopGrams: 31.5, yieldGrams: 35 }).change.kind).toBe('offer-stop');
    expect(h(bitter, { yieldStopGrams: 26.5 }).change.kind).toBe('offer-stop');
  });
  it('never sends a coarser move into the choke wall', () => {
    const d = run(at(19, { choked: true, grindSetting: 14 }), hist({ choked: true, grindSetting: 16 }));
    expect(d.change).toMatchObject({ kind: 'grind', direction: 'coarser', to: 17, steps: 3 });
  });
  it('does not offer a stop in the wrong direction', () => {
    const s = at(36, { ...sour, ...high, yieldStopGrams: 30, yieldGrams: 33.5 });
    const d = decide({
      shot: s, shots: [s], user: { ...user, preferredStopGrams: 26 }, grinder,
      bean: { ...bean, acceptedStopGrams: 30 }, bag, bags: [bag],
    });
    expect(d).toMatchObject({ change: { kind: 'repeat' }, reason: 'nothing-left' });
  });
  it('goes back to a pressurized shot whatever its time', () => {
    const s = at(28, { ...sour, vsPrevious: 'worse' });
    const prev = { grindSetting: 17, brewTimeSec: 14, basketType: 'Pressurized' };
    expect(run(s, hist(prev)).change.kind).toBe('go-back');
  });
  it('goes back only to the shot that vsPrevious was recorded against', () => {
    const s = at(28, { ...sour, vsPrevious: 'worse' });
    for (const between of [{ choked: true, grindSetting: 9 }, { excluded: true }, { grinderId: 'x' }]) {
      expect(run(s, hist(between, { grindSetting: 17 })).change.kind).not.toBe('go-back');
    }
    expect(run(s, hist({ bagId: 'x' }, { grindSetting: 17 })).change.kind).toBe('go-back');
  });
  it('credits the learned grinder and the recipe only when they support the advice', () => {
    const reason = (s: Shot, before: Shot[] = []) => run(s, [...learned4, ...before]).confidence.reason;
    expect(reason(at(28, sour))).toBe('grinder-learned');
    expect(reason(at(19, { choked: true }))).not.toBe('grinder-learned');
    expect(reason(at(29, uneven), hist(uneven))).not.toBe('grinder-learned');
    expect(reason(at(29, mixed), hist(mixed))).toBe('unclear-taste');
    expect(reason(at(29, mixed))).toBe('unclear-taste');
    const recipe = [10, 11].map((n) => shot(n, { ...good, bagId: 'x' }));
    for (const s of [
      at(29, { excluded: true }), at(19, { choked: true }), at(29, uneven),
      at(29, { doseGrams: 17 }), at(29, { yieldStopGrams: 18, yieldGrams: 21 }),
    ]) {
      expect(run(s, recipe).confidence.reason).not.toBe('recipe');
    }
    expect(run(at(29, uneven), [...recipe, ...hist(uneven)]).confidence.reason).not.toBe('recipe');
  });
  it('names the pressurized basket', () => {
    expect(run(at(29, { ...ok, basketType: 'Pressurized' })).confidence)
      .toEqual({ level: 'low', reason: 'pressurized-basket' });
  });
  it('does not repeat a move that left the shot flat', () => {
    const h = (after: Partial<Shot>) => run(at(28, flat), hist({ ...after, grindSetting: 14 }, flat));
    expect(h(flat)).toMatchObject({ change: { kind: 'repeat' }, reason: 'not-sweet' });
    expect(h(ok).change).toMatchObject({ kind: 'grind', direction: 'finer' });
  });
  it('allows cooler after coming back from a failed hotter shot', () => {
    const before = hist({ ...sour, ...high, vsPrevious: 'worse' }, {});
    expect(run(at(28, bitter), before).change).toEqual({ kind: 'temp', from: 'medium', to: 'low' });
  });
  it('does not offer the fixed stop back after a declined offer', () => {
    const s = at(31, { ...bitter, vsPrevious: 'worse', yieldStopGrams: 30, yieldGrams: 33.5 });
    const d = run(s, hist({}), { bean: { acceptedStopGrams: 30 }, bag: { stopOfferDeclined: true } });
    expect(d.reason).toBe('bitter');
  });
});

describe('edges of the review fixes', () => {
  const flat = { tasteTags: ['flat' as const] };

  it('gives no credit for a grinder that was not learned', () => {
    expect(run(at(14)).confidence.reason).toBe('few-shots');
  });
  it('stops the blind count at a move in the opposite direction', () => {
    const blind = { yieldStopGrams: null };
    const d = run(at(29, { ...blind, ...sour, grindSetting: 14 }), hist({ grindSetting: 15 }, { grindSetting: 14 }, { grindSetting: 15 }));
    expect(d.change.kind).toBe('grind');
  });
  it('matches a failed stop move up to exactly 1 g off', () => {
    const high = { machineTemp: 'high' as const };
    const before = hist(
      { ...high, ...bitter, yieldStopGrams: 31, yieldGrams: 34.5 },
      { ...high, ...sour, yieldStopGrams: 27 },
    );
    expect(run(at(31, { ...sour, ...high }), before).reason).toBe('nothing-left');
  });
  it('blocks only the flat move made from these settings in this direction', () => {
    const h = (after: number, from: number) =>
      run(at(28, flat), hist({ ...flat, grindSetting: after }, { ...flat, grindSetting: from })).change;
    expect(h(14, 16)).toMatchObject({ kind: 'grind', direction: 'finer' });
    expect(h(16, 15)).toMatchObject({ kind: 'grind', direction: 'finer' });
  });
});

describe('strength flips and go-back inside the wall', () => {
  const at26 = { yieldStopGrams: 26, yieldGrams: 29.5 };
  const at30 = { yieldStopGrams: 30, yieldGrams: 33.5 };

  it('does not repeat a stop move that turned thin into strong or back', () => {
    const nothing = { change: { kind: 'repeat' }, reason: 'nothing-left' };
    expect(run(at(29, thin), hist({ ...strong, ...at26 }, thin))).toMatchObject(nothing);
    expect(run(at(29, strong), hist({ ...thin, ...at30 }, strong))).toMatchObject(nothing);
    expect(run(at(29, thin), hist({ ...thin, ...at26 }, thin)).change.kind).toBe('offer-stop');
    expect(run(at(29, thin), hist({ ...ok, ...at26 }, thin)).change.kind).toBe('offer-stop');
    expect(run(at(29, strong), hist({ ...strong, ...at30 }, strong)).change.kind).toBe('offer-stop');
  });
  it('still allows grind and temperature moves after a strength flip', () => {
    const grind = run(at(28, sour), hist({ ...sour, ...strong, tasteTags: ['sour'], grindSetting: 14 }, { ...sour, strength: 'thin' }));
    expect(grind.change).toMatchObject({ kind: 'grind', direction: 'finer' });
    const temp = run(at(31, sour), hist(
      { ...sour, strength: 'strong', machineTemp: 'high' }, { ...sour, strength: 'thin' },
    ));
    expect(temp.change.kind).toBe('temp');
  });
  it('never goes back into the choke wall', () => {
    const s = at(28, { ...sour, vsPrevious: 'worse', grindSetting: 18 });
    const wall = { bagId: 'x', choked: true, grindSetting: 16 };
    expect(run(s, hist({ grindSetting: 16 }, wall)).change)
      .toMatchObject({ kind: 'grind', direction: 'finer', from: 18, to: 17 });
    expect(run(s, hist({ grindSetting: 17 }, wall)).change.kind).toBe('go-back');
  });
});

describe('a stop move between shots that ask for opposite directions', () => {
  const at26 = { yieldStopGrams: 26, yieldGrams: 29.5 };
  const at30 = { yieldStopGrams: 30, yieldGrams: 33.5 };
  const nothing = { change: { kind: 'repeat' }, reason: 'nothing-left' };

  it('blocks 26 again after thin at 28 turned sour at 26', () => {
    expect(run(at(29, thin), hist({ ...sour, ...at26 }, thin))).toMatchObject(nothing);
  });
  it('blocks 30 again after strong at 28 turned bitter at 30', () => {
    expect(run(at(29, strong), hist({ ...bitter, ...at30 }, strong))).toMatchObject(nothing);
  });
  it('offers again when both ask the same way, or one asks for nothing', () => {
    const offer = (now: Partial<Shot>, to: Partial<Shot>) =>
      run(at(29, now), hist(to, now)).change.kind;
    const flat = { tasteTags: ['flat' as const] };
    expect(offer(thin, { ...bitter, ...at26 })).toBe('offer-stop');
    expect(offer(strong, { ...sour, ...at30 })).toBe('offer-stop');
    expect(offer(thin, { ...flat, ...at26 })).toBe('offer-stop');
    expect(offer(strong, { ...flat, ...at30 })).toBe('offer-stop');
    expect(offer(thin, { ...ok, ...at26 })).toBe('offer-stop');
  });
  it('still counts a strength flip when the flavour is not balanced', () => {
    const flipped = { tasteTags: ['flat' as const], strength: 'strong' as const, ...at26 };
    expect(run(at(29, thin), hist(flipped, thin))).toMatchObject(nothing);
  });
  it('reads a direction from strength only when the flavour is balanced', () => {
    const flat = (strength: 'thin' | 'strong') => ({ tasteTags: ['flat' as const], strength });
    expect(run(at(29, strong), hist({ ...bitter, ...at30 }, flat('strong'))).change.kind).toBe('offer-stop');
    expect(run(at(29, thin), hist({ ...sour, ...at26 }, flat('thin'))).change.kind).toBe('offer-stop');
  });
  it('leaves grind moves alone', () => {
    const d = run(at(28, sour), hist({ ...sour, grindSetting: 14 }, thin));
    expect(d.change).toMatchObject({ kind: 'grind', direction: 'finer' });
  });
});

// ---- הולכים אחרי ההמלצות, שוט אחרי שוט ----
describe('following the advice', () => {
  const TEMP = ['low', 'medium', 'high'] as const;

  // מכונה דטרמיניסטית: גס יותר = מהיר יותר. מעט מיצוי חמוץ, הרבה מר.
  function follow(o: {
    start: number; secPerStep: number; bestSec: number; marks: boolean; learned: boolean; body: number;
    step?: number; recipeSec?: number;
  }) {
    const step = o.step ?? 1;
    // start הוא בצעדים מ-15, כדי שאותן התחלות ישמשו כל מטחנה
    const dial = (g: number) => Math.round((15 + (g - 15) * step) * 100) / 100;
    const theGrinder = { ...grinder, scaleStep: step };
    const journal: Shot[] = (o.learned ? learnedAt(o.secPerStep) : [])
      .map((s) => ({ ...s, grindSetting: dial(s.grindSetting) }));
    // מטחנה של חצאי צעדים שכבר טחנו בה שלוש פעמים ביניהם, בפולים אחרים
    if (step < 1) {
      journal.push(...[15.3, 15.3, 15.3].map((grindSetting, i) =>
        shot(7 + i, { id: `between${i}`, beanId: 'x', bagId: 'x', grindSetting })));
    }
    // שני שוטים טובים משקית אחרת של אותם פולים, בטחינה שנותנת את הזמן הזה
    if (o.recipeSec !== undefined) {
      const grindSetting = dial(15 - Math.round((o.recipeSec - 29) / o.secPerStep));
      journal.push(...[8, 9].map((n) => shot(n, {
        id: `recipe${n}`, bagId: 'recipe', grindSetting, rating: 9,
        brewTimeSec: Math.round(o.recipeSec!), tasteTags: ['sweet'],
      })));
    }
    let grind = dial(o.start);
    let temp: Shot['machineTemp'] = 'medium';
    let stop = 28;
    let lastError: number | null = null;
    let wall = -Infinity;
    const settings: string[] = [];
    let change = 'keep';
    for (let n = 0; n < 20; n++) {
      expect(grind).toBeGreaterThan(wall);
      const sec = 29 - ((grind - 15) / step) * o.secPerStep;
      const choked = sec > 55;
      // שניות שוות ערך: מעלת חום ושני גרם בכוס מוסיפים מיצוי
      const error = sec - o.bestSec + 3 * (TEMP.indexOf(temp) - 1) + 1.5 * (stop - 28);
      const tag = error < -1.2 ? 'sour' : error > 1.2 ? 'bitter' : 'balanced';
      // בכוסות הקצה יש סבילות של גרם
      const slack = o.body === 26 || o.body === 30 ? 1 : 0;
      const strength = stop > o.body + slack ? 'thin' : stop < o.body - slack ? 'strong' : 'right';
      const s = shot(10 + n, {
        grindSetting: grind, machineTemp: temp, choked,
        yieldStopGrams: stop, yieldGrams: stop + 3.5,
        brewTimeSec: Math.round(Math.max(1, 6 + (sec - 6) * (stop / 28))),
        tasteTags: [tag], strength, rating: tag === 'balanced' && strength === 'right' ? 9 : 5,
        vsPrevious: !o.marks || lastError === null ? null
          : Math.abs(error) > lastError + 0.01 ? 'worse'
            : Math.abs(error) < lastError - 0.01 ? 'better' : 'same',
      });
      if (choked) wall = Math.max(wall, grind);
      lastError = Math.abs(error);
      settings.push(`${grind}/${temp}/${stop}`);
      const accepted = stop === 28 ? null : stop;
      const d = run(s, journal, { bean: { acceptedStopGrams: accepted }, grinder: theGrinder });
      journal.push(s);
      change = d.change.kind;
      grind = d.next.grind;
      temp = d.next.temp;
      stop = d.change.kind === 'offer-stop' ? d.change.to : d.next.stop;
    }
    return { settings, change };
  }

  // כמה פעמים אותו זוג מהלכים הפוכים, A אל B ו-B אל A, קרה
  function worstPingPong(settings: string[]): number {
    const moves = new Map<string, number>();
    settings.slice(1).forEach((to, i) => {
      if (to !== settings[i]) moves.set(`${settings[i]}>${to}`, (moves.get(`${settings[i]}>${to}`) ?? 0) + 1);
    });
    return Math.max(0, ...[...moves].map(([key, n]) =>
      Math.min(n, moves.get(key.split('>').reverse().join('>')) ?? 0)));
  }

  type Run = Parameters<typeof follow>[0];
  const problemsOf = (runs: Run[]) => runs.flatMap((o) => {
    const { settings, change } = follow(o);
    const why = worstPingPong(settings) > 1 ? 'ping-pong'
      : change !== 'keep' && change !== 'repeat' ? `ends with ${change}` : null;
    return why ? [`${why} ${JSON.stringify(o)} ${settings.join(' ')}`] : [];
  });

  const grid = (starts: number[], secs: number[], bodies: number[]): Run[] => starts.flatMap((start) =>
    secs.flatMap((secPerStep) => [29, 29 + secPerStep / 2, 27, 33].flatMap((bestSec) =>
      [true, false].flatMap((marks) => [true, false].flatMap((learned) => bodies.map((body) =>
        ({ start, secPerStep, bestSec, marks, learned, body })))))));

  it('never ping-pongs, never chokes twice and settles', () => {
    // חמוץ/מר קרוב, מהיר מאוד וחנוק
    expect(problemsOf(grid([13, 17, 21, 6], [2, 4, 5], [28, 27, 29, 26, 30]))).toEqual([]);
  });
  it('holds with a confirmed recipe, on whole and on half steps', () => {
    // המתכון תואם למכונה, או איטי, מהיר או רחוק ממה שהיא נותנת היום
    const runs = grid([17, 21], [2, 5], [30]).flatMap((o) => [o.bestSec, 35, 24]
      .flatMap((recipeSec) => [1, 0.5].map((step) => ({ ...o, recipeSec, step }))));
    expect(problemsOf(runs)).toEqual([]);
  });
  // ידוע: מתכון של 29 שניות כשהכוס הטובה היא ב-24. הטחינה הולכת 15 ו-16 פעמיים,
  // ואז עוברים לטמפרטורה ונרגעים. זה לא נגמר בלולאה, אבל זה חוזר על מהלך שנכשל
  it('goes back and forth twice before settling, on a 29 s recipe and a 24 s cup', () => {
    const { settings } = follow({
      start: 13, secPerStep: 5, bestSec: 24, marks: true, learned: false, body: 27, recipeSec: 29,
    });
    expect(settings.slice(0, 10).join(' ')).toBe('13/medium/28 15/medium/28 16/medium/28 15/medium/28 '
      + '16/medium/28 15/medium/28 15/low/28 15/low/26 15/low/28 15/low/28');
    expect(new Set(settings.slice(8))).toEqual(new Set(['15/low/28']));
  });
  it('holds on a grinder of 0.5 steps used in 0.1 moves', () => {
    const runs = grid([13, 21, 6, 15.6], [2, 5], [28, 30]).map((o) => ({ ...o, step: 0.5 }));
    expect(problemsOf(runs)).toEqual([]);
  });
});

describe('a recipe belongs to one machine and basket', () => {
  const pair = (over: Partial<Shot>) => [10, 11].map((n) => shot(n, { ...good, brewTimeSec: 18, ...over }));
  const elsewhere: Partial<Shot>[] = [{ basketType: 'Pressurized' }, { basketType: 'Standard' }, { machineId: 'm2' }];
  it('goes 1 step finer against 27–32 s after good shots on another setup', () => {
    for (const other of elsewhere) {
      const d = run(at(29, sour), pair(other));
      expect(d.basis.recipe).toBeNull();
      expect(d.basis.target).toMatchObject({ minSec: 27, maxSec: 32 });
      expect(d.change).toMatchObject({ kind: 'grind', direction: 'finer', steps: 1, to: 14 });
    }
  });
  it('keeps the recipe of the same basket under another spelling', () => {
    expect(run(at(29, sour), pair({ basketType: 'IMS / מקצועית' })).basis.recipe).not.toBeNull();
  });
  it('has no recipe on a pressurized basket', () => {
    const p = { basketType: 'Pressurized' };
    expect(run(at(29, p), pair(p)).basis.recipe).toBeNull();
  });
  it('keeps the choke wall across machines and baskets', () => {
    for (const other of elsewhere) {
      const choked = shot(19, { choked: true, grindSetting: 15, ...other });
      expect(run(at(14), [choked]).reason).toBe('grind-limit');
    }
  });
  it('counts comparable shots of the same machine and basket only', () => {
    for (const other of elsewhere) {
      expect(run(at(29, ok), hist({}, other)).confidence.reason).toBe('few-shots');
    }
  });
});

describe('keeping a good shot with a different dose', () => {
  it('keeps the dose of the shot', () => {
    expect(run(at(29, { ...good, doseGrams: 17 })).next.dose).toBe(17);
    expect(run(at(29, { ...good, doseGrams: 16.15 })).next.dose).toBe(16.2);
    expect(run(at(29, { ...ok, doseGrams: 16.3 })).next.dose).toBe(16);
  });
});

describe('a stop too far off to compare', () => {
  const far = { yieldStopGrams: 18, yieldGrams: 21 };
  it('is named in the confidence', () => {
    expect(run(at(28, far)).confidence).toEqual({ level: 'low', reason: 'not-comparable' });
  });
  it('still names the pressurized basket first', () => {
    expect(run(at(28, { ...far, basketType: 'Pressurized' })).confidence.reason).toBe('pressurized-basket');
  });
});

describe('after a declined offer', () => {
  const declined = { bag: { stopOfferDeclined: true } };
  it('asks to repeat a sour or bitter shot', () => {
    for (const s of [at(31, { ...sour, machineTemp: 'high' }), at(28, { ...bitter, machineTemp: 'low' })]) {
      expect(run(s, [], declined)).toMatchObject({ change: { kind: 'repeat' }, reason: 'stop-declined' });
    }
  });
});

describe('grinder with 0.5 steps used in 0.1 moves', () => {
  const half = { ...grinder, scaleStep: 0.5 };
  // שתי טחינות בין הצעדים בפולים אחרים. השוט הנשפט, ב-7.8, הוא השלישי
  const between = [8.2, 8.3].map((grindSetting, i) =>
    shot(10 + i, { beanId: 'x', bagId: 'x', grindSetting }));
  const go = (sec: number, over: Partial<Shot> = {}, before: Shot[] = []) =>
    run(at(sec, { grindSetting: 7.8, ...over }), [...between, ...before], { grinder: half });
  // 4 שניות לצעד של 0.5
  const known = learned4.map((s) => ({ ...s, grindSetting: 8 + (s.grindSetting - 15) * 0.5 }));

  it('moves 0.3 for sour, bitter and flat', () => {
    expect(go(29, sour).change)
      .toEqual({ kind: 'grind', direction: 'finer', steps: 0.6, from: 7.8, to: 7.5 });
    expect(go(31, bitter).change).toMatchObject({ direction: 'coarser', to: 8.1, steps: 0.6 });
    expect(go(29, { tasteTags: ['flat'] }).change).toMatchObject({ to: 7.5 });
  });
  it('moves a full step until 3 shots were ground between steps', () => {
    const d = run(at(29, { ...sour, grindSetting: 7.8 }), between.slice(1), { grinder: half });
    expect(d.change).toMatchObject({ to: 7.3, steps: 1 });
  });
  it('rounds a learned flow move to 0.1', () => {
    expect(go(24, ok, known).change).toMatchObject({ to: 7.1, steps: 1.4 });
    expect(go(10, ok, known).change).toMatchObject({ to: 6.3, steps: 3 });
  });
  it('does not size a move from a weak relationship', () => {
    // שנייה לצעד עם מתאם של כ-0.56-: חלוקה בה הייתה מזיזה 3 צעדים
    const weak = known.map((s, i) => ({
      ...s, brewTimeSec: 29 - (s.grindSetting - 8) * 2 + (i < 3 ? 1.2 : -1.2),
    }));
    const d = go(35, ok, weak);
    expect(d.basis.grinder).toBeNull();
    expect(d.change).toMatchObject({ to: 8.3, steps: 1 });
    expect(d.confidence.reason).not.toBe('grinder-learned');
  });
  it('moves 1 or 2 full steps when not learned', () => {
    expect(go(21, ok).change).toMatchObject({ to: 7.3, steps: 1 });
    expect(go(14, ok).change).toMatchObject({ to: 6.8, steps: 2 });
  });
  it('goes a full step coarser after a choke and after uneven flow twice', () => {
    expect(go(60, { choked: true }).change).toMatchObject({ to: 8.3, steps: 1 });
    expect(go(29, uneven, [shot(19, uneven)]).change).toMatchObject({ to: 8.3, steps: 1 });
  });
  it('stops one increment above the choke wall', () => {
    const wall = shot(19, { choked: true, grindSetting: 7.5 });
    const third = shot(12, { beanId: 'x', bagId: 'x', grindSetting: 7.8 });
    expect(go(14, { grindSetting: 8 }, [third, wall]).change).toMatchObject({ to: 7.6, steps: 0.8 });
  });
  it('predicts the room with the size of the taste move', () => {
    // 0.3 הם 0.6 צעד, כלומר 2.4 שניות
    expect(go(30, sour, known).change).toMatchObject({ kind: 'grind', to: 7.5 });
    expect(go(30.2, sour, known).change.kind).toBe('temp');
    expect(go(28.9, bitter, known).change).toMatchObject({ kind: 'grind', to: 8.1 });
    expect(go(28.8, bitter, known).change.kind).toBe('temp');
  });
});

describe('a dial that was renumbered', () => {
  // shot(n) הוא ביום n: כל מה שלפני יום 15 שייך למספור הקודם
  const renumbered = { ...grinder, dialResetAt: shot(15).createdAt };
  const go = (s: Shot, before: Shot[], g: Grinder = renumbered) => run(s, before, { grinder: g });
  const old = (over: Partial<Shot>, n = 14) => shot(n, over);

  it('ignores a choke wall from the old numbering', () => {
    const wall = old({ choked: true, grindSetting: 16 });
    expect(go(at(14), [wall]).change).toMatchObject({ kind: 'grind', to: 13 });
    expect(go(at(14), [wall], grinder).reason).toBe('grind-limit');
    expect(go(at(14), [old({ choked: true, grindSetting: 16 }, 15)]).reason).toBe('grind-limit');
  });
  it('ignores a recipe from the old numbering', () => {
    const pair = [10, 11].map((n) => old({ ...good, brewTimeSec: 24 }, n));
    expect(go(at(29, ok), pair).basis.recipe).toBeNull();
    expect(go(at(29, ok), pair, grinder).basis.recipe).not.toBeNull();
  });
  it('has no previous shot across the change', () => {
    expect(go(at(29, uneven), [old(uneven)]).reason).toBe('uneven-flow');
    const worse = at(28, { ...sour, vsPrevious: 'worse' });
    expect(go(worse, [old({ grindSetting: 17 })]).change.kind).toBe('grind');
  });
  it('forgets failed moves and blind moves of the old numbering', () => {
    const failedMove = [
      old({ grindSetting: 15 }, 12), old({ grindSetting: 14, vsPrevious: 'worse' }, 13), old({ grindSetting: 20 }),
    ];
    expect(go(at(28, sour), failedMove).change).toMatchObject({ kind: 'grind', direction: 'finer' });
    expect(go(at(28, sour), failedMove, grinder).change.kind).toBe('temp');
    const blind = { ...sour, yieldStopGrams: null };
    const chain = [old({ grindSetting: 17 }, 13), old({ grindSetting: 16 })];
    expect(go(at(29, blind), chain).change.kind).toBe('grind');
    expect(go(at(29, blind), chain, grinder).change.kind).toBe('temp');
  });
  it('takes the usual dose and the comparable count from the current numbering', () => {
    const heavy = [12, 13, 14].map((n) => old({ doseGrams: 17 }, n));
    const d = go(at(29, ok), heavy);
    expect(d.next.dose).toBe(16);
    expect(d.confidence.reason).toBe('few-shots');
    expect(go(at(29, ok), heavy, grinder).next.dose).toBe(17);
  });
  it('counts between-step settings of the current numbering only', () => {
    const half = { ...renumbered, scaleStep: 0.5 };
    const between = [8.2, 8.3].map((grindSetting, i) =>
      old({ beanId: 'x', bagId: 'x', grindSetting }, 10 + i));
    expect(go(at(29, { ...sour, grindSetting: 7.8 }), between, half).change).toMatchObject({ to: 7.3 });
  });
  it('learns the grinder from the current numbering only', () => {
    expect(go(at(29, ok), learned4).basis.grinder).toBeNull();
    expect(go(at(29, ok), learned4, grinder).basis.grinder).not.toBeNull();
  });
  it('still counts old shots for the typical drip', () => {
    const wet = [12, 13, 14].map((n) => old({ yieldGrams: 32 }, n));
    expect(go(at(29, { yieldGrams: 32 }), wet).next).toMatchObject({ expectedFinal: 32, finalEstimated: false });
  });
  it('judges a shot from before the change only with shots before it', () => {
    const s = shot(10, { brewTimeSec: 14 });
    const wall = shot(9, { choked: true, grindSetting: 16 });
    expect(go(s, [wall]).reason).toBe('grind-limit');
  });
});

describe('twice in a row, on a shot that ran fast', () => {
  const mixed = { tasteTags: ['sour' as const, 'bitter' as const] };
  it.each([
    ['uneven-flow-twice', uneven],
    ['sour-and-bitter-twice', mixed],
  ] as const)('%s: repeats below the range, and goes coarser from 27 s', (reason, what) => {
    const at27 = run(at(27, what), hist(what));
    expect(at27).toMatchObject({ change: { kind: 'grind', direction: 'coarser' }, reason });
    const below = run(at(26.9, what), hist(what));
    expect(below).toMatchObject({ change: { kind: 'repeat' }, reason });
    expect(below.next.grind).toBe(15);
    // בלי זמן להישען עליו: גס יותר כמו קודם
    for (const blind of [{ yieldStopGrams: null }, { basketType: 'Pressurized' }]) {
      expect(run(at(14, { ...what, ...blind }), hist({ ...what, ...blind })).change)
        .toMatchObject({ kind: 'grind', direction: 'coarser' });
    }
  });
  it('repeats uneven flow on a shot under 6 s', () => {
    expect(run(at(5, uneven), hist(uneven)).change.kind).toBe('repeat');
  });
});

describe('a recipe only widens the flow check', () => {
  const recipe = (brewTimeSec: number) =>
    [10, 11].map((n) => shot(n, { ...good, brewTimeSec, bagId: 'x' }));
  const reason = (sec: number, recipeSec: number) => run(at(sec, ok), recipe(recipeSec)).reason;
  it.each([[29, 25, 34], [24, 21, 34], [35, 25, 38]])('with a %i s recipe, %i–%i s pass', (r, lo, hi) => {
    expect(reason(lo, r)).toBe('balanced');
    expect(reason(hi, r)).toBe('balanced');
    expect(reason(lo - 0.1, r)).toBe('too-fast');
    expect(reason(hi + 0.1, r)).toBe('too-slow');
  });
  it('goes back to a shot that passes the widened check', () => {
    const s = at(28, { ...sour, vsPrevious: 'worse' });
    const back = (brewTimeSec: number) =>
      run(s, [...recipe(29), shot(19, { grindSetting: 17, brewTimeSec })]).change.kind;
    expect(back(34)).toBe('go-back');
    expect(back(35)).not.toBe('go-back');
  });
});
