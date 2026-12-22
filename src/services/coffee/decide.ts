import type {
  Bag, Bean, Grinder, MachineTempSetting, Shot, UserProfile,
} from '../../domain/types';
import { chokeFloor, fineLimit, isAnalyzable } from '../shotFilter';
import { rateConfidence, type Confidence } from './confidence';
import { STOP_TOLERANCE, confirmedRecipe, newestFirst, type ConfirmedRecipe } from './consistency';
import { learnGrinderResponse, type GrinderResponse } from './grinderResponse';
import {
  basketKey, comparableTime, isPressurized, measuredStop, median, round1, round2, shotMetrics, typicalDrip,
  type ComparableTime, type ShotMetrics,
} from './measurements';
import { beanStop, targetFor, type Target } from './target';
import { isGoodShot, readTaste } from './taste';

export const ENGINE_VERSION = 3;

const DOSE_TOLERANCE = 0.3;
const STOP_MOVE = 2;
const MAX_LEARNED_STEPS = 3;
const BIG_GAP_SEC = 10;
const MAX_BLIND_GRIND_MOVES = 2; // בלי זמן להישען עליו לא טוחנים לאותו כיוון בלי סוף
const EPS = 1e-6;
const TEMPS: MachineTempSetting[] = ['low', 'medium', 'high'];
// חזרה בגלל מדידה לא תקפה לא נשענת על המתכון
const INVALID_MEASUREMENT: Reason[] = [
  'excluded', 'choked', 'uneven-flow', 'uneven-flow-twice', 'dose-off', 'stop-far-off',
];

type Direction = 'finer' | 'coarser';

export type Change =
  | { kind: 'keep' }
  | { kind: 'repeat' }
  | { kind: 'grind'; direction: Direction; steps: number; from: number; to: number }
  | { kind: 'temp'; from: MachineTempSetting; to: MachineTempSetting }
  | { kind: 'offer-stop'; from: number; to: number }
  | { kind: 'go-back'; toShotId: string };

export type Reason =
  | 'excluded' | 'choked' | 'uneven-flow' | 'uneven-flow-twice' | 'good' | 'dose-off'
  | 'stop-far-off' | 'too-fast' | 'too-slow' | 'grind-limit' | 'worse-than-previous'
  | 'taste-missing' | 'sour-and-bitter' | 'sour-and-bitter-twice' | 'not-sweet'
  | 'sour' | 'bitter' | 'thin' | 'strong' | 'balanced' | 'measure-stop-first'
  | 'stop-missed' | 'stop-declined' | 'nothing-left';

export interface NextRecipe {
  dose: number;
  stop: number;
  expectedFinal: number;
  finalEstimated: boolean;
  grind: number;
  temp: MachineTempSetting;
}

export interface Decision {
  engineVersion: number;
  change: Change;
  reason: Reason;
  next: NextRecipe;
  confidence: Confidence;
  basis: {
    metrics: ShotMetrics;
    comparable: ComparableTime;
    target: Target;
    grinder: GrinderResponse | null;
    recipe: ConfirmedRecipe | null;
  };
}

export interface DecideInput {
  shot: Shot;
  shots: Shot[]; // כל היומן, בכל סדר. שוטים מאוחרים מ-shot לא נקראים
  user: UserProfile;
  bean: Bean;
  bag: Bag;
  bags: Bag[];
  grinder: Grinder;
}

