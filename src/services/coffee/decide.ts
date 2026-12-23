import type {
  Bag, Bean, Grinder, MachineTempSetting, Shot, UserProfile,
} from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { rateConfidence, type Confidence } from './confidence';
import { STOP_TOLERANCE, newestFirst, type ConfirmedRecipe } from './consistency';
import { sameSetup, targetAt } from './context';
import {
  flowSize, grindDial, moveGrind, tasteSize, type Direction, type GrindChange,
} from './grindMove';
import { learnGrinderResponse, sameNumbering, type GrinderResponse } from './grinderResponse';
import {
  comparableTime, isPressurized, measuredStop, median, round1, shotMetrics, typicalDrip,
  type ComparableTime, type ShotMetrics,
} from './measurements';
import type { Target } from './target';
import { isGoodShot, readTaste } from './taste';

export const ENGINE_VERSION = 3;

const DOSE_TOLERANCE = 0.3;
const STOP_MOVE = 2;
const MAX_BLIND_GRIND_MOVES = 2; // בלי זמן להישען עליו לא טוחנים לאותו כיוון בלי סוף
const EPS = 1e-6;
const TEMPS: MachineTempSetting[] = ['low', 'medium', 'high'];
// חזרה בגלל מדידה לא תקפה לא נשענת על המתכון
const INVALID_MEASUREMENT: Reason[] = [
  'excluded', 'choked', 'uneven-flow', 'uneven-flow-twice', 'dose-off', 'stop-far-off',
];

