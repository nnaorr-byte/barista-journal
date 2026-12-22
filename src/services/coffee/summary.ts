import type { Bag, Grinder, Shot } from '../../domain/types';
import { isAnalyzable } from '../shotFilter';
import { newestFirst, prepSpread, type PrepSpread } from './consistency';
import { sameNumbering } from './grinderResponse';
import { measuredStop } from './measurements';

// סיכומים על הרבה שוטים, למסכי הנתונים. אותם מספרים שהמנוע עובד לפיהם

// הפיזור על ההגדרות של השוט המדוד האחרון ברשימה. מספרי טחינה מלפני
// החלפת המספור בחוגה לא נכנסים
export function latestPrepSpread(shots: Shot[], bags: Bag[], grinders: Grinder[]): PrepSpread | null {
  const last = shots.filter((s) => isAnalyzable(s) && measuredStop(s) !== null).sort(newestFirst)[0];
  const grinder = grinders.find((g) => g.id === last?.grinderId);
  if (!last || !grinder) return null;
  return prepSpread(
    last,
    shots.filter((s) => sameNumbering(grinder, s.createdAt, last.createdAt)),
    bags.find((b) => b.id === last.bagId),
  );
}