export function decide(input: DecideInput): Decision {
  const { shot, user, bean, bag, bags, grinder } = input;
  const prior = input.shots
    .filter((s) => s.id !== shot.id && s.createdAt < shot.createdAt)
    .sort(newestFirst);
  const onSetup = prior.filter((s) => s.beanId === bean.id && s.grinderId === shot.grinderId);
  const inBag = onSetup.filter((s) => s.bagId === shot.bagId && isAnalyzable(s));
  const previous = inBag[0] ?? null;

  // המתכון נקבע משוטים קודמים בלבד: השוט הנשפט לא משפיע על הטווח של עצמו
  const refStop = targetFor(user, bean, null).refStop;
  // זמנים ממכונה או מסלסלה אחרת לא ברי השוואה. קיר החניקה נשאר לפולים ולמטחנה
  const sameGear = (s: Shot) => s.machineId === shot.machineId
    && basketKey(s.basketType) === basketKey(shot.basketType);
  const recipe = confirmedRecipe(onSetup.filter(sameGear), beanStop(user, bean), refStop);
  const target = targetFor(user, bean, recipe);
  const comparable = comparableTime(shot, refStop);
  const response = learnGrinderResponse([...prior, shot], grinder, bags, refStop);
  const drip = typicalDrip([...prior, shot], shot.machineId, shot.basketType);
  const usualDose = recipe?.dose
    ?? (inBag.length >= 3 ? median(inBag.slice(0, 5).map((s) => s.doseGrams)) : user.defaultDoseGrams);

  const step = grinder.scaleStep || 1;
  const hardFineLimit = Math.max(
    grinder.scaleMin,
    fineLimit(chokeFloor([...onSetup, shot]), step) ?? grinder.scaleMin,
  );

  const flowUsable = !isPressurized(shot.basketType)
    && (comparable.status === 'ok' || comparable.status === 'too-fast');
  const sec = flowUsable && 'sec' in comparable ? comparable.sec : null;
  const taste = readTaste(shot);

  const finish = (
    change: Change, reason: Reason,
    // learned = המהלך נשען על תגובת המטחנה שנלמדה
    { unclearTaste = false, learned = false } = {},
  ): Decision => {
    const back = change.kind === 'go-back' ? previous : null;
    // הצעת עצירה אינה משנה את המתכון עד שהיא מאושרת
    const next: NextRecipe = {
      // "להשאיר" אומר להשאיר גם את המינון של השוט הזה
      dose: round1(reason === 'good' ? shot.doseGrams : usualDose),
      stop: target.stop,
      expectedFinal: round1(target.stop + drip.grams),
      finalEstimated: drip.estimated,
      grind: back?.grindSetting ?? (change.kind === 'grind' ? change.to : shot.grindSetting),
      temp: back?.machineTemp ?? (change.kind === 'temp' ? change.to : shot.machineTemp),
    };
    // סלסלה מלחיצה היא תמיד סלסלה אחרת מהרגילה, ולכן sameGear מסנן גם אותה
    const comparableShots = [shot, ...inBag]
      .filter((s) => sameGear(s) && comparableTime(s, refStop).status === 'ok').length;
    return {
      engineVersion: ENGINE_VERSION,
      change,
      reason,
      next,
      confidence: rateConfidence({
        measured: flowUsable && shot.doseGrams > 0,
        unclearTaste,
        usesLearnedGrinder: learned && response !== null,
        hasRecipe: recipe !== null && !INVALID_MEASUREMENT.includes(reason),
        comparableShots,
        pressurized: isPressurized(shot.basketType),
        notComparable: comparable.status === 'not-comparable',
      }),
      basis: { metrics: shotMetrics(shot), comparable, target, grinder: response, recipe },
    };
  };

  const grindMove = (direction: Direction, steps: number): Change | null => {
    const from = shot.grindSetting;
    const wanted = direction === 'finer' ? from - steps * step : from + steps * step;
    // גם מהלך גס לא נוחת בתוך קיר החניקה
    const to = direction === 'finer'
      ? Math.max(wanted, hardFineLimit)
      : Math.min(Math.max(wanted, hardFineLimit), grinder.scaleMax);
    const moved = direction === 'finer' ? from - to : to - from;
    if (moved < EPS) return null;
    return { kind: 'grind', direction, steps: round2(moved / step), from, to: round2(to) };
  };

  const coarserOrRepeat = (reason: Reason, unclearTaste = false): Decision =>
    finish(grindMove('coarser', 1) ?? { kind: 'repeat' }, reason, { unclearTaste });

  // ---- שלב 1: האם השוט הוא מדידה ----
  if (shot.excluded) return finish({ kind: 'repeat' }, 'excluded');
  if (shot.choked) return coarserOrRepeat('choked');

  const good = isGoodShot(shot);
  const uneven = (s: Shot | null) => s?.flowSeen === 'spurting' || s?.flowSeen === 'one-sided';
  if (uneven(shot)) {
    return !good && uneven(previous)
      ? coarserOrRepeat('uneven-flow-twice')
      : finish({ kind: 'repeat' }, 'uneven-flow');
  }

  // ---- שלב 2: האם כבר טוב ----
  if (good) return finish({ kind: 'keep' }, 'good');

  if (Math.abs(shot.doseGrams - usualDose) > DOSE_TOLERANCE + EPS) {
    return finish({ kind: 'repeat' }, 'dose-off');
  }

  // ---- שלב 3: הזרימה ----
  const inFlow = (t: number) =>
    t >= target.minSec - target.toleranceSec - EPS && t <= target.maxSec + target.toleranceSec + EPS;

  if (!isPressurized(shot.basketType) && comparable.status === 'not-comparable') {
    return finish({ kind: 'repeat' }, 'stop-far-off');
  }
  if (sec !== null && !inFlow(sec)) {
    const direction: Direction = sec < target.minSec ? 'finer' : 'coarser';
    const gap = Math.abs(target.aimSec - sec);
    const steps = response
      ? Math.min(MAX_LEARNED_STEPS, Math.max(1, Math.round(gap / response.secPerStep)))
      : gap >= BIG_GAP_SEC ? 2 : 1;
    const move = grindMove(direction, steps);
    return move
      ? finish(move, direction === 'finer' ? 'too-fast' : 'too-slow', { learned: true })
      : finish({ kind: 'repeat' }, 'grind-limit');
  }

  // ---- שלב 4: הטעם ----
  const changed = (a: Shot, b: Shot) =>
    Math.abs(a.grindSetting - b.grindSetting) > EPS || a.machineTemp !== b.machineTemp;
  // vsPrevious נרשם מול השוט שקדם בפועל, גם אם הוא חנוק או מוחרג
  const lastInBag = prior.find((s) => s.bagId === shot.bagId);
  if (shot.vsPrevious === 'worse' && previous && previous.id === lastInBag?.id
    && changed(previous, shot) && previous.grindSetting >= hardFineLimit - EPS) {
    // בסלסלה מלחיצה הזמן לא אומר כלום על הזרימה
    const before: ComparableTime = isPressurized(previous.basketType)
      ? { status: 'unmeasured' }
      : comparableTime(previous, refStop);
    // לא חוזרים אל שוט שהזרימה שלו עצמה הייתה מחוץ לטווח
    if (before.status === 'unmeasured' || (before.status === 'ok' && inFlow(before.sec))) {
      return finish({ kind: 'go-back', toShotId: previous.id }, 'worse-than-previous');
    }
  }

  // עצירה שאושרה לפולים ויצאה פחות טוב: מציעים לחזור לעצירה הקבועה
  const stopNow = measuredStop(shot);
  const stopBefore = previous && measuredStop(previous);
  if (shot.vsPrevious === 'worse' && !bag.stopOfferDeclined
    && stopNow !== null && stopBefore != null
    && Math.abs(target.stop - target.refStop) > EPS
    && Math.abs(stopNow - target.stop) <= STOP_TOLERANCE + EPS
    && Math.abs(stopBefore - target.refStop) < Math.abs(stopBefore - target.stop)) {
    return finish({ kind: 'offer-stop', from: target.stop, to: target.refStop }, 'worse-than-previous');
  }

  // מהלך שכבר נעשה בשקית: from ואחריו to
  const moved = (test: (from: Shot, to: Shot) => boolean) => inBag.some((to, i) => {
    const from = inBag[i + 1];
    return from !== undefined && test(from, to);
  });
  // נכשל: סומן "פחות טוב", או הפך חמוץ למר ולהפך
  const wentWrong = (from: Shot, to: Shot) => {
    const a = readTaste(from).flavour;
    const b = readTaste(to).flavour;
    return to.vsPrevious === 'worse' || (a === 'sour' && b === 'bitter') || (a === 'bitter' && b === 'sour');
  };
  // צעד שכבר נכשל מההגדרות האלה לא מוצע שוב
  const failed = (test: (from: Shot, to: Shot) => boolean) =>
    moved((from, to) => !changed(from, shot) && test(from, to) && wentWrong(from, to));
  const grindWent = (direction: Direction) => (a: Shot, b: Shot) => (direction === 'finer'
    ? b.grindSetting < a.grindSetting - EPS
    : b.grindSetting > a.grindSetting + EPS);
  const tempIndex = (s: Shot) => TEMPS.indexOf(s.machineTemp);

  const blindMoves = (direction: Direction): number => {
    const chain = [shot, ...inBag];
    let count = 0;
    for (let i = 0; i + 1 < chain.length; i++) {
      const delta = chain[i].grindSetting - chain[i + 1].grindSetting;
      // שינוי טמפרטורה או חזרה לא מאפסים את הספירה, רק טחינה לכיוון ההפוך
      if (Math.abs(delta) < EPS) continue;
      if (direction === 'finer' ? delta < 0 : delta > 0) count++;
      else break;
    }
    return count;
  };

  const hasRoom = (direction: Direction): boolean => {
    if (failed(grindWent(direction))) return false;
    if (sec === null) return blindMoves(direction) < MAX_BLIND_GRIND_MOVES;
    if (response) {
      // שניות נרשמות כמספר שלם, ולכן גם התחזית מעוגלת
      const expected = Math.round(sec + (direction === 'finer' ? 1 : -1) * response.secPerStep);
      return direction === 'finer' ? expected <= target.maxSec : expected >= target.minSec;
    }
    const middle = (target.minSec + target.maxSec) / 2;
    return direction === 'finer' ? sec <= middle : sec >= middle;
  };

  const offerStop = (delta: number, reason: Reason): Decision => {
    const limit = target.refStop + delta;
    const to = delta > 0
      ? Math.min(limit, target.stop + STOP_MOVE)
      : Math.max(limit, target.stop - STOP_MOVE);
    const stop = measuredStop(shot);
    // אין עצירה שזזה בכיוון המבוקש
    if ((to - target.stop) * delta < EPS) return finish({ kind: 'repeat' }, 'nothing-left');
    const near = (s: Shot, grams: number) => {
      const at = measuredStop(s);
      return !changed(s, shot) && at !== null && Math.abs(at - grams) <= STOP_TOLERANCE + EPS;
    };
    // בהזזת עצירה גם מעבר מדליל לחזק ולהפך הוא כישלון
    const strengthFlipped = (a: Shot, b: Shot) => {
      const x = readTaste(a).strength;
      const y = readTaste(b).strength;
      return (x === 'thin' && y === 'strong') || (x === 'strong' && y === 'thin');
    };
    // לאן השוט מבקש להזיז את העצירה: 1 ארוך יותר, ‎-1 קצר יותר, 0 לשום כיוון
    const stopWish = (s: Shot) => {
      const { flavour, strength } = readTaste(s);
      if (flavour === 'sour') return 1;
      if (flavour === 'bitter') return -1;
      if (flavour === 'balanced' && strength === 'strong') return 1;
      if (flavour === 'balanced' && strength === 'thin') return -1;
      return 0;
    };
    // אותה עצירה כבר נוסתה מההגדרות האלה ונכשלה
    if (moved((a, b) => near(a, target.stop) && near(b, to)
      && (wentWrong(a, b) || strengthFlipped(a, b) || stopWish(a) * stopWish(b) < 0))) {
      return finish({ kind: 'repeat' }, 'nothing-left');
    }
    // שוט חמוץ או מר לא "נשאר כמו שהוא" גם כשאין יותר מה להציע
    if (bag.stopOfferDeclined) {
      return finish({ kind: taste.flavour === 'balanced' ? 'keep' : 'repeat' }, 'stop-declined');
    }
    if (stop === null) return finish({ kind: 'repeat' }, 'measure-stop-first');
    if (Math.abs(stop - target.stop) > STOP_TOLERANCE + EPS) {
      return finish({ kind: 'repeat' }, 'stop-missed');
    }
    return finish({ kind: 'offer-stop', from: target.stop, to }, reason);
  };

  const fixExtraction = (direction: Direction, reason: Reason): Decision => {
    const move = hasRoom(direction) ? grindMove(direction, 1) : null;
    if (move) return finish(move, reason, { learned: true });

    // מעלה אחת של טמפרטורה: חם יותר לחמוץ, קר יותר למר
    const delta = direction === 'finer' ? 1 : -1;
    const to = TEMPS[tempIndex(shot) + delta];
    // כבר הוזזה: הטמפרטורה הנוכחית בצד הזה של השוט הראשון בשקית
    const oldest = inBag[inBag.length - 1] ?? shot;
    const alreadyMoved = Math.sign(tempIndex(shot) - tempIndex(oldest)) === delta;
    const tempFailed = failed((a, b) => Math.sign(tempIndex(b) - tempIndex(a)) === delta);
    if (to && !alreadyMoved && !tempFailed) {
      return finish({ kind: 'temp', from: shot.machineTemp, to }, reason);
    }
    return offerStop(delta * STOP_MOVE, reason);
  };

  switch (taste.flavour) {
    case null:
      return finish({ kind: 'repeat' }, 'taste-missing', { unclearTaste: true });
    case 'mixed':
      return previous && readTaste(previous).flavour === 'mixed'
        ? coarserOrRepeat('sour-and-bitter-twice', true)
        : finish({ kind: 'repeat' }, 'sour-and-bitter', { unclearTaste: true });
    case 'flat': {
      if (sec === null) return finish({ kind: 'repeat' }, 'not-sweet', { unclearTaste: true });
      const direction: Direction = sec <= (target.minSec + target.maxSec) / 2 ? 'finer' : 'coarser';
      // אותו מהלך מההגדרות האלה כבר השאיר את השוט שטוח
      const stayedFlat = moved((a, b) => !changed(a, shot) && grindWent(direction)(a, b)
        && readTaste(b).flavour === 'flat');
      const move = !stayedFlat && hasRoom(direction) ? grindMove(direction, 1) : null;
      return finish(move ?? { kind: 'repeat' }, 'not-sweet', { unclearTaste: true });
    }
    case 'sour':
      return fixExtraction('finer', 'sour');
    case 'bitter':
      return fixExtraction('coarser', 'bitter');
    case 'balanced':
      if (taste.strength === 'thin') return offerStop(-STOP_MOVE, 'thin');
      if (taste.strength === 'strong') return offerStop(STOP_MOVE, 'strong');
      return finish({ kind: 'keep' }, 'balanced');
  }
}
