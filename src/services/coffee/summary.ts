import type { Bag, Grinder, Shot, UserProfile } from '../../domain/types';
import { computeAgingSlope, type AgingSlope } from '../aging';
import { isAnalyzable } from '../shotFilter';
import { newestFirst, prepSpread, type PrepSpread } from './consistency';
import { sameNumbering } from './grinderResponse';
import { comparableTime, isPressurized, measuredStop, round1, round2, shotMetrics } from './measurements';
import { DEFAULT_TIME_MAX_SEC, DEFAULT_TIME_MIN_SEC } from './target';

// סיכומים על הרבה שוטים, למסכי הנתונים. אותם מספרים שהמנוע עובד לפיהם

// הפיזור על ההגדרות של השוט המדוד האחרון ברשימה. מספרי טחינה מלפני
// החלפת המספור בחוגה לא נכנסים. בסלסלה מלחיצה הזמן כמעט לא אומר על ההכנה
export function latestPrepSpread(
  shots: Shot[], bags: Bag[], grinders: Grinder[],
): (PrepSpread & { grind: number; dose: number }) | null {
  const last = shots.filter((s) => isAnalyzable(s) && measuredStop(s) !== null).sort(newestFirst)[0];
  const grinder = grinders.find((g) => g.id === last?.grinderId);
  if (!last || !grinder || isPressurized(last.basketType)) return null;
  const spread = prepSpread(
    last,
    shots.filter((s) => sameNumbering(grinder, s.createdAt, last.createdAt)),
    bags.find((b) => b.id === last.bagId),
  );
  return spread && { ...spread, grind: round2(last.grindSetting), dose: round1(last.doseGrams) };
}

// הזמן המתוקן לנקודת הייחוס, כשאפשר להשוות אותו. null = לא נכנס לחישובי זמן
export function comparableSec(shot: Shot, refStop: number): number | null {
  if (isPressurized(shot.basketType)) return null;
  const c = comparableTime(shot, refStop);
  return c.status === 'ok' || c.status === 'too-fast' ? c.sec : null;
}

// הזמנים שאפשר להשוות, וכמה שוטים נשארו בחוץ
export function timedShots(shots: Shot[], refStop: number): { sec: number[]; missing: number } {
  const sec = shots.map((s) => comparableSec(s, refStop)).filter((t): t is number => t !== null);
  return { sec, missing: shots.length - sec.length };
}

// כמה שניות ביום הזמן נודד בשקית הזו, סביב הגיל הנוכחי. הזמנים מתוקנים
// לאותה עצירה, ורק ממטחנה אחת ומספור אחד: אחרת הנדידה אינה של הפולים
export function bagAgingSlope(
  shots: Shot[], bag: Bag, grinders: Grinder[], refStop: number, age: number | null,
): AgingSlope | null {
  const last = shots.filter((s) => s.bagId === bag.id).sort(newestFirst)[0];
  const grinder = grinders.find((g) => g.id === last?.grinderId);
  if (!last || !grinder) return null;
  const comparable = shots
    .filter((s) => s.bagId === bag.id && s.grinderId === grinder.id
      && sameNumbering(grinder, s.createdAt, last.createdAt))
    .flatMap((s) => {
      const sec = comparableSec(s, refStop);
      return sec === null ? [] : [{ ...s, brewTimeSec: sec }];
    });
  return computeAgingSlope(comparable, [bag], age);
}

export interface TimeBand {
  label: string;
  test: (sec: number) => boolean;
}

const BAND_SEC = 5;

// רצועות זמן סביב הטווח של המשתמש, מהמהיר לאיטי. האמצעית היא הטווח עצמו
export function timeBands(user: UserProfile | undefined): TimeBand[] {
  const min = user?.preferredTimeMinSec ?? DEFAULT_TIME_MIN_SEC;
  const max = user?.preferredTimeMaxSec ?? DEFAULT_TIME_MAX_SEC;
  const [low, high] = [min - BAND_SEC, max + BAND_SEC];
  return [
    { label: `מתחת ל-${low}`, test: (t) => t < low },
    { label: `${low}–${min}`, test: (t) => t >= low && t < min },
    { label: `${min}–${max}`, test: (t) => t >= min && t <= max },
    { label: `${max}–${high}`, test: (t) => t > max && t <= high },
    { label: `מעל ${high}`, test: (t) => t > high },
  ];
}

// זרימה ממוצעת, וכמה שוטים לא נכנסו אליה כי העצירה לא נמדדה
export function averageFlow(shots: Shot[]): { flow: number | null; missing: number } {
  const flows = shots.map((s) => shotMetrics(s).flow).filter((f): f is number => f !== null);
  return {
    flow: flows.length ? flows.reduce((a, f) => a + f, 0) / flows.length : null,
    missing: shots.length - flows.length,
  };
}
