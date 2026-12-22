import type { Bag, Grinder, Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { newestFirst, prepSpread, type PrepSpread } from './consistency';
import { sameNumbering } from './grinderResponse';
import { comparableTime, isPressurized, measuredStop, round1, round2 } from './measurements';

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
