import type { Bag, Bean, Shot } from '../domain/types';
import { daysSince } from './dates';
import {
  AGED_DEADLINE_DAYS, AGED_OPTIMAL_DAYS, AGED_PURCHASE_DAYS, resolveRoastType,
} from './freshness';
import { analyzable } from './shotFilter';

// הערות על מצב הפולים, לפי השעון שהם נמדדים בו, ומה שנכתב עליהם ביומן
export function beanNotes(bean: Bean, bag: Bag, shots: Shot[]): string[] {
  const notes: string[] = [];
  const roastAge = daysSince(bag.roastDate);
  const openAge = daysSince(bag.openDate);

  if (resolveRoastType(bean.roastType, bag.roastDate, bag.openDate) === 'aged') {
    if (openAge !== null) {
      if (openAge <= AGED_OPTIMAL_DAYS) {
        notes.push(`השקית נפתחה לפני ${openAge} ימים — בתוך חלון השימוש המיטבי (עד ${AGED_OPTIMAL_DAYS} יום מהפתיחה).`);
      } else if (openAge < AGED_DEADLINE_DAYS) {
        notes.push(`${openAge} ימים מהפתיחה — הטעם מתחיל לרדת. הדד-ליין ביום ${AGED_DEADLINE_DAYS}.`);
      } else {
        notes.push(`עברו ${openAge} ימים מהפתיחה — מעבר לדד-ליין. הארומטים כבר דהו.`);
      }
    }
    if (roastAge !== null) {
      const why = bean.roastType === 'aged'
        ? 'אבל הפולים סומנו כקלייה ישנה'
        : `והשקית נפתחה ${AGED_PURCHASE_DAYS} ימים או יותר אחריה, ולכן היא נחשבת קלייה ישנה`;
      const clock = openAge !== null ? ', והזמן שנמדד הוא מהפתיחה.' : '.';
      notes.push(`הקלייה בת ${roastAge} ימים, ${why}: הגזים יצאו מזמן${clock}`);
    }
  } else {
    if (roastAge !== null) {
      if (roastAge < 5) {
        notes.push(`הפולים בני ${roastAge} ימים בלבד — עדיין משחררים CO₂. צפה לקרמה תוססת ולזרימה לא יציבה.`);
      } else if (roastAge > 30) {
        notes.push(`עברו ${roastAge} ימים מהקלייה — הפולים מאבדים גזים וטעם, והזמן נוטה להתקצר.`);
      } else {
        notes.push(`הפולים בני ${roastAge} ימים — בחלון הטריות האידיאלי לאספרסו (5–30 יום).`);
      }
    }
    if (openAge !== null && openAge > 21) {
      notes.push(`השקית פתוחה כבר ${openAge} ימים — חמצון מואץ. שקול לסיים אותה בקרוב.`);
    }
  }

  const noted = analyzable(shots)
    .filter((s) => s.beanId === bean.id && s.notes.trim().length > 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 2);
  for (const s of noted) {
    notes.push(`מהיומן שלך (${new Date(s.createdAt).toLocaleDateString('he-IL')}): "${s.notes}"`);
  }
  return notes;
}
