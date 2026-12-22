import type { Bag, MachineTempSetting, Shot } from '../../domain/types';
import { computeAgingSlope, roastAgeDays } from '../aging';
import { isAnalyzable } from '../shotFilter';
import { basketKey, comparableTime, isPressurized, measuredStop, median } from './measurements';
import { isGoodShot } from './taste';

const DOSE_TOLERANCE = 0.2;
export const STOP_TOLERANCE = 1;
const EPS = 1e-6;
// 6 ולא 5: תיקון הגיל דורש לפחות 6 שוטים כדי שהשיפוע ייחשב מדיד. ב-5 שוטים
// דריפט של הזדקנות היה מדווח כהכנה לא יציבה.
const MIN_SPREAD_SHOTS = 6;
export const UNSTABLE_SD_SEC = 3;

export const newestFirst = (a: Shot, b: Shot): number => b.createdAt.localeCompare(a.createdAt);

export function sameRecipe(a: Shot, b: Shot): boolean {
  const sa = measuredStop(a);
  const sb = measuredStop(b);
  return sa !== null && sb !== null
    && a.beanId === b.beanId
    && a.grinderId === b.grinderId
    && a.machineId === b.machineId
    && basketKey(a.basketType) === basketKey(b.basketType)
    && Math.abs(a.grindSetting - b.grindSetting) < EPS
    && a.machineTemp === b.machineTemp
    && Math.abs(a.doseGrams - b.doseGrams) <= DOSE_TOLERANCE + EPS
    && Math.abs(sa - sb) <= STOP_TOLERANCE + EPS;
}

export interface ConfirmedRecipe {
  dose: number;
  stop: number;
  final: number;
  time: number;
  comparableSec: number;
  grind: number;
  temp: MachineTempSetting;
  shotIds: string[];
}

// שני שוטים טובים באותן הגדרות. המתכון העדכני ביותר קובע.
export function confirmedRecipe(
  shots: Shot[], beanStop: number, refStop: number,
): ConfirmedRecipe | null {
  const good = shots
    .filter((s) => {
      const stop = measuredStop(s);
      // בסלסלה מלחיצה הזמן לא אומר כלום על הזרימה, ולכן אין ממנה מתכון
      return isAnalyzable(s) && !isPressurized(s.basketType) && isGoodShot(s) && stop !== null
        && Math.abs(stop - beanStop) <= STOP_TOLERANCE + EPS
        && comparableTime(s, refStop).status === 'ok';
    })
    .sort(newestFirst);
  for (const anchor of good) {
    const group = good.filter((s) => sameRecipe(anchor, s));
    if (group.length < 2) continue;
    return {
      dose: median(group.map((s) => s.doseGrams)),
      stop: median(group.map((s) => measuredStop(s)!)),
      final: median(group.map((s) => s.yieldGrams)),
      time: median(group.map((s) => s.brewTimeSec)),
      comparableSec: median(group.map((s) => {
        const c = comparableTime(s, refStop);
        return c.status === 'ok' ? c.sec : s.brewTimeSec;
      })),
      grind: anchor.grindSetting,
      temp: anchor.machineTemp,
      shotIds: group.map((s) => s.id),
    };
  }
  return null;
}

// מנטרל את השפעת הגיל מתוך ערכי זמן של שוטים משקית אחת.
// הקורא חייב להעביר שוטים שכבר תואמים במינון: עד 0.2 גרם מהשוט הנבדק
// (סטיית ההכנה), ועד 0.3 גרם מחציון המינון של השקית (למידת המטחנה). מאחדים למינון אחד,
// כי computeAgingSlope מחלק לפי מינון מדויק ומוותר על תת-קבוצות קטנות.
export function ageAdjust(shots: Shot[], times: number[], bag: Bag | undefined): number[] {
  if (!bag) return times;
  const dose = shots[0]?.doseGrams;
  const slope = computeAgingSlope(
    shots.map((s, i) => ({ ...s, doseGrams: dose, brewTimeSec: times[i] })), [bag],
  );
  const ages = shots.map((s) => roastAgeDays(s, bag));
  if (!slope?.meaningful || ages.some((a) => a === null)) return times;
  const known = ages as number[];
  const mean = known.reduce((a, b) => a + b, 0) / known.length;
  return times.map((t, i) => t - slope.secPerDay * (known[i] - mean));
}

export interface PrepSpread {
  sdSec: number;
  shots: number;
  unstable: boolean;
}

// סטיית תקן של הזמן בשוטים זהים לשוט הנתון, מאותה שקית. null = פחות מ-6
export function prepSpread(shot: Shot, shots: Shot[], bag: Bag | undefined): PrepSpread | null {
  const group = shots.filter(
    (s) => isAnalyzable(s) && s.bagId === shot.bagId && s.brewTimeSec > 0 && sameRecipe(shot, s),
  );
  if (group.length < MIN_SPREAD_SHOTS) return null;
  const times = ageAdjust(group, group.map((s) => s.brewTimeSec), bag);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const sd = Math.sqrt(times.reduce((a, t) => a + (t - mean) ** 2, 0) / (times.length - 1));
  return { sdSec: sd, shots: group.length, unstable: sd >= UNSTABLE_SD_SEC - EPS };
}