export type Change =
  | { kind: 'keep' }
  | { kind: 'repeat' }
  | GrindChange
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
  // מהצד השני של החלפת המספור בחוגה נשאר רק הנוזל שאחרי העצירה
  const comparableDial = prior.filter((s) => sameNumbering(grinder, s.createdAt, shot.createdAt));
  const onSetup = comparableDial.filter((s) => s.beanId === bean.id && s.grinderId === shot.grinderId);
  const inBag = onSetup.filter((s) => s.bagId === shot.bagId && isAnalyzable(s));
  const previous = inBag[0] ?? null;

  const { recipe, target, comparable } = targetAt(shot, input.shots, user, bean, grinder);
  const refStop = target.refStop;
  const response = learnGrinderResponse([...comparableDial, shot], grinder, bags, refStop);
  const drip = typicalDrip([...prior, shot], shot.machineId, shot.basketType);
  const baseDose = recipe?.dose
    ?? (inBag.length >= 3 ? median(inBag.slice(0, 5).map((s) => s.doseGrams)) : user.defaultDoseGrams);
  const uneven = (s: Shot | null) => s?.flowSeen === 'spurting' || s?.flowSeen === 'one-sided';
  // על שוט טוב נאמר "להשאיר", ולכן המנה שלו היא הרגילה גם בשוט שאחריו.
  // על שוט טוב שהשפריץ או זרם לצד לא נאמר "להשאיר", ולכן הוא לא קובע מנה
  const goodAt = inBag.findIndex((s) => isGoodShot(s) && !uneven(s));
  // אחרי שלושה שוטים היא קובעת רק אם רובם ממשיכים איתה. מנה שגויה אחת לא אומרת שעברו למנה אחרת
  const holds = goodAt >= 0 && (goodAt < 3 || inBag.slice(0, 3)
    .filter((s) => Math.abs(s.doseGrams - inBag[goodAt].doseGrams) <= DOSE_TOLERANCE + EPS).length >= 2);
  const kept = holds ? inBag[goodAt].doseGrams : baseDose;
  const usualDose = Math.abs(kept - baseDose) > DOSE_TOLERANCE + EPS ? kept : baseDose;

  const dial = grindDial(grinder, [...comparableDial, shot], [...onSetup, shot]);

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
    // סלסלה מלחיצה היא תמיד סלסלה אחרת מהרגילה, ולכן sameSetup מסנן גם אותה
    const comparableShots = [shot, ...inBag]
      .filter((s) => sameSetup(s, shot, grinder) && comparableTime(s, refStop).status === 'ok').length;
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

  const grindMove = (direction: Direction, size: number) =>
    moveGrind(dial, shot.grindSetting, direction, size);

  const coarserOrRepeat = (reason: Reason, unclearTaste = false): Decision =>
    finish(grindMove('coarser', dial.step) ?? { kind: 'repeat' }, reason, { unclearTaste });

  // פעמיים ברצף: צעד גס יותר, אבל לא לשוט שכבר מהיר מהטווח
  const twice = (reason: Reason, unclearTaste = false): Decision =>
    sec !== null && sec < target.minSec
      ? finish({ kind: 'repeat' }, reason, { unclearTaste })
      : coarserOrRepeat(reason, unclearTaste);

  // ---- שלב 1: האם השוט הוא מדידה ----
  if (shot.excluded) return finish({ kind: 'repeat' }, 'excluded');
  if (shot.choked) return coarserOrRepeat('choked');

  const good = isGoodShot(shot);
  if (uneven(shot)) {
    return !good && uneven(previous)
      ? twice('uneven-flow-twice')
      : finish({ kind: 'repeat' }, 'uneven-flow');
  }

  // ---- שלב 2: האם כבר טוב ----
  if (good) return finish({ kind: 'keep' }, 'good');

  if (Math.abs(shot.doseGrams - usualDose) > DOSE_TOLERANCE + EPS) {
    return finish({ kind: 'repeat' }, 'dose-off');
  }

  // ---- שלב 3: הזרימה ----
  const inFlow = (t: number) =>
    t >= target.flowMinSec - EPS && t <= target.flowMaxSec + EPS;

  if (!isPressurized(shot.basketType) && comparable.status === 'not-comparable') {
    return finish({ kind: 'repeat' }, 'stop-far-off');
  }
  if (sec !== null && !inFlow(sec)) {
    const direction: Direction = sec < target.minSec ? 'finer' : 'coarser';
    const gap = Math.abs(target.aimSec - sec);
    const move = grindMove(direction, flowSize(dial, gap, response));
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
    && changed(previous, shot) && previous.grindSetting >= dial.min - EPS) {
    // בסלסלה מלחיצה הזמן לא אומר כלום על הזרימה
    const before: ComparableTime = isPressurized(previous.basketType)
      ? { status: 'unmeasured' }
      : comparableTime(previous, refStop);
    // לא חוזרים אל שוט שהזרימה שלו עצמה הייתה מחוץ לטווח
    if (before.status === 'unmeasured' || (before.status === 'ok' && inFlow(before.sec))) {
      return finish({ kind: 'go-back', toShotId: previous.id }, 'worse-than-previous');
    }
  }

  // לאן השוט מבקש להזיז את העצירה: 1 ארוך יותר, ‎-1 קצר יותר, 0 לשום כיוון
  const stopWish = (s: Shot) => {
    const { flavour, strength } = readTaste(s);
    if (flavour === 'sour') return 1;
    if (flavour === 'bitter') return -1;
    if (flavour === 'balanced' && strength === 'strong') return 1;
    if (flavour === 'balanced' && strength === 'thin') return -1;
    return 0;
  };
  // עצירה שאושרה לפולים ויצאה פחות טוב: מציעים לחזור לעצירה הקבועה,
  // אבל לא כשהטעם מבקש להתרחק ממנה עוד
  const stopNow = measuredStop(shot);
  const stopBefore = previous && measuredStop(previous);
  if (shot.vsPrevious === 'worse' && !bag.stopOfferDeclined
    && stopNow !== null && stopBefore != null
    && Math.abs(target.stop - target.refStop) > EPS
    && stopWish(shot) !== Math.sign(target.stop - target.refStop)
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
      const shift = response.secPerStep * (tasteSize(dial) / dial.step);
      const expected = Math.round(sec + (direction === 'finer' ? shift : -shift));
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
    // כמה חסר לשוט עד העצירה, בכיוון המבוקש. מי שעבר אותה כבר הראה שצריך עוד
    const short = stop === null ? 0 : (target.stop - stop) * Math.sign(delta);
    const missed = short > STOP_TOLERANCE + EPS;
    // העצירה של הפולים זזה אחרי השוט הזה, או שהיא הוחמצה: קודם בודקים אותה
    if (missed && !bag.stopOfferDeclined) return finish({ kind: 'repeat' }, 'stop-missed');
    // נעצר בדיוק גרם מהעצירה שאושרה: היא עוד לא נוסתה
    if ((to - target.stop) * delta < EPS && short >= STOP_TOLERANCE - EPS) {
      return finish({ kind: 'repeat' }, 'stop-missed');
    }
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
    return finish({ kind: 'offer-stop', from: target.stop, to }, reason);
  };

  const fixExtraction = (direction: Direction, reason: Reason): Decision => {
    const move = hasRoom(direction) ? grindMove(direction, tasteSize(dial)) : null;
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
        ? twice('sour-and-bitter-twice', true)
        : finish({ kind: 'repeat' }, 'sour-and-bitter', { unclearTaste: true });
    case 'flat': {
      if (sec === null) return finish({ kind: 'repeat' }, 'not-sweet', { unclearTaste: true });
      const direction: Direction = sec <= (target.minSec + target.maxSec) / 2 ? 'finer' : 'coarser';
      // אותו מהלך מההגדרות האלה כבר השאיר את השוט שטוח
      const stayedFlat = moved((a, b) => !changed(a, shot) && grindWent(direction)(a, b)
        && readTaste(b).flavour === 'flat');
      const move = !stayedFlat && hasRoom(direction) ? grindMove(direction, tasteSize(dial)) : null;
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
